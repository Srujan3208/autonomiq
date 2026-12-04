import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  return new Response(JSON.stringify({
    ok: false,
    code: "BROWSER_WORKER_MOVED",
    error: "Website Lab browser execution is handled by the GitHub Actions Playwright runner. Queue audits through the Website Lab API; do not invoke this legacy HTTP worker.",
  }), {
    status: 410,
    headers: { ...cors, "Content-Type": "application/json" },
  });
});
