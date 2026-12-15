type AuthContext = "signin" | "signup" | "oauth" | "reset";

export function getAuthErrorMessage(error: unknown, context: AuthContext): string {
  const value = error && typeof error === "object" ? error as { code?: unknown; status?: unknown; name?: unknown; message?: unknown } : {};
  const code = typeof value.code === "string" ? value.code.toLowerCase() : "";
  const name = typeof value.name === "string" ? value.name : "";
  const message = typeof value.message === "string" ? value.message.toLowerCase() : "";
  if (name === "AbortError" || message.includes("failed to fetch") || message.includes("network")) return "Connection problem. Check your internet connection and try again.";
  if (code === "invalid_credentials" || code === "user_not_found" || code === "email_not_found") return "The email or password you entered is incorrect. Please try again.";
  if (code === "email_not_confirmed") return "Please verify your email address using the link we sent before signing in.";
  if (code === "user_banned") return "Your account is temporarily unavailable. Please contact support if you need help.";
  if (code === "session_not_found" || code === "bad_jwt" || code === "refresh_token_not_found") return context === "reset" ? "Your reset link has expired. Request a new password reset email." : "Your session has expired. Please sign in again.";
  if (code === "signup_disabled") return "New account registration is temporarily unavailable. Please try again later.";
  if (code === "weak_password") return "Choose a stronger password with at least 12 characters.";
  if (code.includes("rate_limit") || code.includes("too_many") || value.status === 429) return "Too many attempts. Please wait a few minutes and try again.";
  if (context === "oauth" && (message.includes("cancel") || message.includes("popup_closed"))) return "Google sign-in was cancelled. You can try again whenever you’re ready.";
  if (context === "signin") return "We couldn’t sign you in. Check your details and try again.";
  if (context === "signup") return "We couldn’t create your account right now. Please try again shortly.";
  if (context === "reset") return "We couldn’t update your password. Request a new reset link and try again.";
  return "Google sign-in is temporarily unavailable. Please try again.";
}
