"use client";
import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ArrowRight, ShieldCheck, Sparkles } from "lucide-react";

export default function LoginPage() {
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 async function google(){
  setBusy(true);setError("");
  try{
   const supabase=createClient();
   const {error}=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:window.location.origin+"/auth/callback?next=/"}});
   if(error)throw error;
  }catch(e){setError(e instanceof Error?e.message:"Google sign-in is unavailable.");setBusy(false);}
 }
 return <main className="auth-shell auth-shell-premium"><div className="auth-glow auth-glow-one"/><div className="auth-glow auth-glow-two"/><section className="auth-card auth-card-premium">
  <Link href="/" className="auth-brand"><span>◈</span> AUTONOMIQ</Link>
  <div className="auth-mark"><Sparkles size={18}/><span>YOUR AUTOMATION WORKSPACE</span></div>
  <p className="auth-eyebrow">WELCOME TO AUTONOMIQ</p><h1>One sign-in. Every workflow.</h1>
  <p className="auth-muted">Securely access your workspace and orchestrate your automations.</p>
  <button type="button" className="auth-google" onClick={google} disabled={busy}>
   <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/><path fill="#4A90E2" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3Z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 5.9 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12Z"/></svg>
   {busy?"Connecting to Google…":"Continue with Google"} <ArrowRight size={16}/>
  </button>
  {error&&<p className="auth-error" role="alert">{error}</p>}
  <div className="auth-trust-row"><ShieldCheck size={16}/> Google secure sign-in · No password to manage</div>
  <p className="auth-switch">Need an account? <Link href="/signup">Get started</Link></p>
  <p className="auth-legal">By continuing, you agree to our Terms of Service and Privacy Policy.</p>
 </section><div className="auth-side-note"><span/> SECURE WORKSPACE ACCESS <span>•</span> BUILT FOR TEAMS</div></main>;
}
