import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  // This diagnostic is intentionally unavailable on production deployments.
  if (process.env.VERCEL_ENV === "production") {
    return new NextResponse(null, { status: 404 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !publishableKey) {
    return NextResponse.json(
      { ok: false, reason: "missing_public_supabase_configuration" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  const startedAt = performance.now();
  try {
    const headers = { apikey: publishableKey };
    const [auth, rest] = await Promise.all([
      fetch(`${supabaseUrl}/auth/v1/health`, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      }),
      fetch(`${supabaseUrl}/rest/v1/`, {
        headers: { ...headers, Accept: "application/openapi+json" },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      }),
    ]);

    const result = {
      ok: auth.ok && rest.ok,
      authStatus: auth.status,
      restStatus: rest.status,
      latencyMs: Math.round(performance.now() - startedAt),
      upstream: "direct-supabase",
    };
    console.info("SUPABASE_DIRECT_HEALTH", result);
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
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
