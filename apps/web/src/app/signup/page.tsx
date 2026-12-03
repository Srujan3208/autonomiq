"use client";
import Link from "next/link";
import { FormEvent,useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ArrowRight,Eye,EyeOff,LockKeyhole,Mail,UserRound,Sparkles } from "lucide-react";

function getNextPath(){const value=new URLSearchParams(window.location.search).get("next");if(!value||!value.startsWith("/")||value.startsWith("//")||value.includes("\\"))return "/";try{const resolved=new URL(value,window.location.origin);return resolved.origin===window.location.origin?resolved.pathname+resolved.search+resolved.hash:"/";}catch{return "/";}}
export default function SignupPage(){
 const router=useRouter();const [name,setName]=useState("");const [email,setEmail]=useState("");const [password,setPassword]=useState("");const [confirm,setConfirm]=useState("");
 const [busy,setBusy]=useState(false);const [googleBusy,setGoogleBusy]=useState(false);const [showPassword,setShowPassword]=useState(false);const [error,setError]=useState("");const [message,setMessage]=useState("");
 async function google(){setGoogleBusy(true);setError("");try{const supabase=createClient();const {error}=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:window.location.origin+"/auth/callback?next="+encodeURIComponent(getNextPath())}});if(error)throw error;}catch(e){setError(e instanceof Error?e.message:"Google sign-up is unavailable.");setGoogleBusy(false);}}
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError("");setMessage("");if(password!==confirm){setError("Your passwords do not match.");setBusy(false);return;}try{const supabase=createClient();const {data,error}=await supabase.functions.invoke("password-guard",{body:{action:"signup",email:email.trim(),password,displayName:name.trim(),emailRedirectTo:window.location.origin+"/auth/callback?next="+encodeURIComponent(getNextPath())}});if(error)throw error;if(!data?.ok)throw new Error(data?.error||"Password security check could not be completed.");setMessage(data.message||"Your account request was received. Check your inbox for the verification email.");setPassword("");setConfirm("");}catch(e){setError(e instanceof Error?e.message:"Unable to create your account.");}finally{setBusy(false);}}
 return <main className="auth-shell auth-shell-premium"><div className="auth-glow auth-glow-one"/><div className="auth-glow auth-glow-two"/><section className="auth-card auth-card-premium">
 <Link href="/" className="auth-brand"><img src="/autonomiq-mark.svg" alt="" width="30" height="30"/> AUTONOMIQ</Link><div className="auth-mark"><Sparkles size={18}/><span>START BUILDING SMARTER</span></div>
 <p className="auth-eyebrow">CREATE YOUR ACCOUNT</p><h1>Your next workflow starts here.</h1><p className="auth-muted">Create your account and get your own automation workspace.</p>
 <button type="button" className="auth-google" onClick={google} disabled={googleBusy||busy}><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/><path fill="#4A90E2" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3Z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 5.9 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12Z"/></svg>{googleBusy?"Connecting to Google…":"Sign up with Google"}</button>
 <div className="auth-divider"><span/><b>OR CREATE WITH EMAIL</b><span/></div>
 <form onSubmit={submit} className="auth-form auth-form-premium">
 <label>Full name<div className="auth-input-wrap"><UserRound size={16}/><input autoComplete="name" required maxLength={48} value={name} onChange={e=>setName(e.target.value)} placeholder="Your name"/></div></label>
 <label>Email address<div className="auth-input-wrap"><Mail size={16}/><input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com"/></div></label>
 <label>Password<div className="auth-input-wrap"><LockKeyhole size={16}/><input type={showPassword?"text":"password"} autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Create a strong password"/><button type="button" className="auth-eye" onClick={()=>setShowPassword(v=>!v)} aria-label="Toggle password visibility">{showPassword?<EyeOff size={16}/>:<Eye size={16}/>}</button></div></label>
 <label>Confirm password<div className="auth-input-wrap"><LockKeyhole size={16}/><input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="Re-enter your password"/></div></label>
 <p className="auth-password-hint">Use 12–128 characters. AUTONOMIQ checks common and known breached passwords before account creation.</p>
 {error&&<p className="auth-error" role="alert">{error}</p>}{message&&<p className="auth-success" role="status">{message}</p>}
 <button disabled={busy||googleBusy} type="submit">{busy?"Creating account…":<>Create account <ArrowRight size={16}/></>}</button>
 </form><p className="auth-switch">Already have an account? <Link href="/login">Sign in</Link></p><p className="auth-legal">By creating an account, you agree to our Terms of Service and Privacy Policy.</p>
 </section><div className="auth-side-note"><span/> SECURE WORKSPACE ACCESS <span>•</span> BUILT FOR TEAMS</div></main>;
}
