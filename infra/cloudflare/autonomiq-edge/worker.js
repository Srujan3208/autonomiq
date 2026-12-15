const ALLOWED_ORIGINS = new Set([
  "https://autonomiq-nu.vercel.app",
  "https://autonomiq.vercel.app",
  "http://localhost:3000"
]);

const ALLOWED_PREFIXES = [
  "/auth/v1/",
  "/rest/v1/",
  "/functions/v1/",
  "/storage/v1/",
  "/realtime/v1/",
  "/graphql/v1/",
  "/pg/"
];

function createCorsHeaders(origin) {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": [
      "authorization", "apikey", "content-type", "x-client-info", "prefer",
      "range", "accept", "accept-profile", "content-profile", "x-upsert",
      "x-requested-with", "x-supabase-api-version"
    ].join(", "),
    "Access-Control-Expose-Headers": "content-range, content-location, x-request-id, x-supabase-api-version",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  });

  if (ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }

  return headers;
}

export default {
  async fetch(request, env) {
    const incomingUrl = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const corsHeaders = createCorsHeaders(origin);

    if (request.method === "OPTIONS") {
      if (!ALLOWED_ORIGINS.has(origin)) {
        return new Response(null, { status: 403 });
      }

      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (incomingUrl.pathname === "/health" && request.method === "GET") {
      return Response.json({
        ok: true,
        service: "autonomiq-edge",
        upstream: "supabase",
        cache: "disabled"
      }, { headers: { ...Object.fromEntries(corsHeaders), "Cache-Control": "no-store" } });
    }

    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return Response.json({ error: "Origin not allowed" }, {
        status: 403,
        headers: corsHeaders
      });
    }

    if (!ALLOWED_PREFIXES.some((prefix) => incomingUrl.pathname.startsWith(prefix))) {
      return Response.json({ error: "Route not allowed" }, {
        status: 404,
        headers: corsHeaders
      });
    }

    const requiresSupabaseHeaders = [
      "/functions/v1/", "/rest/v1/", "/storage/v1/", "/graphql/v1/", "/pg/"
    ].some((prefix) => incomingUrl.pathname.startsWith(prefix));

    if (requiresSupabaseHeaders) {
      const authorization = request.headers.get("Authorization");
      const apiKey = request.headers.get("apikey");

      if (!authorization || !/^Bearer\s+\S+/i.test(authorization) || !apiKey) {
        return Response.json({ error: "Supabase authentication headers required" }, {
          status: 401,
          headers: corsHeaders
        });
      }
    }

    const upstreamUrl = new URL(incomingUrl.pathname + incomingUrl.search, env.SUPABASE_URL);
    const upstreamHeaders = new Headers(request.headers);

    for (const header of [
      "host", "cf-connecting-ip", "cf-ipcountry", "cf-ray", "cf-visitor"
    ]) {
      upstreamHeaders.delete(header);
    }

    const startedAt = Date.now();

    try {
      const upstreamRequest = new Request(upstreamUrl, {
        method: request.method,
        headers: upstreamHeaders,
        body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
        redirect: "manual",
        signal: request.signal
      });

      const upstreamResponse = await fetch(upstreamRequest);

      // Realtime uses WebSocket upgrades; preserve the upgraded socket instead
      // of wrapping it in a normal streaming Response.
      if (upstreamResponse.webSocket) {
        return new Response(null, {
          status: 101,
          webSocket: upstreamResponse.webSocket
        });
      }

      const responseHeaders = new Headers(upstreamResponse.headers);

      for (const [key, value] of corsHeaders.entries()) {
        responseHeaders.set(key, value);
      }

      responseHeaders.set("Cache-Control", "private, no-store");
      responseHeaders.set("X-Autonomiq-Edge", "cloudflare");
      responseHeaders.set("Server-Timing", "edge;dur=" + (Date.now() - startedAt));

      return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders
      });
    } catch {
      return Response.json({ error: "Supabase upstream unavailable", retryable: true }, {
        status: 502,
        headers: {
          "Cache-Control": "no-store",
          "X-Autonomiq-Edge": "cloudflare"
        }
      });
    }
  }
};
