import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2";
const SUPABASE_URL=Deno.env.get("SUPABASE_URL")!,ANON=Deno.env.get("SUPABASE_ANON_KEY")!,SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(SUPABASE_URL,SERVICE,{auth:{persistSession:false,autoRefreshToken:false}});
const APP_ORIGIN=Deno.env.get("APP_ORIGIN")??"https://autonomiq-nu.vercel.app";
const ALLOWED_APP_ORIGINS=new Set([APP_ORIGIN,"https://autonomiq-nu.vercel.app","https://autonomiq.vercel.app"]);
const cors={"Access-Control-Allow-Origin":APP_ORIGIN,"Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Vary":"Origin"};
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const callbackResult=(code:string,provider?:string)=>{const target=new URL("/integrations",APP_ORIGIN);target.searchParams.set("oauth_error",code);if(provider)target.searchParams.set("provider",provider);return Response.redirect(target.toString(),302);};
const oauthFailure=(code:string,provider:string,details?:unknown)=>{const safe=details&&typeof details==="object"?details as Record<string,unknown>:{};console.error("INTEGRATION_OAUTH_FAILURE",{code,provider,dbCode:String(safe.code??"").slice(0,24),dbMessage:String(safe.message??"").replace(/(token|secret|authorization|code)\s*[:=]\s*[^\s,;]+/ig,"$1=[redacted]").slice(0,240)});return callbackResult(code,provider);};
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,"0")).join("");
const providers:any={google:{auth:"https://accounts.google.com/o/oauth2/v2/auth",token:"https://oauth2.googleapis.com/token",userinfo:"https://www.googleapis.com/oauth2/v2/userinfo",scopes:["openid","email","profile","https://www.googleapis.com/auth/gmail.send","https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/spreadsheets","https://www.googleapis.com/auth/drive.file","https://www.googleapis.com/auth/drive.metadata.readonly","https://www.googleapis.com/auth/calendar.events","https://www.googleapis.com/auth/youtube.readonly","https://www.googleapis.com/auth/youtube.force-ssl"]},slack:{auth:"https://slack.com/oauth/v2/authorize",token:"https://slack.com/api/oauth.v2.access",userinfo:"https://slack.com/api/auth.test",scopes:["chat:write","users:read","channels:read"]},github:{auth:"https://github.com/login/oauth/authorize",token:"https://github.com/login/oauth/access_token",userinfo:"https://api.github.com/user",scopes:["read:user","user:email","repo"]},microsoft:{auth:"https://login.microsoftonline.com/common/oauth2/v2.0/authorize",token:"https://login.microsoftonline.com/common/oauth2/v2.0/token",userinfo:"https://graph.microsoft.com/v1.0/me",scopes:["openid","profile","email","offline_access","User.Read","Mail.Send","Mail.Read","Mail.ReadWrite","Calendars.ReadWrite","Files.ReadWrite"]}};
async function auth(req:Request){const t=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");if(!t)return null;const c=createClient(SUPABASE_URL,ANON,{global:{headers:{Authorization:"Bearer "+t}},auth:{persistSession:false,autoRefreshToken:false}});const {data:{user},error}=await c.auth.getUser(t);return error?null:{user,client:c};}
async function workspaceAccess(wid:string,uid:string,manage=false){const {data:w}=await admin.from("workspaces").select("id,owner_id").eq("id",wid).maybeSingle();if(!w)return false;if(w.owner_id===uid)return true;const {data:m}=await admin.from("workspace_members").select("role").eq("workspace_id",wid).eq("user_id",uid).not("accepted_at","is",null).maybeSingle();return manage?["owner","admin"].includes(String(m?.role)):["owner","admin","editor"].includes(String(m?.role));}
async function config(wid:string,p:string){const {data:d,error}=await admin.from("integration_provider_configs").select("provider,client_id,client_secret_vault_id,redirect_uri,scopes").eq("workspace_id",wid).eq("provider",p).eq("enabled",true).maybeSingle();if(error||!d)return null;const {data:secret,error:se}=await admin.rpc("read_vault_secret",{p_secret_id:d.client_secret_vault_id});return se||typeof secret!=="string"?null:{...d,client_secret:secret};}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 const u=new URL(req.url),action=u.searchParams.get("action")??"";
 if(req.method==="GET"&&(action==="oauth-callback"||(!action&&(u.searchParams.has("code")||u.searchParams.has("state")||u.searchParams.has("error"))))){
  const code=u.searchParams.get("code")??"",state=u.searchParams.get("state")??"",providerError=u.searchParams.get("error");
  if(!code||!state){
   // A callback URL opened directly is not an authorization attempt. Return the user to AUTONOMIQ with an actionable status.
   return callbackResult(providerError?"provider_denied":"missing_callback_params");
  }
  const {data:states,error:se}=await admin.rpc("consume_integration_oauth_state",{p_state_hash:await sha(state)});const st=states?.[0];
  if(se||!st)return callbackResult("state_expired_or_invalid");
  if(providerError)return callbackResult(providerError==="access_denied"?"authorization_denied":"provider_error",st.provider);
  const cfg=await config(st.workspace_id,st.provider);if(!cfg)return callbackResult("provider_not_configured",st.provider);
  const p=providers[st.provider],form=new URLSearchParams({client_id:cfg.client_id,client_secret:cfg.client_secret,code,redirect_uri:cfg.redirect_uri,grant_type:"authorization_code"});
  const tokenRes=await fetch(p.token,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"},body:form});const td=await tokenRes.json().catch(()=>({}));
  if(!tokenRes.ok||td.error||!td.access_token)return callbackResult("token_exchange_failed",st.provider);
  let identity:any={};const ir=await fetch(p.userinfo,{headers:{Authorization:"Bearer "+td.access_token,"Accept":"application/json","User-Agent":"AUTONOMIQ"}});identity=await ir.json().catch(()=>({}));if(!ir.ok||(st.provider==="slack"&&!identity.ok))return callbackResult("profile_verification_failed",st.provider);
  const account=String(identity.id??identity.user_id??identity.sub??identity.team?.id??identity.team_id??identity.login??identity.mail??"unknown");
  let {data:integration}=await admin.from("integrations").select("id").eq("workspace_id",st.workspace_id).eq("provider",st.provider).eq("external_account_id",account).eq("connected_by",st.created_by).maybeSingle();
  if(!integration){const ins=await admin.from("integrations").insert({workspace_id:st.workspace_id,provider:st.provider,display_name:String(identity.name??identity.login??identity.email??identity.user?.name??identity.team?.name??st.provider).slice(0,120),external_account_id:account,status:"connected",scopes:cfg.scopes,connected_by:st.created_by,connected_at:new Date().toISOString()}).select("id").single();integration=ins.data;if(ins.error||!integration)return callbackResult("integration_record_failed",st.provider);}
  const expires=new Date(Date.now()+Math.max(60,Number(td.expires_in??3600))*1000).toISOString();
  const grantedScopes=typeof td.scope==="string"?td.scope.split(/\s+/).filter(Boolean):[];
  const saved=await admin.rpc("store_oauth_access_credential",{p_integration_id:integration.id,p_access_token:td.access_token,p_refresh_token:td.refresh_token??null,p_token_type:td.token_type??"Bearer",p_expires_at:expires,p_scopes:grantedScopes,p_actor:st.created_by});
  if(saved.error)return oauthFailure("credential_storage_failed",st.provider,saved.error);
  if(!saved.data)return oauthFailure("credential_storage_empty",st.provider,{message:"Credential writer returned no credential reference"});
  const scopeUpdate=await admin.from("integrations").update({status:"connected",scopes:grantedScopes,connected_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",integration.id).eq("workspace_id",st.workspace_id);if(scopeUpdate.error)return callbackResult("integration_scope_update_failed",st.provider);
  await admin.from("audit_events").insert({workspace_id:st.workspace_id,actor_id:st.created_by,action:"integration.oauth.connected",resource_type:"integration",resource_id:integration.id,outcome:"success",metadata:{provider:st.provider,scopeCount:grantedScopes.length,requestedScopeCount:cfg.scopes.length}});
  const redirect=new URL(st.redirect_to);if(!ALLOWED_APP_ORIGINS.has(redirect.origin)||redirect.pathname!=="/integrations")return callbackResult("invalid_return_url",st.provider);redirect.searchParams.set("integration","connected");redirect.searchParams.set("provider",st.provider);return Response.redirect(redirect.toString(),302);
 }
 const session=await auth(req);if(!session)return json({error:"Unauthorized"},401);const user=session.user,body=req.method==="POST"?await req.json().catch(()=>({})): {};
 const wid=String(body.workspaceId??u.searchParams.get("workspaceId")??"");if(!wid||!await workspaceAccess(wid,user.id,action==="configure-provider"))return json({error:"Workspace access denied"},403);
 const limit=await admin.rpc("consume_api_rate_limit",{p_workspace_id:wid,p_user_id:user.id,p_route_key:"integration:"+action,p_limit:action==="start-oauth"?8:action==="configure-provider"?5:30,p_window_seconds:60});if(limit.error||!limit.data?.allowed)return json({error:"Rate limit exceeded",retryAt:limit.data?.reset_at??null},429);
 if(action==="configure-provider"&&req.method==="POST"){
  const p=String(body.provider??"").toLowerCase(),clientId=String(body.clientId??""),secret=String(body.clientSecret??""),redirect=String(body.redirectUri??"");
  const expectedCallback=(SUPABASE_URL.endsWith("/")?SUPABASE_URL.slice(0,-1):SUPABASE_URL)+"/functions/v1/integration-oauth";if(!providers[p]||!clientId||!secret||redirect!==expectedCallback)return json({error:"Provider, client ID and client secret are required; callback URI must exactly match the AUTONOMIQ Supabase OAuth callback"},400);
  const requestedScopes=Array.isArray(body.scopes)?body.scopes.map(String).filter((s:string)=>providers[p].scopes.includes(s)):providers[p].scopes;const scopes=p==="google"?Array.from(new Set([...requestedScopes,"https://www.googleapis.com/auth/gmail.send","https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/gmail.modify","https://www.googleapis.com/auth/drive.file","https://www.googleapis.com/auth/drive.metadata.readonly","https://www.googleapis.com/auth/calendar.events"])):requestedScopes;
  const {error}=await admin.rpc("store_oauth_provider_config",{p_workspace_id:wid,p_provider:p,p_client_id:clientId,p_client_secret:secret,p_redirect_uri:redirect,p_scopes:scopes,p_actor:user.id});if(error)return json({error:"Vault credential storage failed"},500);
  return json({ok:true,provider:p,configured:true,clientSecretStored:true});
 }
 if(action==="set-sharing"&&req.method==="POST"){
  const sharingScope=String(body.sharingScope??"");
  if(!["private","workspace"].includes(sharingScope))return json({error:"sharingScope must be private or workspace"},400);
  const integrationId=String(body.integrationId??"");
  const modelProviderId=String(body.modelProviderId??"");
  if(Boolean(integrationId)===Boolean(modelProviderId))return json({error:"Provide exactly one integrationId or modelProviderId"},400);
  let updated=false;
  if(integrationId){
   const {data:credential,error}=await admin.from("integration_credentials").select("id,integration_id,owner_user_id,sharing_scope").eq("integration_id",integrationId).eq("workspace_id",wid).eq("owner_user_id",user.id).is("revoked_at",null).maybeSingle();
   if(error||!credential)return json({error:"Credential not found or you are not its owner"},404);
   const {error:updateError}=await admin.from("integration_credentials").update({sharing_scope:sharingScope,updated_at:new Date().toISOString()}).eq("id",credential.id).eq("workspace_id",wid).eq("owner_user_id",user.id);
   if(updateError)return json({error:"Credential sharing could not be updated"},500);
   await admin.from("audit_events").insert({workspace_id:wid,actor_id:user.id,action:"integration.credential.sharing_changed",resource_type:"integration_credential",resource_id:credential.id,outcome:"success",metadata:{sharingScope}});
   updated=true;
  }else{
   const {data:provider,error}=await admin.from("model_providers").select("id,owner_user_id,sharing_scope").eq("id",modelProviderId).eq("workspace_id",wid).eq("owner_user_id",user.id).maybeSingle();
   if(error||!provider)return json({error:"Model provider credential not found or you are not its owner"},404);
   const {error:updateError}=await admin.from("model_providers").update({sharing_scope:sharingScope,updated_at:new Date().toISOString()}).eq("id",modelProviderId).eq("workspace_id",wid).eq("owner_user_id",user.id);
   if(updateError)return json({error:"Model provider sharing could not be updated"},500);
   await admin.from("audit_events").insert({workspace_id:wid,actor_id:user.id,action:"model_provider.credential.sharing_changed",resource_type:"model_provider",resource_id:modelProviderId,outcome:"success",metadata:{sharingScope}});
   updated=true;
  }
  return json({ok:updated,sharingScope,credentialValueReturned:false});
 }
 if(action==="start-oauth"&&req.method==="POST"){
  const p=String(body.provider??"").toLowerCase();if(!providers[p])return json({error:"Unsupported provider"},400);const cfg=await config(wid,p);if(!cfg)return json({error:"Configure this provider's OAuth client credentials first"},409);
  const callback=String(body.callbackUrl??"");let callbackUrl:URL;try{callbackUrl=new URL(callback);}catch{return json({error:"Callback URL is invalid"},400);}if(callbackUrl.protocol!=="https:"||!ALLOWED_APP_ORIGINS.has(callbackUrl.origin)||callbackUrl.pathname!=="/integrations")return json({error:"Callback must use an approved AUTONOMIQ integrations URL"},400);
  const state=crypto.randomUUID()+"."+crypto.randomUUID();const {error}=await admin.from("integration_oauth_states").insert({workspace_id:wid,provider:p,state_hash:await sha(state),redirect_to:callback,created_by:user.id,expires_at:new Date(Date.now()+600000).toISOString()});if(error)return json({error:"Could not create OAuth state"},500);
  const a=new URL(providers[p].auth);a.searchParams.set("client_id",cfg.client_id);a.searchParams.set("redirect_uri",cfg.redirect_uri);a.searchParams.set("response_type","code");a.searchParams.set("state",state);a.searchParams.set("scope",cfg.scopes.join(" "));
  if(p==="google"){a.searchParams.set("access_type","offline");a.searchParams.set("prompt","consent");}if(p==="slack")a.searchParams.set("user_scope",cfg.scopes.join(","));
  return json({ok:true,provider:p,authorizationUrl:a.toString(),expiresInSeconds:600});
 }
 if(action==="disconnect"&&req.method==="POST"){
  const id=String(body.integrationId??"");const {data:row}=await admin.from("integrations").select("id,provider,connected_by").eq("id",id).eq("workspace_id",wid).eq("connected_by",user.id).maybeSingle();if(!row)return json({error:"Integration not found"},404);
  const {data:creds}=await admin.from("integration_credentials").select("id,vault_secret_id").eq("integration_id",id).eq("workspace_id",wid).eq("owner_user_id",user.id).is("revoked_at",null);
  let remoteRevocation="unsupported";
  if(creds?.length){const {data:stored}=await admin.rpc("read_vault_secret",{p_secret_id:creds[0].vault_secret_id});let tok:any={};try{tok=JSON.parse(String(stored??"{}"));}catch{} try{if(row.provider==="google"){const rr=await fetch("https://oauth2.googleapis.com/revoke",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({token:tok.refresh_token??tok.access_token})});remoteRevocation=rr.ok?"revoked":"failed";}else if(row.provider==="slack"){const rr=await fetch("https://slack.com/api/auth.revoke",{method:"POST",headers:{Authorization:"Bearer "+tok.access_token,"Content-Type":"application/x-www-form-urlencoded"},body:""});const rd=await rr.json().catch(()=>({}));remoteRevocation=rr.ok&&rd.ok?"revoked":"failed";}else if(row.provider==="github"){const cfg=await config(wid,"github");if(cfg){const basic=btoa(cfg.client_id+":"+cfg.client_secret);const rr=await fetch("https://api.github.com/applications/"+encodeURIComponent(cfg.client_id)+"/token",{method:"DELETE",headers:{Authorization:"Basic "+basic,"Accept":"application/vnd.github+json","Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},body:JSON.stringify({access_token:tok.access_token})});remoteRevocation=rr.ok?"revoked":"failed";}}}catch{remoteRevocation="failed";}}
  for(const credential of (creds??[])){await admin.rpc("revoke_integration_credential",{p_credential_id:credential.id});}
  await admin.from("integrations").update({status:"disconnected",updated_at:new Date().toISOString()}).eq("id",id);
  await admin.from("audit_events").insert({workspace_id:wid,actor_id:user.id,action:"integration.disconnect",resource_type:"integration",resource_id:id,outcome:"success",metadata:{provider:row.provider,credentialCount:creds?.length??0,remoteRevocation}});return json({ok:true,disconnected:true,remoteRevocation});
 }
 if(action==="delete"&&req.method==="POST"){
  const id=String(body.integrationId??"");
  const {data:row,error:rowError}=await admin.from("integrations").select("id,provider,connected_by").eq("id",id).eq("workspace_id",wid).maybeSingle();
  if(rowError||!row)return json({error:"Integration not found"},404);
  const isWorkspaceAdmin=await workspaceAccess(wid,user.id,true);
  if(row.connected_by!==user.id&&!isWorkspaceAdmin)return json({error:"Only the connection owner or a workspace admin can delete this integration"},403);
  const {data:credential,error:credentialError}=await admin.from("integration_credentials").select("id,vault_secret_id,revoked_at").eq("integration_id",id).eq("workspace_id",wid).maybeSingle();
  if(credentialError)return json({error:"Could not inspect integration credential"},500);
  let remoteRevocation=credential?.revoked_at?"already_revoked":"unsupported";
  if(credential&&!credential.revoked_at){
   const {data:stored,error:readError}=await admin.rpc("read_vault_secret",{p_secret_id:credential.vault_secret_id});
   let tok:any={};
   if(!readError&&typeof stored==="string"){try{tok=JSON.parse(stored);}catch{}}
   else remoteRevocation="failed";
   try{
    const token=String(tok.refresh_token??tok.access_token??"");
    if(token&&row.provider==="google"){
     const rr=await fetch("https://oauth2.googleapis.com/revoke",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({token})});
     remoteRevocation=rr.ok?"revoked":"failed";
    }else if(token&&row.provider==="slack"){
     const rr=await fetch("https://slack.com/api/auth.revoke",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/x-www-form-urlencoded"},body:""});
     const rd=await rr.json().catch(()=>({}));
     remoteRevocation=rr.ok&&rd.ok?"revoked":"failed";
    }else if(token&&row.provider==="github"){
     const cfg=await config(wid,"github");
     if(cfg){
      const basic=btoa(cfg.client_id+":"+cfg.client_secret);
      const rr=await fetch("https://api.github.com/applications/"+encodeURIComponent(cfg.client_id)+"/token",{method:"DELETE",headers:{Authorization:"Basic "+basic,"Accept":"application/vnd.github+json","Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},body:JSON.stringify({access_token:token})});
      remoteRevocation=rr.ok?"revoked":"failed";
     }else remoteRevocation="unsupported";
    }else if(token&&row.provider!=="microsoft")remoteRevocation="unsupported";
    else if(row.provider==="microsoft")remoteRevocation="provider_managed";
   }catch{remoteRevocation="failed";}
   const {error:revokeError}=await admin.rpc("revoke_integration_credential",{p_credential_id:credential.id});
   if(revokeError)return json({error:"Could not securely revoke the stored credential; the connection was not deleted"},500);
  }
  const {error:deleteError}=await admin.from("integrations").delete().eq("id",id).eq("workspace_id",wid);
  if(deleteError)return json({error:"Provider revocation completed, but the connection record could not be deleted"},500);
  await admin.from("audit_events").insert({workspace_id:wid,actor_id:user.id,action:"integration.delete",resource_type:"integration",resource_id:id,outcome:"success",metadata:{provider:row.provider,remoteRevocation,credentialRemoved:Boolean(credential)}});
  return json({ok:true,deleted:true,remoteRevocation});
 }
 if(action==="refresh-token"&&req.method==="POST"){
  const id=String(body.integrationId??"");
  const {data:integration}=await admin.from("integrations").select("id,provider").eq("id",id).eq("workspace_id",wid).maybeSingle();if(!integration)return json({error:"Integration not found"},404);
  const {data:cred,error:credentialError}=await admin.from("integration_credentials").select("id,vault_secret_id,scopes").eq("integration_id",id).eq("workspace_id",wid).eq("owner_user_id",user.id).is("revoked_at",null).order("created_at",{ascending:false}).limit(1).maybeSingle();if(credentialError||!cred)return json({error:"No active OAuth credential owned by this user"},404);
  const {data:stored,error:readErr}=await admin.rpc("read_vault_secret",{p_secret_id:cred.vault_secret_id});if(readErr||typeof stored!=="string")return json({error:"Credential could not be read"},500);
  let token:any;try{token=JSON.parse(stored);}catch{return json({error:"Credential format invalid"},500);}
  if(!token.refresh_token)return json({error:"Provider did not issue a refresh token; reconnect with consent"},409);
  const cfg=await config(wid,integration.provider);if(!cfg)return json({error:"OAuth provider configuration missing"},409);
  const form=new URLSearchParams({client_id:cfg.client_id,client_secret:cfg.client_secret,refresh_token:token.refresh_token,grant_type:"refresh_token"});
  const response=await fetch(providers[integration.provider].token,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"},body:form});const td=await response.json().catch(()=>({}));
  if(!response.ok||td.error||!td.access_token){await admin.from("integration_credentials").update({refresh_error:"Provider token refresh failed",updated_at:new Date().toISOString()}).eq("id",cred.id);return json({error:"Provider token refresh failed; reconnect may be required"},502);}
  const expiry=new Date(Date.now()+Math.max(60,Number(td.expires_in??3600))*1000).toISOString();
  const saved=await admin.rpc("store_oauth_access_credential",{p_integration_id:id,p_access_token:td.access_token,p_refresh_token:td.refresh_token??token.refresh_token,p_token_type:td.token_type??token.token_type??"Bearer",p_expires_at:expiry,p_scopes:cred.scopes,p_actor:user.id});
  if(saved.error)return json({error:"Refreshed token could not be stored"},500);
  return json({ok:true,refreshed:true,expiresAt:expiry});
 }
 if(action==="execute-action"&&req.method==="POST"){
  const id=String(body.integrationId??""),tool=String(body.tool??"");
  const {data:integration}=await admin.from("integrations").select("id,provider,status").eq("id",id).eq("workspace_id",wid).maybeSingle();if(!integration||integration.status!=="connected")return json({error:"Connected integration not found"},404);
  const allowed:any={google:["gmail.send"],slack:["chat.postMessage"],github:["issues.create"],microsoft:["mail.send"]};
  if(!allowed[integration.provider]?.includes(tool))return json({error:"Action is not allowlisted for this provider"},403);
  const requestPlanId=String(body.requestPlanId??"");
  if(!requestPlanId)return json({error:"External write actions require an approved request plan"},403);
  const {data:approval,error:approvalError}=await admin.from("ai_request_plans").select("approval_state,state,workspace_id").eq("id",requestPlanId).eq("workspace_id",wid).maybeSingle();
  if(approvalError||!approval||!["approved","not_required"].includes(String(approval.approval_state))||["failed","cancelled"].includes(String(approval.state)))return json({error:"External write action is blocked until the exact request plan is approved"},403);
  const {data:cred}=await admin.from("integration_credentials").select("id,vault_secret_id,scopes,expires_at").eq("integration_id",id).is("revoked_at",null).order("created_at",{ascending:false}).limit(1).maybeSingle();if(!cred)return json({error:"No active credential"},409);
  let {data:stored,error:readErr}=await admin.rpc("read_vault_secret",{p_secret_id:cred.vault_secret_id});if(readErr||typeof stored!=="string")return json({error:"Credential unavailable"},500);
  let token:any;try{token=JSON.parse(stored);}catch{return json({error:"Credential format invalid"},500);}
  if(token.expires_at&&new Date(token.expires_at).getTime()<Date.now()+60000){
   if(!token.refresh_token)return json({error:"Token expired; reconnect integration"},409);
   const cfg=await config(wid,integration.provider);if(!cfg)return json({error:"OAuth configuration missing"},409);
   const form=new URLSearchParams({client_id:cfg.client_id,client_secret:cfg.client_secret,refresh_token:token.refresh_token,grant_type:"refresh_token"});
   const rr=await fetch(providers[integration.provider].token,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"},body:form});const rd=await rr.json().catch(()=>({}));if(!rr.ok||!rd.access_token)return json({error:"Token refresh failed; reconnect integration"},502);
   token={...token,access_token:rd.access_token,refresh_token:rd.refresh_token??token.refresh_token,expires_at:new Date(Date.now()+Math.max(60,Number(rd.expires_in??3600))*1000).toISOString()};
   const saved=await admin.rpc("store_oauth_access_credential",{p_integration_id:id,p_access_token:token.access_token,p_refresh_token:token.refresh_token,p_token_type:token.token_type??"Bearer",p_expires_at:token.expires_at,p_scopes:cred.scopes,p_actor:user.id});if(saved.error)return json({error:"Could not persist refreshed token"},500);
  }
  const payload=body.payload??{};let endpoint="",method="POST",requestBody:any=payload;
  if(tool==="gmail.send"){if(!payload.raw)return json({error:"Gmail action requires RFC822 base64url raw content"},400);endpoint="https://gmail.googleapis.com/gmail/v1/users/me/messages/send";}
  if(tool==="chat.postMessage"){if(!payload.channel||!payload.text)return json({error:"Slack action requires channel and text"},400);endpoint="https://slack.com/api/chat.postMessage";}
  if(tool==="issues.create"){if(!payload.owner||!payload.repo||!payload.title)return json({error:"GitHub issue requires owner, repo and title"},400);if(!/^[A-Za-z0-9_.-]+$/.test(payload.owner)||!/^[A-Za-z0-9_.-]+$/.test(payload.repo))return json({error:"Invalid repository path"},400);endpoint="https://api.github.com/repos/"+encodeURIComponent(payload.owner)+"/"+encodeURIComponent(payload.repo)+"/issues";}
  if(tool==="mail.send"){if(!payload.message)return json({error:"Microsoft mail action requires message payload"},400);endpoint="https://graph.microsoft.com/v1.0/me/sendMail";}
  const started=new Date().toISOString();let result:any={},status="success",errorCode=null;
  try{const response=await fetch(endpoint,{method,headers:{Authorization:"Bearer "+token.access_token,"Content-Type":"application/json","Accept":"application/json","User-Agent":"AUTONOMIQ"},body:JSON.stringify(requestBody),signal:AbortSignal.timeout(20000)});result=await response.json().catch(()=>({}));if(!response.ok||(integration.provider==="slack"&&result.ok===false)){status="failed";errorCode="PROVIDER_ACTION_FAILED";}}
  catch{status="failed";errorCode="PROVIDER_NETWORK_ERROR";}
  await admin.from("integration_execution_logs").insert({workspace_id:wid,integration_id:id,tool_key:tool,status,request_metadata:{payload:redact(body.payload??{})},response_metadata:redact(result),error_code:errorCode,started_at:started,finished_at:new Date().toISOString()});
  await admin.from("audit_events").insert({workspace_id:wid,actor_id:user.id,action:"integration.action."+tool,resource_type:"integration",resource_id:id,outcome:status,metadata:{tool}});
  if(status==="failed")return json({error:"Third-party action failed",code:errorCode},502);
  return json({ok:true,result:redact(result)});
 }

 if(action==="readiness"&&req.method==="GET"){
  const [{data:configs,error:configError},{data:credentials,error:credentialError}] = await Promise.all([
   admin.from("integration_provider_configs").select("provider,enabled").eq("workspace_id",wid),
   admin.from("integration_credentials").select("integration_id,scopes,revoked_at,owner_user_id,sharing_scope").eq("workspace_id",wid).is("revoked_at",null).or(`owner_user_id.eq.${user.id},sharing_scope.eq.workspace`)
  ]);
  if(configError||credentialError)return json({error:"Integration readiness could not be loaded"},500);
  const activeIds=(credentials??[]).map((x:any)=>x.integration_id);
  const {data:integrations,error:integrationError}=activeIds.length
   ? await admin.from("integrations").select("id,provider,status,scopes,connected_at").eq("workspace_id",wid).in("id",activeIds).order("created_at",{ascending:false})
   : {data:[],error:null};
  if(integrationError)return json({error:"Integration readiness could not be loaded"},500);
  if(credentialError)return json({error:"Integration credentials could not be checked"},500);
  const required:any={
   google:["https://www.googleapis.com/auth/gmail.send","https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/gmail.modify","https://www.googleapis.com/auth/spreadsheets","https://www.googleapis.com/auth/drive.file","https://www.googleapis.com/auth/drive.metadata.readonly","https://www.googleapis.com/auth/calendar.events"],
   slack:["chat:write"],github:["repo"],microsoft:["Mail.Send","Mail.Read","Mail.ReadWrite","Calendars.ReadWrite","Files.ReadWrite"],
   whatsapp:["whatsapp_business_messaging"],telegram:["telegram_bot_api"],discord:["discord_webhook"],twilio:["sms_send"]
  };
  const methods:any={google:"oauth",slack:"oauth",github:"oauth",microsoft:"oauth",whatsapp:"api_credentials",telegram:"bot_token",discord:"webhook",twilio:"api_credentials"};
  const providersList=["google","microsoft","slack","github","whatsapp","telegram","discord","twilio"];
  const providersState=providersList.map(provider=>{
   const cfg=(configs??[]).find((x:any)=>x.provider===provider);
   const integration=(integrations??[]).find((x:any)=>x.provider===provider);
   const credential=integration?(credentials??[]).find((x:any)=>x.integration_id===integration.id):null;
   const granted=Array.isArray(credential?.scopes)?credential.scopes.map(String):Array.isArray(integration?.scopes)?integration.scopes.map(String):[];
   const missingScopes=(required[provider]??[]).filter((scope:string)=>!granted.includes(scope));
   const connected=!!integration&&integration.status==="connected"&&!!credential;
   const configured=methods[provider]==="oauth"?!!cfg?.enabled:!!credential;
   return {provider,method:methods[provider],configured,connected,ready:connected&&missingScopes.length===0,missingScopes,reauthorizationRequired:connected&&missingScopes.length>0,userActionRequired:!connected||missingScopes.length>0,credentialLinked:!!credential};
  });
  return json({providers:providersState,summary:{total:providersState.length,configured:providersState.filter(x=>x.configured).length,connected:providersState.filter(x=>x.connected).length,ready:providersState.filter(x=>x.ready).length}});
 }
 if(action==="list"&&req.method==="GET"){const {data:visibleCreds,error:visibleError}=await session.client.from("integration_credentials").select("integration_id").eq("workspace_id",wid).is("revoked_at",null);if(visibleError)return json({error:"Unable to list integrations"},500);const visibleIds=[...new Set((visibleCreds??[]).map((x:any)=>x.integration_id))];const {data,error}=visibleIds.length?await session.client.from("integrations").select("id,provider,display_name,status,external_account_id,scopes,connected_at,last_error,created_at").eq("workspace_id",wid).in("id",visibleIds).order("created_at",{ascending:false}):{data:[],error:null};if(error)return json({error:"Unable to list integrations"},500);return json({integrations:data});}
 return json({error:"Unsupported action"},404);
});