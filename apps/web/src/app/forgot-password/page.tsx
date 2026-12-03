"use client";
import Link from "next/link";
import Image from "next/image";
import {FormEvent,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import {ArrowLeft,Mail,ShieldCheck} from "lucide-react";
export default function ForgotPasswordPage(){
 const [email,setEmail]=useState("");const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [sent,setSent]=useState(false);
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError("");try{const supabase=createClient();const {error}=await supabase.auth.resetPasswordForEmail(email.trim(),{redirectTo:window.location.origin+"/auth/callback?next=/reset-password"});if(error)throw error;setSent(true);}catch(e){setError(e instanceof Error?e.message:"Unable to send reset email.");}finally{setBusy(false);}}
 return <main className="auth-shell auth-shell-premium"><div className="auth-glow auth-glow-one"/><div className="auth-glow auth-glow-two"/><section className="auth-card auth-card-premium"><Link href="/" className="auth-brand"><Image src="/autonomiq-mark.svg" alt="" width={30} height={30} priority/> AUTONOMIQ</Link><div className="auth-icon-large"><ShieldCheck size={23}/></div><p className="auth-eyebrow">ACCOUNT RECOVERY</p><h1>{sent?"Check your inbox":"Reset your password"}</h1><p className="auth-muted">{sent?"If an account exists for this email, a secure password reset link is on its way.":"Enter the email address associated with your AUTONOMIQ account. We'll send you a secure reset link."}</p>{!sent&&<form onSubmit={submit} className="auth-form auth-form-premium"><label>Email address<div className="auth-input-wrap"><Mail size={16}/><input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com"/></div></label>{error&&<p className="auth-error" role="alert">{error}</p>}<button disabled={busy} type="submit">{busy?"Sending link…":<>Send reset link <ArrowLeft size={16}/></>}</button></form>}<p className="auth-switch"><Link href="/login">← Back to sign in</Link></p></section><div className="auth-side-note"><span/> SECURE ACCOUNT RECOVERY</div></main>;
}
