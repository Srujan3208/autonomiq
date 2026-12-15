import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password", "/auth", "/features", "/privacy"];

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

function createNonce() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function buildContentSecurityPolicy(nonce: string) {
  // The Supabase SDK uses NEXT_PUBLIC_SUPABASE_URL for Auth, REST, Storage,
  // Functions and Realtime. Keep the browser policy aligned with that same
  // configured origin so production traffic can pass through the Cloudflare
  // edge proxy without opening connect-src to arbitrary hosts.
  let supabaseHttpsOrigin = "https://bfcqbiewvpngscjybosp.supabase.co";
  let supabaseWssOrigin = "wss://bfcqbiewvpngscjybosp.supabase.co";
  try {
    const configuredBackend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || supabaseHttpsOrigin);
    if (configuredBackend.protocol === "https:") {
      supabaseHttpsOrigin = configuredBackend.origin;
      supabaseWssOrigin = `wss://${configuredBackend.host}`;
    }
  } catch {
    // Retain the known Supabase origin if configuration is malformed.
  }

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    `script-src-elem 'self' 'nonce-${nonce}'`,
    "script-src-attr 'none'",
    `style-src 'self' 'nonce-${nonce}' https://fonts.googleapis.com`,
    `style-src-elem 'self' 'nonce-${nonce}' https://fonts.googleapis.com`,
    "style-src-attr 'unsafe-inline'",
    \`img-src 'self' data: blob: ${supabaseHttpsOrigin} https://avatars.githubusercontent.com https://lh3.googleusercontent.com\`,
    "font-src 'self' data: https://fonts.gstatic.com",
    \`connect-src 'self' ${supabaseHttpsOrigin} ${supabaseWssOrigin} https://accounts.google.com https://www.googleapis.com https://oauth2.googleapis.com\`,
    \`frame-src 'self' https://accounts.google.com ${supabaseHttpsOrigin}\`,
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "upgrade-insecure-requests",
  ].join("; ");
}

function isValidClientIp(value: string | null): value is string {
  if (!value || value.length > 64 || value.includes("%")) return false;
  const ip = value.trim().replace(/^\[|\]$/g, "");
  const ipv4 = ip.split(".");
  if (ipv4.length === 4) {
    return ipv4.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
  }
  return ip.includes(":") && /^[0-9a-f:.]+$/i.test(ip) && ip.length <= 45;
}

async function hmacFingerprint(secret: string, purpose: string, value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(purpose + ":" + value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isApi = pathname.startsWith("/api/");
  const isPublic = isPublicPath(pathname);
  const nonce = createNonce();
  const csp = buildContentSecurityPolicy(nonce);

  // Next.js reads the request CSP to attach the nonce to framework-generated scripts.
  // The response CSP is the browser-enforced policy for this request.
  const createNextResponse = () => {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);
    requestHeaders.set("cookie", request.cookies.toString());
    const next = NextResponse.next({ request: { headers: requestHeaders } });
    next.headers.set("Content-Security-Policy", csp);
    return next;
  };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    if (!isApi && !isPublic) {
      const redirect = NextResponse.redirect(new URL("/login?error=auth_not_configured", request.url));
      redirect.headers.set("Content-Security-Policy", csp);
      return redirect;
    }
    return createNextResponse();
  }

  let response = createNextResponse();
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = createNextResponse();
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data, error } = await supabase.auth.getClaims();
  const refreshErrorCode = String((error as { code?: string } | null)?.code || "");
  const refreshErrorMessage = String(error?.message || "");
  const invalidRefreshToken =
    ["refresh_token_not_found", "invalid_refresh_token", "refresh_token_already_used", "refresh_token_expired"].includes(refreshErrorCode) ||
    /invalid refresh token|refresh token not found|refresh token expired/i.test(refreshErrorMessage);

  if (invalidRefreshToken) {
    const authCookies = request.cookies.getAll().filter(({ name }) => name.startsWith("sb-") && name.includes("-auth-token"));
    authCookies.forEach(({ name }) => {
      request.cookies.delete(name);
      response.cookies.delete(name);
    });
  }

  const userId = !error && typeof data?.claims?.sub === "string" ? data.claims.sub : null;
  const authenticated = Boolean(userId);

  // Record a keyed HMAC of the trusted edge IP, never the raw address.
  // One observation per user/IP every five minutes bounds database write volume.
  const ipHashSecret = process.env.IP_HASH_SECRET;
  const clientIp = request.headers.get("x-real-ip");
  if (authenticated && !isApi && ipHashSecret && isValidClientIp(clientIp)) {
    try {
      const userAgent = request.headers.get("user-agent") || "";
      const [ipFingerprint, userAgentFingerprint] = await Promise.all([
        hmacFingerprint(ipHashSecret, "autonomiq-user-ip-v1", clientIp),
        hmacFingerprint(ipHashSecret, "autonomiq-user-agent-v1", userAgent.slice(0, 512)),
      ]);
      const { error: telemetryError } = await supabase.rpc("record_user_ip_activity", {
        p_ip_fingerprint: ipFingerprint,
        p_user_agent_fingerprint: userAgentFingerprint,
        p_path: pathname.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "/:id").replace(/\/\d+(?=\/|$)/g, "/:id").replace(/\/[^/]*@[^/]+/g, "/:id").slice(0, 200),
      });
      if (telemetryError) console.warn("Security telemetry write failed:", telemetryError.code || "unknown");
    } catch {
      // Telemetry must never prevent a user from accessing the application.
    }
  }

  if (!isPublic && !isApi) response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");

  if (!authenticated && !isPublic && !isApi) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
    const redirect = NextResponse.redirect(loginUrl);
    redirect.headers.set("Content-Security-Policy", csp);
    redirect.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  if (authenticated && (pathname === "/login" || pathname === "/signup")) {
    const next = safeNextPath(request.nextUrl.searchParams.get("next"));
    const redirect = NextResponse.redirect(new URL(next, request.url));
    redirect.headers.set("Content-Security-Policy", csp);
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
