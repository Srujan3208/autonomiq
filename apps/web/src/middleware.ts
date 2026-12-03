import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password", "/auth", "/features"];

function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(path + "/"));
}

function safeNextPath(value: string | null, fallback = "/") {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  try {
    const resolved = new URL(value, "https://autonomiq.invalid");
    return resolved.origin === "https://autonomiq.invalid" ? resolved.pathname + resolved.search + resolved.hash : fallback;
  } catch {
    return fallback;
  }
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isApi = pathname.startsWith("/api/");
  const isPublic = isPublicPath(pathname);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    if (!isApi && !isPublic) return NextResponse.redirect(new URL("/login?error=auth_not_configured", request.url));
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Verify claims here so refresh-token rotation is propagated to both the request and response.
  const { data, error } = await supabase.auth.getClaims();
  const refreshErrorCode = String((error as { code?: string } | null)?.code || "");
  const refreshErrorMessage = String(error?.message || "");
  const invalidRefreshToken =
    ["refresh_token_not_found", "invalid_refresh_token", "refresh_token_already_used", "refresh_token_expired"].includes(refreshErrorCode) ||
    /invalid refresh token|refresh token not found|refresh token expired/i.test(refreshErrorMessage);

  // A revoked or rotated refresh token must not be retried on every navigation.
  // Clear only Supabase auth cookies; leave unrelated application cookies untouched.
  if (invalidRefreshToken) {
    const authCookies = request.cookies.getAll().filter(({ name }) => name.startsWith("sb-") && name.includes("-auth-token"));
    authCookies.forEach(({ name }) => {
      request.cookies.delete(name);
      response.cookies.delete(name);
    });
  }

  const authenticated = !error && Boolean(data?.claims?.sub);

  if (!isPublic && !isApi) response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");

  if (!authenticated && !isPublic && !isApi) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
    const redirect = NextResponse.redirect(loginUrl);
    redirect.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  if (authenticated && (pathname === "/login" || pathname === "/signup")) {
    const next = safeNextPath(request.nextUrl.searchParams.get("next"));
    const redirect = NextResponse.redirect(new URL(next, request.url));
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
