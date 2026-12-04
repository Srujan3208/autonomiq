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
 const authorization=req.headers.get("Authorization")??"";
 const bearer=authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim()??"";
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
  const {data:integration}=await admin.from("integrations").select("id").eq("workspace_id",workspaceId).eq("provider","tavily").maybeSingle();
  if(!integration)return json({ok:true,disconnected:true});
  const {data:credentials}=await admin.from("integration_credentials").select("id").eq("integration_id",integration.id).is("revoked_at",null);
  for(const credential of credentials??[])await admin.rpc("revoke_integration_credential",{p_credential_id:credential.id});
  await admin.from("integrations").update({status:"disconnected",updated_at:new Date().toISOString()}).eq("id",integration.id);
  await admin.from("audit_events").insert({workspace_id:workspaceId,actor_id:user.id,action:"integration.disconnect",resource_type:"integration",resource_id:integration.id,outcome:"success",metadata:{provider:"tavily"}});
  return json({ok:true,disconnected:true});
 }
 if(action!=="connect")return json({error:{code:"UNSUPPORTED_ACTION"}},400);
 const apiKey=String(b.apiKey??"").trim();
 if(apiKey.length<20||apiKey.length>256||!/^[A-Za-z0-9_-]+$/.test(apiKey))return json({error:{code:"INVALID_API_KEY",message:"Provide a valid Tavily API key."}},400);
 let verified:any;
 try{
  const response=await fetch("https://api.tavily.com/search",{method:"POST",headers:{"Authorization":"Bearer "+apiKey,"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({query:"AUTONOMIQ Tavily connection verification",max_results:1,search_depth:"basic",include_answer:false}),signal:AbortSignal.timeout(15000)});
  verified=await response.json().catch(()=>({}));
  if(!response.ok||!Array.isArray(verified?.results))return json({error:{code:"TAVILY_VERIFICATION_FAILED",message:response.status===401?"Tavily rejected this API key. Check it in your Tavily account.":"Tavily could not verify this key. Check its status and available credits."}},400);
 }catch{return json({error:{code:"TAVILY_UNAVAILABLE",message:"Tavily verification could not be reached. Retry shortly."}},502);}
 const secretPayload=JSON.stringify({api_key:apiKey});
 const secretName="autonomiq_tavily_"+workspaceId+"_"+crypto.randomUUID().slice(0,8);
 const {data:secretId,error:secretError}=await admin.rpc("store_provider_secret",{p_secret:secretPayload,p_name:secretName,p_description:"AUTONOMIQ Tavily web-search API key for workspace "+workspaceId});
 if(secretError||!secretId)return json({error:{code:"VAULT_WRITE_FAILED",message:"Tavily key could not be stored securely."}},500);
 const {data:integration,error:integrationError}=await admin.from("integrations").upsert({
  workspace_id:workspaceId,provider:"tavily",display_name:"Tavily Web Research",status:"connected",external_account_id:"tavily-search",scopes:["web_search"],connected_by:user.id,connected_at:new Date().toISOString(),last_error:null
 },{onConflict:"workspace_id,provider,external_account_id,connected_by"}).select("id,provider,display_name,status,external_account_id").single();
 if(integrationError||!integration)return json({error:{code:"INTEGRATION_SAVE_FAILED",message:"Verified Tavily account could not be linked to the workspace."}},500);
 const {error:credentialError}=await admin.from("integration_credentials").upsert({
  integration_id:integration.id,workspace_id:workspaceId,vault_secret_id:secretId,credential_type:"api_key",scopes:["web_search"],created_by:user.id,owner_user_id:user.id,sharing_scope:"private",revoked_at:null,updated_at:new Date().toISOString()
 },{onConflict:"integration_id"});
 if(credentialError)return json({error:{code:"CREDENTIAL_LINK_FAILED",message:"Vault secret was stored but could not be linked. Reconnect to repair the integration."}},500);
 await admin.from("audit_events").insert({workspace_id:workspaceId,actor_id:user.id,action:"integration.connect",resource_type:"integration",resource_id:integration.id,outcome:"success",metadata:{provider:"tavily",verified:true}});
 return json({ok:true,verified:true,integration,credentialStoredInVault:true});
});