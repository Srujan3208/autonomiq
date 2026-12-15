import { createSupabaseFetch } from "../apps/web/src/lib/supabase/fetch.ts";

const edgeUrl = "https://autonomiq-edge.example.workers.dev";
const directUrl = "https://project.example.supabase.co";

Deno.test("retries only Cloudflare Error 1027 against the direct Supabase origin", async () => {
  const calls: Request[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    calls.push(request);
    if (new URL(request.url).origin === edgeUrl) {
      return new Response("error code: 1027", { status: 429 });
    }
    return new Response("ok", { status: 200 });
  };

  const supabaseFetch = createSupabaseFetch({ edgeUrl, directUrl, fetchImpl: fakeFetch });
  const response = await supabaseFetch(`${edgeUrl}/auth/v1/health?probe=1`, {
    headers: { apikey: "public-test-key" },
  });

  if (response.status !== 200) throw new Error(`Expected fallback 200, got ${response.status}`);
  if (response.headers.get("x-autonomiq-supabase-fallback") !== "direct") {
    throw new Error("Fallback response marker was not attached");
  }
  if (calls.length !== 2) throw new Error(`Expected two fetches, got ${calls.length}`);
  if (calls[1].url !== `${directUrl}/auth/v1/health?probe=1`) {
    throw new Error(`Fallback URL did not preserve path/query: ${calls[1].url}`);
  }
  if (calls[1].headers.get("apikey") !== "public-test-key") {
    throw new Error("Fallback did not preserve request headers");
  }
});

Deno.test("does not retry ordinary upstream 429 responses", async () => {
  let calls = 0;
  const fakeFetch: typeof fetch = async () => {
    calls += 1;
    return new Response("rate limit exceeded", { status: 429 });
  };
  const supabaseFetch = createSupabaseFetch({ edgeUrl, directUrl, fetchImpl: fakeFetch });
  const response = await supabaseFetch(`${edgeUrl}/rest/v1/items`);

  if (response.status !== 429) throw new Error("Original upstream 429 should be returned");
  if (calls !== 1) throw new Error(`Expected no retry, got ${calls} requests`);
});

Deno.test("does not reroute requests to unrelated origins", async () => {
  let calls = 0;
  const fakeFetch: typeof fetch = async () => {
    calls += 1;
    return new Response("error code: 1027", { status: 429 });
  };
  const supabaseFetch = createSupabaseFetch({ edgeUrl, directUrl, fetchImpl: fakeFetch });
  const response = await supabaseFetch("https://other.example/api");

  if (response.status !== 429) throw new Error("Unrelated request should remain unchanged");
  if (calls !== 1) throw new Error(`Expected one request, got ${calls}`);
});
