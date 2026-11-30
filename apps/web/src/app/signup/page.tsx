"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const supabase = createClient();
      const { data, error: authError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { display_name: name.trim() },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (authError) throw authError;
      if (data.session && data.user) {
        const response = await fetch("/api/onboarding/workspace", { method: "POST" });
        if (!response.ok) throw new Error("Account created, but workspace setup did not finish. Please sign in to retry.");
        router.replace("/");
        router.refresh();
      } else {
        setMessage("Account created. Check your email to confirm your address, then return here to sign in.");
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to create account."); }
    finally { setBusy(false); }
  }

  return <main className="auth-shell"><section className="auth-card">
    <Link href="/" className="auth-brand"><span>◈</span> AUTONOMIQ</Link>
    <p className="auth-eyebrow">GET STARTED</p><h1>Create your account</h1>
    <p className="auth-muted">Your first workspace will be created automatically.</p>
    <form onSubmit={submit} className="auth-form">
      <label>Your name<input autoComplete="name" required maxLength={48} value={name} onChange={e=>setName(e.target.value)} placeholder="Full name"/></label>
      <label>Email address<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com"/></label>
      <label>Password<input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters"/></label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {message && <p className="auth-success" role="status">{message}</p>}
      <button disabled={busy} type="submit">{busy ? "Creating account…" : "Create account"}</button>
    </form>
    <p className="auth-switch">Already have an account? <Link href="/login">Sign in</Link></p>
    <Link href="/" className="auth-back">← Back to workspace preview</Link>
  </section></main>;
}
