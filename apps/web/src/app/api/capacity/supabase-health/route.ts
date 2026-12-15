import { NextResponse } from "next/server";
import { createSupabaseFetch } from "@/lib/supabase/fetch";

export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.VERCEL_ENV === "production") {
    return new NextResponse(null, { status: 404 });
  }

  const edgeUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const directUrl = process.env.NEXT_PUBLIC_SUPABASE_DIRECT_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!edgeUrl || !directUrl || !publishableKey) {
    return NextResponse.json(
      { ok: false, reason: "missing_supabase_fallback_configuration" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  const startedAt = performance.now();
  const supabaseFetch = createSupabaseFetch({ edgeUrl, directUrl });
  try {
    const headers = { apikey: publishableKey };
    const [auth, rest] = await Promise.all([
      supabaseFetch(`${edgeUrl.replace(/\/+$/, "")}/auth/v1/health`, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      }),
      supabaseFetch(`${edgeUrl.replace(/\/+$/, "")}/rest/v1/`, {
        headers: { ...headers, Accept: "application/openapi+json" },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      }),
    ]);

    const result = {
      ok: auth.ok && rest.ok,
      authStatus: auth.status,
      restStatus: rest.status,
      authFallbackUsed: auth.headers.get("x-autonomiq-supabase-fallback") === "direct",
      restFallbackUsed: rest.headers.get("x-autonomiq-supabase-fallback") === "direct",
      latencyMs: Math.round(performance.now() - startedAt),
      primary: "cloudflare-worker",
      fallback: "direct-supabase",
    };
    console.info("SUPABASE_EDGE_FALLBACK_HEALTH", result);
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        reason: "supabase_upstream_unreachable",
        latencyMs: Math.round(performance.now() - startedAt),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
}
