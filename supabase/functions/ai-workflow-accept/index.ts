import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Unauthorized"},401);
 const client=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:ue}=await client.auth.getUser(token);if(ue||!user)return json({error:"Unauthorized"},401);
 const b=await req.json().catch(()=>({})),workspaceId=String(b.workspaceId??""),draftId=String(b.draftId??""),planId=String(b.planId??"");
 if(!workspaceId||!draftId)return json({error:"workspaceId and draftId required"},400);
 const {data:ws}=await admin.from("workspaces").select("id,owner_id").eq("id",workspaceId).maybeSingle();if(!ws)return json({error:"Workspace not found"},404);
 const {data:membership}=await admin.from("workspace_members").select("role").eq("workspace_id",workspaceId).eq("user_id",user.id).not("accepted_at","is",null).maybeSingle();
 if(ws.owner_id!==user.id&&!["owner","admin","editor"].includes(String(membership?.role)))return json({error:"Editor access required"},403);
 const {data:draft,error:de}=await admin.from("ai_builder_drafts").select("id,proposed_definition,validation,prompt,status").eq("id",draftId).eq("workspace_id",workspaceId).maybeSingle();
 if(de||!draft)return json({error:"Draft not found"},404);
 if(!draft.validation?.valid)return json({error:"Draft has not passed validation"},422);
 const {data:validation,error:ve}=await client.rpc("validate_workflow_definition",{p_definition:draft.proposed_definition});
 if(ve||!validation?.valid)return json({error:"Server validation no longer accepts this draft",validation},422);
 let requestPlan:any=null;
 if(planId){
  const {data:plan,error:planError}=await admin.from("ai_request_plans").select("id,risk_level,approval_state,state,request_plan").eq("id",planId).eq("workspace_id",workspaceId).eq("user_id",user.id).maybeSingle();
  if(planError||!plan)return json({error:"Shared request plan not found",code:"REQUEST_PLAN_NOT_FOUND"},404);
  requestPlan=plan;
  const existingWorkflowId=String(plan.request_plan?.workflowId??"");
  if(existingWorkflowId){
   const {data:existingWorkflow,error:existingWorkflowError}=await admin.from("workflows").select("*").eq("id",existingWorkflowId).eq("workspace_id",workspaceId).maybeSingle();
   if(existingWorkflowError||!existingWorkflow)return json({error:"Previously accepted workflow could not be loaded",code:"WORKFLOW_RELOAD_FAILED"},409);
   const approval=b.activate===true?"approved":plan.approval_state;
   const state=b.activate===true?"queued":plan.state;
   if(b.activate===true){
    const {error:linkError}=await admin.from("ai_request_plans").update({request_plan:{...(plan.request_plan??{}),workflowId:existingWorkflowId},updated_at:new Date().toISOString()}).eq("id",planId).eq("workspace_id",workspaceId).eq("user_id",user.id);
    if(linkError)return json({error:"Could not link approval to the existing workflow.",code:"REQUEST_PLAN_LINK_FAILED"},500);
    const {error:approvalError}=await admin.rpc("set_ai_request_plan_state",{p_plan_id:planId,p_state:"queued",p_approval_state:approval});
    if(approvalError)return json({error:"Could not record workflow approval. No run was started.",code:"REQUEST_PLAN_STATE_UPDATE_FAILED"},500);
   }
   let existingActivation:any=null;
   if(b.activate===true&&existingWorkflow.status!=="active"){
    const {data:published,error:publishError}=await client.rpc("activate_workflow_with_triggers",{p_workflow_id:existingWorkflowId,p_change_note:"AI Builder user-approved activation"});
    if(publishError||!published){
     await admin.rpc("set_ai_request_plan_state",{p_plan_id:planId,p_state:"ready",p_approval_state:plan.risk_level==="external_write"?"pending":"not_required"});
     return json({error:"Workflow exists, but activation failed. No execution was queued.",code:"WORKFLOW_ACTIVATION_FAILED",workflowId:existingWorkflowId},422);
    }
    existingActivation=published;
   }
   const {data:currentWorkflow}=await admin.from("workflows").select("*").eq("id",existingWorkflowId).eq("workspace_id",workspaceId).maybeSingle();
   return json({ok:true,workflow:currentWorkflow??existingWorkflow,activation:existingActivation,alreadyAccepted:true});
  }
 }
 const {data:workflow,error}=await client.rpc("save_workflow",{p_workflow_id:null,p_workspace_id:workspaceId,p_name:String(b.name??"").trim()||"AI generated workflow",p_description:"Generated from AI Builder draft",p_status:"draft",p_definition:draft.proposed_definition,p_change_note:"Accepted AI Builder draft"});
 if(error||!workflow)return json({error:"Workflow creation failed",code:"WORKFLOW_CREATE_FAILED"},400);
 // Attach the exact request plan before activation enqueues any worker job. The
 // worker uses workflowId to recover the approval context and blocks external
 // writes unless that exact plan is approved.
 if(planId&&requestPlan){
  const requestPlanData={...(requestPlan.request_plan??{}),workflowId:workflow.id};
  const {error:planUpdateError}=await admin.from("ai_request_plans").update({request_plan:requestPlanData,updated_at:new Date().toISOString()}).eq("id",planId).eq("workspace_id",workspaceId).eq("user_id",user.id);
  if(planUpdateError)return json({error:"Workflow was saved, but its request plan could not be linked.",code:"REQUEST_PLAN_LINK_FAILED",workflowId:workflow.id},500);
  const approval=b.activate===true?"approved":requestPlan.risk_level==="external_write"?"pending":"not_required";
  const state=b.activate===true?"queued":"ready";
  const {error:planStateError}=await admin.rpc("set_ai_request_plan_state",{p_plan_id:planId,p_state:state,p_approval_state:approval});
  if(planStateError)return json({error:"Workflow was saved, but its request-plan state could not be updated.",code:"REQUEST_PLAN_STATE_UPDATE_FAILED",workflowId:workflow.id},500);
 }
 let activation:any=null;
 if(planId&&requestPlan){
  const requestPlanData={...(requestPlan.request_plan??{}),workflowId:workflow.id};
  const {error:planUpdateError}=await admin.from("ai_request_plans").update({request_plan:requestPlanData,updated_at:new Date().toISOString()}).eq("id",planId).eq("workspace_id",workspaceId).eq("user_id",user.id);
  if(planUpdateError)return json({error:"Workflow was saved, but its request plan could not be linked.",code:"REQUEST_PLAN_LINK_FAILED",workflowId:workflow.id},500);
  const approval=b.activate===true?"approved":requestPlan.risk_level==="external_write"?"pending":"not_required";
  const state=b.activate===true?"queued":"ready";
  const {error:planStateError}=await admin.rpc("set_ai_request_plan_state",{p_plan_id:planId,p_state:state,p_approval_state:approval});
  if(planStateError)return json({error:"Workflow was saved, but its request-plan state could not be updated.",code:"REQUEST_PLAN_STATE_UPDATE_FAILED",workflowId:workflow.id},500);
 }
 await admin.from("ai_builder_drafts").update({status:"accepted",updated_at:new Date().toISOString()}).eq("id",draftId).eq("workspace_id",workspaceId);
 if(b.activate===true){
  const {data:published,error:publishError}=await client.rpc("activate_workflow_with_triggers",{p_workflow_id:workflow.id,p_change_note:"AI Builder user-approved activation"});
  if(publishError||!published){
   if(planId&&requestPlan)await admin.rpc("set_ai_request_plan_state",{p_plan_id:planId,p_state:"ready",p_approval_state:requestPlan.risk_level==="external_write"?"pending":"not_required"});
   return json({error:"Workflow was saved as a draft, but activation failed. No execution was queued.",code:"WORKFLOW_ACTIVATION_FAILED",workflowId:workflow.id,details:publishError?.message??null},422);
  }
  activation=published;
 }
 await admin.from("audit_events").insert({workspace_id:workspaceId,actor_id:user.id,action:b.activate===true?"ai_builder.workflow.activate":"ai_builder.draft.accept",resource_type:"workflow",resource_id:workflow.id,outcome:"success",metadata:{draftId,planId:planId||null,activated:b.activate===true}});
 return json({ok:true,workflow,activation});
});