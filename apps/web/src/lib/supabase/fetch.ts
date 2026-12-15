export interface SupabaseFetchOptions {
  edgeUrl?: string;
  directUrl?: string;
  fetchImpl?: typeof fetch;
}

function getOrigin(value?: string): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * Keep Cloudflare as the primary Supabase API path. Retry directly against
 * Supabase only when Cloudflare rejects the request before invoking the Worker
 * with its Workers Free daily quota error (HTTP 429 / code 1027).
 *
 * This is deliberately not a generic 429 or 5xx retry: those may come from
 * Supabase itself and replaying a write could duplicate an operation.
 */
export function createSupabaseFetch(options: SupabaseFetchOptions = {}): typeof fetch {
  const edgeOrigin = getOrigin(options.edgeUrl);
  const directOrigin = getOrigin(options.directUrl);
  const fetchImpl = options.fetchImpl ?? fetch;

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const originalRequest = new Request(input, init);
    const edgeResponse = await fetchImpl(originalRequest.clone());

    if (
      edgeResponse.status !== 429 ||
      !edgeOrigin ||
      !directOrigin ||
      new URL(originalRequest.url).origin !== edgeOrigin
    ) {
      return edgeResponse;
    }

    const errorBody = await edgeResponse.clone().text().catch(() => "");
    const quotaExceeded = /\b1027\b/.test(errorBody) ||
      edgeResponse.headers.get("cf-error-code") === "1027";

    if (!quotaExceeded) return edgeResponse;

    const fallbackUrl = new URL(originalRequest.url);
    const direct = new URL(directOrigin);
    fallbackUrl.protocol = direct.protocol;
    fallbackUrl.host = direct.host;

    const directResponse = await fetchImpl(
      new Request(fallbackUrl.toString(), originalRequest.clone()),
    );
    const headers = new Headers(directResponse.headers);
    headers.set("x-autonomiq-supabase-fallback", "direct");

    return new Response(directResponse.body, {
      status: directResponse.status,
      statusText: directResponse.statusText,
      headers,
    });
  };
}
