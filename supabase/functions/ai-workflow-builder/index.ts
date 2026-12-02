import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const origin=Deno.env.get("APP_ORIGIN")??"https://autonomiq-nu.vercel.app";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const containsCredential=(value:string)=>/(?:bearer\s+[A-Za-z0-9._~+\/-]{20,}|(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[:=]\s*\S+|\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AIza[0-9A-Za-z_-]{20,}|EAAG[A-Za-z0-9]{20,})\b|\b[A-Za-z0-9_-]{48,}\b)/i.test(value);
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:{code:"METHOD_NOT_ALLOWED",message:"Use POST"}},405);
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");if(!token)return json({error:{code:"UNAUTHORIZED",message:"Sign in required"}},401);
 const client=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:ue}=await client.auth.getUser(token);if(ue||!user)return json({error:{code:"UNAUTHORIZED",message:"Session expired. Sign in again."}},401);
 const body=await req.json().catch(()=>({})),workspaceId=String(body.workspaceId??""),resumeJobId=String(body.resumeJobId??"").trim(),answer=String(body.answer??"").trim(),requestedConversationId=String(body.conversationId??"").trim();
 let prompt=String(body.prompt??"").trim(),parentJobId:string|null=null,resumeCount=0;
 if(resumeJobId){
  if(!answer||answer.length>8000)return json({error:{code:"INVALID_CLARIFICATION",message:"A clarification answer of 1–8000 characters is required"}},400); if(containsCredential(answer))return json({error:{code:"USE_SECURE_CREDENTIAL_FLOW",message:"Do not paste API keys, access tokens or passwords into chat. Connect credentials through the secure Integrations or Provider Settings flow, then resume with a non-secret confirmation."}},400);
  parentJobId=resumeJobId;
 }else if(!prompt||prompt.length>12000)return json({error:{code:"INVALID_REQUEST",message:"workspaceId and a prompt of 1–12000 characters are required"}},400); else if(containsCredential(prompt))return json({error:{code:"USE_SECURE_CREDENTIAL_FLOW",message:"Your prompt appears to contain a secret. Remove it from chat and add it only through the secure Integrations or Provider Settings flow."}},400);
 if(!workspaceId)return json({error:{code:"INVALID_REQUEST",message:"workspaceId is required"}},400);
 const {data:ws,error:we}=await admin.from("workspaces").select("id,owner_id").eq("id",workspaceId).maybeSingle();
 if(we||!ws)return json({error:{code:"WORKSPACE_NOT_FOUND",message:"Workspace not found"}},404);
 const {data:mem,error:me}=await admin.from("workspace_members").select("role").eq("workspace_id",workspaceId).eq("user_id",user.id).not("accepted_at","is",null).maybeSingle();
 if(me)return json({error:{code:"MEMBERSHIP_LOOKUP_FAILED",message:"Could not verify workspace access"}},500);
 if(ws.owner_id!==user.id&&!["owner","admin","editor"].includes(String(mem?.role)))return json({error:{code:"EDITOR_ACCESS_REQUIRED",message:"Editor access required"}},403);
 const rate=await admin.rpc("consume_api_rate_limit",{p_workspace_id:workspaceId,p_user_id:user.id,p_route_key:"ai-workflow-builder",p_limit:12,p_window_seconds:60});
 if(rate.error||!rate.data?.allowed)return json({error:{code:"RATE_LIMITED",message:"AI Builder limit reached. Try again shortly.",retryAt:rate.data?.reset_at??null}},429);
 let job:any=null,je:any=null,conversationId:string|null=null;
 if(resumeJobId){
  const {data:parent}=await admin.from("ai_builder_jobs").select("conversation_id,result").eq("id",resumeJobId).eq("workspace_id",workspaceId).eq("created_by",user.id).maybeSingle();
  conversationId=parent?.conversation_id??null;
  const parentPlanId=String(parent?.result?.planId??"");
  const {data,error}=await admin.rpc("resume_ai_builder_job",{p_job_id:resumeJobId,p_user_id:user.id,p_workspace_id:workspaceId,p_answer:answer});
  job=data;je=error;
  if(job?.id){const childResult={...((job.result&&typeof job.result==="object")?job.result:{}),parentJobId:resumeJobId,...(parentPlanId?{parentPlanId}:{})};await admin.from("ai_builder_jobs").update({...(conversationId?{conversation_id:conversationId}:{}),result:childResult}).eq("id",job.id).eq("workspace_id",workspaceId).eq("created_by",user.id);}
 }else{
  if(requestedConversationId){
   const {data:conversation,error:conversationError}=await admin.from("ai_conversations").select("id").eq("id",requestedConversationId).eq("workspace_id",workspaceId).eq("user_id",user.id).maybeSingle();
   if(conversationError||!conversation)return json({error:{code:"CONVERSATION_NOT_FOUND",message:"The selected chat is not available in this workspace."}},404);
   conversationId=conversation.id;
  }
  const {data,error}=await admin.from("ai_builder_jobs").insert({workspace_id:workspaceId,created_by:user.id,conversation_id:conversationId,prompt,status:"queued",stage:"queued",progress:0}).select("id,status,stage,progress,created_at,parent_job_id,conversation_id").single();
  job=data;je=error;
 }
 if(je||!job)return json({error:{code:resumeJobId?"JOB_RESUME_FAILED":"JOB_CREATE_FAILED",message:resumeJobId?"This request could not be resumed. It may no longer be waiting for input.":"Could not queue this AI Builder request"}},resumeJobId?409:500);
 const dispatch=fetch(url+"/functions/v1/ai-workflow-builder-worker",{method:"POST",headers:{Authorization:"Bearer "+service,"Content-Type":"application/json"},body:JSON.stringify({limit:1,workspaceIds:[workspaceId]}),signal:AbortSignal.timeout(65000)}).then(async r=>{if(!r.ok)console.error("AI_BUILDER_IMMEDIATE_DISPATCH_FAILED",{status:r.status});}).catch(error=>console.error("AI_BUILDER_IMMEDIATE_DISPATCH_FAILED",{message:String(error).slice(0,160)}));
 const runtime=(globalThis as any).EdgeRuntime;if(runtime?.waitUntil)runtime.waitUntil(dispatch);else void dispatch;
 return json({ok:true,job:{id:job.id,status:job.status,stage:job.stage,progress:job.progress,created_at:job.created_at,parent_job_id:job.parent_job_id??null,conversation_id:conversationId},accepted:true,resumed:Boolean(resumeJobId)},202);
});