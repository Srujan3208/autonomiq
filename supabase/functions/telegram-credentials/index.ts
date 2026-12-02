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
 const bearer=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");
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
  const {data:integration}=await admin.from("integrations").select("id").eq("workspace_id",workspaceId).eq("provider","telegram").maybeSingle();
  if(!integration)return json({ok:true,disconnected:true});
  const {data:credentials}=await admin.from("integration_credentials").select("id").eq("integration_id",integration.id).is("revoked_at",null);
  for(const credential of credentials??[])await admin.rpc("revoke_integration_credential",{p_credential_id:credential.id});
  await admin.from("integrations").update({status:"disconnected",updated_at:new Date().toISOString()}).eq("id",integration.id);
  await admin.from("audit_events").insert({workspace_id:workspaceId,actor_id:user.id,action:"integration.disconnect",resource_type:"integration",resource_id:integration.id,outcome:"success",metadata:{provider:"telegram"}});
  return json({ok:true,disconnected:true});
 }
 if(action!=="connect")return json({error:{code:"UNSUPPORTED_ACTION"}},400);
 const botToken=String(b.botToken??"").trim();
 if(botToken.length<30||botToken.length>128||!/^\d{5,15}:[A-Za-z0-9_-]{20,}$/.test(botToken))return json({error:{code:"INVALID_BOT_TOKEN",message:"Provide a Telegram BotFather bot token."}},400);
 let bot:any;
 try{
  const response=await fetch("https://api.telegram.org/bot"+botToken+"/getMe",{signal:AbortSignal.timeout(12000)});
  bot=await response.json().catch(()=>({}));
  if(!response.ok||bot?.ok!==true||!bot?.result?.id)return json({error:{code:"TELEGRAM_VERIFICATION_FAILED",message:"Telegram could not verify this bot token."}},400);
 }catch{return json({error:{code:"TELEGRAM_UNAVAILABLE",message:"Telegram verification could not be reached."}},502);}
 const secretPayload=JSON.stringify({bot_token:botToken,bot_id:String(bot.result.id),username:String(bot.result.username??"").slice(0,64)});
 const secretName="autonomiq_telegram_"+workspaceId+"_"+crypto.randomUUID().slice(0,8);
 const {data:secretId,error:secretError}=await admin.rpc("store_provider_secret",{p_secret:secretPayload,p_name:secretName,p_description:"AUTONOMIQ Telegram Bot API credential for workspace "+workspaceId});
 if(secretError||!secretId)return json({error:{code:"VAULT_WRITE_FAILED",message:"Bot token could not be stored securely."}},500);
 const externalAccountId=String(bot.result.id);
 const {data:integration,error:integrationError}=await admin.from("integrations").upsert({
  workspace_id:workspaceId,provider:"telegram",display_name:"Telegram Bot"+(bot.result.username?" @"+String(bot.result.username).slice(0,64):""),
  status:"connected",external_account_id:externalAccountId,scopes:["telegram_bot_api"],connected_by:user.id,connected_at:new Date().toISOString(),last_error:null
 },{onConflict:"workspace_id,provider,external_account_id,connected_by"}).select("id,provider,display_name,status,external_account_id").single();
 if(integrationError||!integration)return json({error:{code:"INTEGRATION_SAVE_FAILED",message:"Verified Telegram bot could not be linked to the workspace."}},500);
 const {error:credentialError}=await admin.from("integration_credentials").upsert({
  integration_id:integration.id,workspace_id:workspaceId,vault_secret_id:secretId,credential_type:"api_key",scopes:["telegram_bot_api"],created_by:user.id,owner_user_id:user.id,sharing_scope:"private",revoked_at:null,updated_at:new Date().toISOString()
 },{onConflict:"integration_id"});
 if(credentialError)return json({error:{code:"CREDENTIAL_LINK_FAILED",message:"Vault secret was stored but could not be linked. Reconnect to repair the integration."}},500);
 await admin.from("audit_events").insert({workspace_id:workspaceId,actor_id:user.id,action:"integration.connect",resource_type:"integration",resource_id:integration.id,outcome:"success",metadata:{provider:"telegram",botId:externalAccountId,verified:true}});
 return json({ok:true,verified:true,integration,bot:{id:externalAccountId,username:bot.result.username??null},credentialStoredInVault:true});
});