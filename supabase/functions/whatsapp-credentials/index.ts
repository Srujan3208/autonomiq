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
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");
 if(!token)return json({error:{code:"UNAUTHORIZED"}},401);
 const client=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authError}=await client.auth.getUser(token);
 if(authError||!user)return json({error:{code:"UNAUTHORIZED"}},401);
 const b=await req.json().catch(()=>({}));
 const workspaceId=String(b.workspaceId??""),accessToken=String(b.accessToken??"").trim(),phoneNumberId=String(b.phoneNumberId??"").trim();
 if(!workspaceId||accessToken.length<30||accessToken.length>4096||!/^\d{5,20}$/.test(phoneNumberId))return json({error:{code:"INVALID_CREDENTIALS",message:"Workspace, valid Meta access token and WhatsApp Phone Number ID are required."}},400);
 const {data:ws,error:wsError}=await admin.from("workspaces").select("id,owner_id").eq("id",workspaceId).maybeSingle();
 const {data:member,error:memberError}=await admin.from("workspace_members").select("role").eq("workspace_id",workspaceId).eq("user_id",user.id).not("accepted_at","is",null).maybeSingle();
 if(wsError||memberError)return json({error:{code:"WORKSPACE_LOOKUP_FAILED"}},500);
 if(!ws||(ws.owner_id!==user.id&&!["owner","admin"].includes(String(member?.role))))return json({error:{code:"ADMIN_ACCESS_REQUIRED"}},403);
 // Verify token and Phone Number ID directly with Meta before persisting.
 let verified:any;
 try{
  const response=await fetch("https://graph.facebook.com/v23.0/"+encodeURIComponent(phoneNumberId)+"?fields=id,display_phone_number,verified_name",{headers:{Authorization:"Bearer "+accessToken,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
  verified=await response.json().catch(()=>({}));
  if(!response.ok||String(verified?.id??"")!==phoneNumberId)return json({error:{code:"WHATSAPP_VERIFICATION_FAILED",message:"Meta did not verify this token and Phone Number ID. Check the permissions and ID."}},400);
 }catch{return json({error:{code:"WHATSAPP_VERIFICATION_UNAVAILABLE",message:"Meta verification could not be reached. Try again."}},502);}
 const secretPayload=JSON.stringify({access_token:accessToken,phone_number_id:phoneNumberId,display_phone_number:verified.display_phone_number??null,verified_name:verified.verified_name??null});
 const secretName="autonomiq_whatsapp_"+workspaceId+"_"+crypto.randomUUID().slice(0,8);
 const {data:secretId,error:secretError}=await admin.rpc("store_provider_secret",{p_secret:secretPayload,p_name:secretName,p_description:"AUTONOMIQ WhatsApp Cloud API credential for workspace "+workspaceId});
 if(secretError||!secretId)return json({error:{code:"VAULT_WRITE_FAILED",message:"Credential could not be stored securely."}},500);
 const {data:integration,error:integrationError}=await admin.from("integrations").upsert({workspace_id:workspaceId,provider:"whatsapp",display_name:"WhatsApp Cloud API"+(verified.display_phone_number?" ("+String(verified.display_phone_number).slice(0,40)+")":""),status:"connected",external_account_id:phoneNumberId,scopes:["whatsapp_business_messaging"],connected_by:user.id,connected_at:new Date().toISOString(),last_error:null},{onConflict:"workspace_id,provider,external_account_id,connected_by"}).select("id,provider,display_name,status,external_account_id").single();
 if(integrationError||!integration)return json({error:{code:"INTEGRATION_SAVE_FAILED",message:"Verified credential could not be linked to the workspace."}},500);
 const {error:credentialError}=await admin.from("integration_credentials").upsert({integration_id:integration.id,workspace_id:workspaceId,vault_secret_id:secretId,credential_type:"api_key",scopes:["whatsapp_business_messaging"],created_by:user.id,owner_user_id:user.id,sharing_scope:"private",revoked_at:null,updated_at:new Date().toISOString()},{onConflict:"integration_id"});
 if(credentialError)return json({error:{code:"CREDENTIAL_LINK_FAILED",message:"Vault secret was stored but could not be linked. Reconnect to repair the integration."}},500);
 await admin.from("audit_events").insert({workspace_id:workspaceId,actor_id:user.id,action:"integration.connect",resource_type:"integration",resource_id:integration.id,outcome:"success",metadata:{provider:"whatsapp",phoneNumberId,verified:true}});
 return json({ok:true,verified:true,integration,credentialStoredInVault:true});
});