"use client";
import Link from "next/link";
import Image from "next/image";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, Sparkles } from "lucide-react";

export default function LoginPage() {
 const router=useRouter();
 const [email,setEmail]=useState(""); const [password,setPassword]=useState("");
 const [busy,setBusy]=useState(false); const [googleBusy,setGoogleBusy]=useState(false);
 const [showPassword,setShowPassword]=useState(false); const [error,setError]=useState("");
 useEffect(()=>{const code=new URLSearchParams(window.location.search).get("error");if(!code)return;const messages:Record<string,string>={auth_callback:"Google sign-in could not be completed. Please try again.",session_restore:"Your sign-in completed but the session could not be restored. Please try again.",workspace:"Your account is signed in, but workspace setup failed. Please retry.",auth_not_configured:"Authentication is not configured on this deployment."};const timer=window.setTimeout(()=>setError(messages[code]||"Sign-in could not be completed. Please try again."),0);return()=>window.clearTimeout(timer);},[]);
 function getNextPath(){const value=new URLSearchParams(window.location.search).get("next");if(!value||!value.startsWith("/")||value.startsWith("//")||value.includes("\\"))return "/";try{const resolved=new URL(value,window.location.origin);return resolved.origin===window.location.origin?resolved.pathname+resolved.search+resolved.hash:"/";}catch{return "/";}}
 async function finishLogin(){
  const response=await fetch("/api/onboarding/workspace",{method:"POST"});
  if(!response.ok) throw new Error("Your account is signed in, but workspace setup did not finish. Please retry.");
  router.replace(getNextPath());router.refresh();
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError("");
  try{const supabase=createClient();const {data,error}=await supabase.functions.invoke("auth-login-guard",{body:{email:email.trim(),password}});if(error){let message=error.message||"Sign-in service returned an error.";const context=(error as {context?:Response}).context;if(context instanceof Response){const payload=await context.clone().json().catch(()=>null);if(typeof payload?.error==="string")message=payload.error;else if(typeof payload?.message==="string")message=payload.message;}else if(context&&typeof context==="object"){const payload=context as {error?:unknown;message?:unknown};if(typeof payload.error==="string")message=payload.error;else if(typeof payload.message==="string")message=payload.message;}throw new Error(message);}if(!data?.ok||!data.session)throw new Error(data?.error||"Email or password is incorrect.");const {error:sessionError}=await supabase.auth.setSession({access_token:data.session.access_token,refresh_token:data.session.refresh_token});if(sessionError)throw sessionError;const {error:auditError}=await supabase.functions.invoke("session-audit",{body:{source:"password"}});if(auditError)console.warn("Session audit unavailable:",auditError.message);await finishLogin();}
  catch(e){setError(e instanceof Error?e.message:"Unable to sign in. Please try again.");}
  finally{setBusy(false);}
 }
 async function google(){
  setGoogleBusy(true);setError("");
  try{const supabase=createClient();const {error}=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:window.location.origin+"/auth/callback?next="+encodeURIComponent(getNextPath())}});if(error)throw error;}
  catch(e){setError(e instanceof Error?e.message:"Google sign-in is unavailable.");setGoogleBusy(false);}
 }
 return <main className="auth-shell auth-shell-premium"><div className="auth-glow auth-glow-one"/><div className="auth-glow auth-glow-two"/><section className="auth-card auth-card-premium">
  <Link href="/" className="auth-brand"><Image src="/autonomiq-mark.svg" alt="" width={30} height={30} priority/> AUTONOMIQ</Link>
  <div className="auth-mark"><Sparkles size={18}/><span>YOUR AUTOMATION WORKSPACE</span></div>
  <p className="auth-eyebrow">WELCOME BACK</p><h1>Sign in to your workspace</h1>
  <p className="auth-muted">Build, orchestrate and scale intelligent workflows.</p>
  <button type="button" className="auth-google" onClick={google} disabled={googleBusy||busy}><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/><path fill="#4A90E2" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3Z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 5.9 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12Z"/></svg>{googleBusy?"Connecting to Google…":"Continue with Google"}</button>
  <div className="auth-divider"><span/> <b>OR CONTINUE WITH EMAIL</b> <span/></div>
  <form onSubmit={submit} className="auth-form auth-form-premium">
   <label>Email address<div className="auth-input-wrap"><Mail size={16}/><input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com"/></div></label>
   <label>Password<div className="auth-input-wrap"><LockKeyhole size={16}/><input type={showPassword?"text":"password"} autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password"/><button type="button" className="auth-eye" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?"Hide password":"Show password"}>{showPassword?<EyeOff size={16}/>:<Eye size={16}/>}</button></div></label>
   <div className="auth-forgot-row"><Link href="/forgot-password">Forgot password?</Link></div>
   {error&&<p className="auth-error" role="alert">{error}</p>}
   <button disabled={busy||googleBusy} type="submit">{busy?"Signing in…":<>Sign in to AUTONOMIQ <ArrowRight size={16}/></>}</button>
  </form>
  <p className="auth-switch">New to AUTONOMIQ? <Link href="/signup">Create an account</Link></p>
  <p className="auth-legal">By continuing, you acknowledge our <Link href="/privacy">Privacy & Security notice</Link>.</p>
 </section><div className="auth-side-note"><span/> SECURE WORKSPACE ACCESS <span>•</span> BUILT FOR TEAMS</div></main>;
}
