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
  const {data:integration}=await admin.from("integrations").select("id").eq("workspace_id",workspaceId).eq("provider","twilio").maybeSingle();
  if(!integration)return json({ok:true,disconnected:true});
  const {data:credentials}=await admin.from("integration_credentials").select("id").eq("integration_id",integration.id).is("revoked_at",null);
  for(const credential of credentials??[])await admin.rpc("revoke_integration_credential",{p_credential_id:credential.id});
  await admin.from("integrations").update({status:"disconnected",updated_at:new Date().toISOString()}).eq("id",integration.id);
  await admin.from("audit_events").insert({workspace_id:workspaceId,actor_id:user.id,action:"integration.disconnect",resource_type:"integration",resource_id:integration.id,outcome:"success",metadata:{provider:"twilio"}});
  return json({ok:true,disconnected:true});
 }
 if(action!=="connect")return json({error:{code:"UNSUPPORTED_ACTION"}},400);
 const accountSid=String(b.accountSid??"").trim(),authToken=String(b.authToken??"").trim(),fromNumber=String(b.fromNumber??"").trim();
 if(!/^AC[a-fA-F0-9]{32}$/.test(accountSid)||authToken.length<20||authToken.length>128||!/^\+[1-9]\d{7,14}$/.test(fromNumber))return json({error:{code:"INVALID_CREDENTIALS",message:"A valid Twilio Account SID, Auth Token and E.164 sender number are required."}},400);
 let account:any;
 try{
  const basic=btoa(accountSid+":"+authToken);
  const response=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+accountSid+".json",{headers:{Authorization:"Basic "+basic,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
  account=await response.json().catch(()=>({}));
  if(!response.ok||String(account?.sid??"")!==accountSid||account?.status!=="active")return json({error:{code:"TWILIO_VERIFICATION_FAILED",message:"Twilio did not verify an active account with these credentials."}},400);
  const numberResponse=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+accountSid+"/IncomingPhoneNumbers.json?PhoneNumber="+encodeURIComponent(fromNumber),{headers:{Authorization:"Basic "+basic,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
  const numberData=await numberResponse.json().catch(()=>({}));
  const verifiedNumber=Array.isArray(numberData?.incoming_phone_numbers)&&numberData.incoming_phone_numbers.some((entry:any)=>String(entry.phone_number)===fromNumber);
  if(!numberResponse.ok||!verifiedNumber)return json({error:{code:"TWILIO_SENDER_NOT_OWNED",message:"The sender number must be an active Twilio number on this account."}},400);
 }catch{return json({error:{code:"TWILIO_UNAVAILABLE",message:"Twilio verification could not be reached."}},502);}
 const secretPayload=JSON.stringify({account_sid:accountSid,auth_token:authToken,from_number:fromNumber});
 const secretName="autonomiq_twilio_"+workspaceId+"_"+crypto.randomUUID().slice(0,8);
 const {data:secretId,error:secretError}=await admin.rpc("store_provider_secret",{p_secret:secretPayload,p_name:secretName,p_description:"AUTONOMIQ Twilio SMS credential for workspace "+workspaceId});
 if(secretError||!secretId)return json({error:{code:"VAULT_WRITE_FAILED",message:"Twilio credentials could not be stored securely."}},500);
 const {data:integration,error:integrationError}=await admin.from("integrations").upsert({
  workspace_id:workspaceId,provider:"twilio",display_name:"Twilio SMS · "+fromNumber,
  status:"connected",external_account_id:accountSid,scopes:["sms_send"],connected_by:user.id,connected_at:new Date().toISOString(),last_error:null
 },{onConflict:"workspace_id,provider,external_account_id,connected_by"}).select("id,provider,display_name,status,external_account_id").single();
 if(integrationError||!integration)return json({error:{code:"INTEGRATION_SAVE_FAILED",message:"Verified Twilio account could not be linked to the workspace."}},500);
 const {error:credentialError}=await admin.from("integration_credentials").upsert({
  integration_id:integration.id,workspace_id:workspaceId,vault_secret_id:secretId,credential_type:"api_key",scopes:["sms_send"],created_by:user.id,owner_user_id:user.id,sharing_scope:"private",revoked_at:null,updated_at:new Date().toISOString()
 },{onConflict:"integration_id"});
 if(credentialError)return json({error:{code:"CREDENTIAL_LINK_FAILED",message:"Vault secret was stored but could not be linked. Reconnect to repair the integration."}},500);
 await admin.from("audit_events").insert({workspace_id:workspaceId,actor_id:user.id,action:"integration.connect",resource_type:"integration",resource_id:integration.id,outcome:"success",metadata:{provider:"twilio",accountSid,fromNumber,verified:true}});
 return json({ok:true,verified:true,integration,credentialStoredInVault:true});
});