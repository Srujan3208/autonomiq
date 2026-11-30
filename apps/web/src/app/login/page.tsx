"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const supabase = createClient();
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (authError) throw authError;
      if (data.user) {
        const response = await fetch("/api/onboarding/workspace", { method: "POST" });
        if (!response.ok) throw new Error("Signed in, but workspace setup did not finish. Please retry.");
      }
      router.replace("/");
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to sign in."); }
    finally { setBusy(false); }
  }

  return <main className="auth-shell"><section className="auth-card">
    <Link href="/" className="auth-brand"><span>◈</span> AUTONOMIQ</Link>
    <p className="auth-eyebrow">WELCOME BACK</p><h1>Sign in to your workspace</h1>
    <p className="auth-muted">Continue building intelligent automations.</p>
    <form onSubmit={submit} className="auth-form">
      <label>Email address<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com"/></label>
      <label>Password<input type="password" autoComplete="current-password" required minLength={8} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password"/></label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button disabled={busy} type="submit">{busy ? "Signing in…" : "Sign in"}</button>
    </form>
    <p className="auth-switch">New to AUTONOMIQ? <Link href="/signup">Create an account</Link></p>
    <Link href="/" className="auth-back">← Back to workspace preview</Link>
  </section></main>;
}
