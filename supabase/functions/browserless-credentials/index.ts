import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const origin=Deno.env.get("APP_ORIGIN")??"https://autonomiq-nu.vercel.app";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:{code:"METHOD_NOT_ALLOWED"}},405);
 const bearer=(req.headers.get("Authorization")??"").replace(/^Bearer\\s+/i,"");
 if(!bearer)return json({error:{code:"UNAUTHORIZED"}},401);
 const client=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authError}=await client.auth.getUser(bearer);
 if(authError||!user)return json({error:{code:"UNAUTHORIZED"}},401);
 const b=await req.json().catch(()=>({})),action=String(b.action??"connect"),workspaceId=String(b.workspaceId??"");
 if(!workspaceId)return json({error:{code:"WORKSPACE_REQUIRED"}},400);
 const {data:ws,error:we}=await admin.from("workspaces").select("id,owner_id").eq("id",workspaceId).maybeSingle();
 const {data:member,error:me}=await admin.from("workspace_members").select("role").eq("workspace_id",workspaceId).eq("user_id",user.id).not("accepted_at","is",null).maybeSingle();
 if(we||me)return json({error:{code:"WORKSPACE_LOOKUP_FAILED"}},500);
 if(!ws||(ws.owner_id!==user.id&&!["owner","admin"].includes(String(member?.role))))return json({error:{code:"ADMIN_ACCESS_REQUIRED"}},403);
 if(action==="disconnect"){
  const {data:integration}=await admin.from("integrations").select("id").eq("workspace_id",workspaceId).eq("provider","browserless").maybeSingle();
  if(!integration)return json({ok:true,disconnected:true});
  const {data:credentials}=await admin.from("integration_credentials").select("id").eq("integration_id",integration.id).is("revoked_at",null);
  for(const credential of credentials??[])await admin.rpc("revoke_integration_credential",{p_credential_id:credential.id});
  await admin.from("integrations").update({status:"disconnected",updated_at:new Date().toISOString()}).eq("id",integration.id);
  await admin.from("audit_events").insert({workspace_id:workspaceId,actor_id:user.id,action:"integration.disconnect",resource_type:"integration",resource_id:integration.id,outcome:"success",metadata:{provider:"browserless"}});
  return json({ok:true,disconnected:true});
 }
 if(action!=="connect")return json({error:{code:"UNSUPPORTED_ACTION"}},400);
 const apiKey=String(b.apiKey??"").trim();
 if(apiKey.length<20||apiKey.length>256||!/^[A-Za-z0-9._-]+$/.test(apiKey))return json({error:{code:"INVALID_API_KEY",message:"Provide a valid Browserless API token."}},400);
 const testCode="export default async ({page}) => { await page.goto('https://example.com',{waitUntil:'domcontentloaded',timeout:12000}); return {ok:true,title:await page.title()}; };";
 try{
  const response=await fetch("https://production-sfo.browserless.io/function?token="+encodeURIComponent(apiKey),{method:"POST",headers:{"Content-Type":"application/javascript","Accept":"application/json"},body:testCode,signal:AbortSignal.timeout(20000)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result?.ok!==true||typeof result?.title!=="string")return json({error:{code:"BROWSERLESS_VERIFICATION_FAILED",message:response.status===401||response.status===403?"Browserless rejected this API token. Check it in your Browserless dashboard.":"Browserless could not complete the Chromium verification test."}},400);
 }catch{return json({error:{code:"BROWSERLESS_UNAVAILABLE",message:"Browserless could not be reached. Retry shortly."}},502);}
 const secretName="autonomiq_browserless_"+workspaceId+"_"+crypto.randomUUID().slice(0,8);
 const {data:secretId,error:secretError}=await admin.rpc("store_provider_secret",{p_secret:JSON.stringify({api_key:apiKey}),p_name:secretName,p_description:"AUTONOMIQ Browserless browser API token for workspace "+workspaceId});
 if(secretError||!secretId)return json({error:{code:"VAULT_WRITE_FAILED",message:"Browserless token could not be stored securely."}},500);
 const {data:integration,error:integrationError}=await admin.from("integrations").upsert({
  workspace_id:workspaceId,provider:"browserless",display_name:"Browserless Cloud Browser",status:"connected",external_account_id:"browserless-cloud",scopes:["browser_automation","website_audit"],connected_by:user.id,connected_at:new Date().toISOString(),last_error:null
 },{onConflict:"workspace_id,provider,external_account_id,connected_by"}).select("id,provider,display_name,status,external_account_id").single();
 if(integrationError||!integration)return json({error:{code:"INTEGRATION_SAVE_FAILED",message:"Verified Browserless account could not be linked to the workspace."}},500);
 const {error:credentialError}=await admin.from("integration_credentials").upsert({
  integration_id:integration.id,workspace_id:workspaceId,vault_secret_id:secretId,credential_type:"api_key",scopes:["browser_automation","website_audit"],created_by:user.id,owner_user_id:user.id,sharing_scope:"workspace",revoked_at:null,updated_at:new Date().toISOString()
 },{onConflict:"integration_id"});
 if(credentialError)return json({error:{code:"CREDENTIAL_LINK_FAILED",message:"Token was stored but could not be linked. Reconnect to repair the integration."}},500);
 await admin.from("audit_events").insert({workspace_id:workspaceId,actor_id:user.id,action:"integration.connect",resource_type:"integration",resource_id:integration.id,outcome:"success",metadata:{provider:"browserless",verified:true}});
 return json({ok:true,verified:true,integration,credentialStoredInVault:true});
});