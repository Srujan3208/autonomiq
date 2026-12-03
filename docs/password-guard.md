# AUTONOMIQ Password Guard

## What is implemented in this branch

- A server-side Edge Function at `supabase/functions/password-guard`.
- HIBP Pwned Passwords range checks using SHA-1 k-anonymity: only the first five hexadecimal characters of the SHA-1 digest are sent to HIBP. The full password and full digest are never sent.
- A private SHA-256 blocklist in `private.password_blocklist`.
- Atomic per-IP rate limiting using hashed IP identifiers.
- Signup HMAC marker: the Edge Function signs the normalized email and a five-minute timestamp using a key held in Supabase Vault.
- A Before User Created Postgres hook function that rejects unsigned email signups while allowing Google OAuth.
- Frontend email signup and reset-password flows routed through the Edge Function.

## One required dashboard action

The database hook function exists, but Supabase Auth hooks are configured in the project dashboard and are not activated merely by creating the SQL function.

1. Open Supabase Dashboard > Authentication > Hooks.
2. Add a **Before User Created** hook using the Postgres function `public.hook_password_guard_before_user_created(jsonb)`.
3. Save and verify that the hook is enabled before allowing public email/password signup.
4. Keep Google OAuth enabled. The hook explicitly permits providers other than `email`.
5. Test a direct call to `/auth/v1/signup` without the HMAC metadata: it must be rejected with HTTP 403.
6. Test signup through the AUTONOMIQ Password Guard Edge Function: it should pass the hook only after the local blocklist and HIBP checks pass.

Until step 2 is completed, the hook function's SQL tests pass but direct Supabase Auth signup is **not yet blocked**. Do not describe bypass protection as active until this dashboard setting is verified.

## Runtime secrets

The HMAC key is stored in Supabase Vault under `autonomiq_password_guard_hook_secret`. Its secret id is referenced by the Edge Function. Do not copy the key into Git, frontend environment variables, logs, or client metadata. The metadata contains only a short-lived HMAC signature.

The Edge Function uses Supabase's built-in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` environment variables. Set `APP_ORIGIN` to the exact production AUTONOMIQ origin before enabling browser requests.

## Important Supabase Free limitation

The Before User Created hook can enforce the signup gate, but Supabase Free does not provide a hook that intercepts every password update request. The app's reset-password flow now calls the guarded Edge Function, which validates the password and verifies the recovery/session JWT before updating the password. A user who deliberately calls Supabase Auth's password-update endpoint directly can bypass this app-level check unless password updates are moved behind an auth architecture that can enforce them centrally. Do not claim complete direct-API enforcement for password changes on Free.

## Password policy

- 12–128 Unicode code points.
- Reject control characters.
- Reject the local common-password blocklist.
- Reject passwords reported as compromised by HIBP.
- Fail closed when HIBP, Vault, the blocklist, or rate limiting is unavailable.
- Never log passwords or full password digests.

## Database verification already run

- 17 private common-password hashes seeded.
- Anonymous and authenticated roles cannot read the private blocklist.
- Service-side blocklist RPC blocks a seeded common password and allows an unrelated digest.
- Rate-limit RPC allows two test requests and rejects the third at a limit of two.
- Hook function accepts a valid HMAC, rejects an unsigned email signup, and permits Google OAuth.
- The SQL tests do not prove that the Auth dashboard hook is enabled.
