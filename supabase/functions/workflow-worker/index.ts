import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL")!, anonKey=Deno.env.get("SUPABASE_ANON_KEY")!, serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
function orderNodes(nodes:any[],edges:any[]){
 const byId=new Map(nodes.map((node:any)=>[String(node.id),node]));
 const indegree=new Map(nodes.map((node:any)=>[String(node.id),0]));
 const outgoing=new Map(nodes.map((node:any)=>[String(node.id),[] as string[]]));
 for(const edge of edges){
  const source=String(edge.source??""),target=String(edge.target??"");
  if(!byId.has(source)||!byId.has(target)) throw new Error("Workflow contains an edge connected to a missing node");
  outgoing.get(source)!.push(target);
  indegree.set(target,(indegree.get(target)||0)+1);
 }
 const position=(node:any)=>({y:Number(node.position?.y??0),x:Number(node.position?.x??0)});
 const ready=nodes.filter((node:any)=>(indegree.get(String(node.id))||0)===0);
 const sortReady=()=>ready.sort((a:any,b:any)=>position(a).y-position(b).y||position(a).x-position(b).x||String(a.id).localeCompare(String(b.id)));
 const ordered:any[]=[];
 while(ready.length){
  sortReady();
  const node=ready.shift()!;
  ordered.push(node);
  for(const next of outgoing.get(String(node.id))||[]){
   const degree=(indegree.get(next)||0)-1;indegree.set(next,degree);
   if(degree===0) ready.push(byId.get(next));
  }
 }
 if(ordered.length!==nodes.length) throw new Error("Workflow graph contains a cycle; connect nodes in a directed acyclic graph");
 return ordered;
}
async function agentNode(node:any,input:any,workspaceId:string,runId:string){
 const agentId=node.data?.agentId||node.data?.config?.agentId;
 if(!agentId) throw new Error("AI Agent node requires a configured agent");
 const {data:agent}=await admin.from("agents").select("*").eq("id",agentId).eq("workspace_id",workspaceId).eq("is_active",true).single();
 if(!agent) throw new Error("Configured agent is unavailable");
 const {data:provider}=await admin.from("model_providers").select("*").eq("workspace_id",workspaceId).eq("provider",agent.model_provider).eq("enabled",true).single();
 if(!provider?.credential_secret_id) throw new Error("Configure an API key for this model provider first");
 const {data:key,error:keyError}=await admin.rpc("read_vault_secret",{p_secret_id:provider.credential_secret_id});
 if(keyError||!key) throw new Error("Provider credential could not be read from Vault");
 const base=(provider.base_url||"https://api.openai.com/v1").replace(/\/$/,"");
 const response=await fetch(base+"/chat/completions",{method:"POST",headers:{"Authorization":`Bearer ${key}`,"Content-Type":"application/json"},body:JSON.stringify({model:agent.model_name||provider.default_model,messages:[{role:"system",content:agent.system_prompt||"You are an automation agent. Return concise results."},{role:"user",content:JSON.stringify(input)}],temperature:Number(agent.configuration?.temperature??0.2),max_tokens:Math.min(4000,Number(agent.configuration?.maxTokens??1200))}),signal:AbortSignal.timeout(45000)});
 const result=await response.json().catch(()=>({}));
 if(!response.ok) throw new Error(`Provider HTTP ${response.status}: ${JSON.stringify(result).slice(0,350)}`);
 const usage=result.usage||{};
 await admin.from("usage_events").insert({workspace_id:workspaceId,run_id:runId,agent_id:agent.id,provider:provider.provider,model:agent.model_name||provider.default_model,event_type:"llm_completion",quantity:1,unit:"request",input_tokens:usage.prompt_tokens??null,output_tokens:usage.completion_tokens??null,metadata:{total_tokens:usage.total_tokens??null}});
 return {text:result.choices?.[0]?.message?.content??"",usage};
}
async function execute(node:any,input:any,workspaceId:string,runId:string){
 const type=String(node.data?.icon||node.data?.category||node.type||"").toLowerCase(),cfg=node.data?.config||{};
 if(type.includes("agent")||type.includes("ai")) return await agentNode(node,input,workspaceId,runId);
 if(type.includes("condition")){
  const actual=String(cfg.path||"value").split(".").reduce((v:any,k:string)=>v?.[k],input),expected=cfg.value,op=cfg.operator||"equals";
  const pass=op==="not_equals"?actual!==expected:op==="contains"?String(actual??"").includes(String(expected??"")):op==="greater_than"?Number(actual)>Number(expected):op==="less_than"?Number(actual)<Number(expected):actual===expected;
  return {...(input&&typeof input==="object"?input:{value:input}),condition:pass};
 }
 if(type.includes("transform")||type.includes("database")){
  const mapping=cfg.mapping&&typeof cfg.mapping==="object"?cfg.mapping:{},out:Record<string,unknown>={};
  for(const [k,v] of Object.entries(mapping)) out[k]=typeof v==="string"&&v.startsWith("$.")?v.slice(2).split(".").reduce((x:any,key:string)=>x?.[key],input):v;
  return Object.keys(out).length?out:input;
 }
 if(type.includes("http")||type.includes("integration")||type.includes("code")) throw new Error("HTTP and arbitrary code nodes are disabled until connector allowlists and sandboxing are configured");
 return input;
}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST") return json({error:"Method not allowed"},405);
 const bearer=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!bearer) return json({error:"Unauthorized"},401);
 const userClient=createClient(url,anonKey,{global:{headers:{Authorization:`Bearer ${bearer}`}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authError}=await userClient.auth.getUser();
 if(authError||!user) return json({error:"Unauthorized"},401);
 const body=await req.json().catch(()=>({})),limit=Math.max(1,Math.min(5,Number(body.limit||1)));
 const [ownedResult,memberResult]=await Promise.all([
  admin.from("workspaces").select("id").eq("owner_id",user.id),
  admin.from("workspace_members").select("workspace_id").eq("user_id",user.id).not("accepted_at","is",null)
 ]);
 if(ownedResult.error||memberResult.error) return json({error:"Could not resolve workspace access"},500);
 const workspaceIds=[...new Set([...(ownedResult.data||[]).map((x:any)=>x.id),...(memberResult.data||[]).map((x:any)=>x.workspace_id)])];
 if(!workspaceIds.length) return json({processed:0,results:[]});
 const {data:jobs,error:claimError}=await admin.rpc("claim_workflow_jobs_scoped",{p_worker_id:crypto.randomUUID(),p_limit:limit,p_workspace_ids:workspaceIds});
 if(claimError) return json({error:"Could not claim workspace jobs"},500);
 const results=[];
 for(const job of jobs||[]){
  try{
   const {data:run,error:runError}=await admin.from("workflow_runs").select("*").eq("id",job.run_id).single();
   if(runError||!run) throw new Error("Execution record not found");
   if(!workspaceIds.includes(run.workspace_id)) throw new Error("Workspace access denied for this execution");
   const {data:version,error:versionError}=await admin.from("workflow_versions").select("definition").eq("workflow_id",run.workflow_id).eq("version",run.workflow_version).single();
   if(versionError||!version) throw new Error("Pinned workflow version not found");
   const def=version.definition||{},nodes=Array.isArray(def.nodes)?def.nodes:[],edges=Array.isArray(def.edges)?def.edges:[];
   if(!nodes.length) throw new Error("Workflow has no nodes");
   await admin.from("workflow_runs").update({status:"running",started_at:new Date().toISOString(),attempt:run.attempt+1}).eq("id",run.id);
   let value=run.input||{},done=0;
   const ordered=orderNodes(nodes,edges),outputs=new Map<string,any>(),conditionResults=new Map<string,boolean>(),executed=new Set<string>();
   for(const node of ordered){
    const nodeId=String(node.id),incoming=edges.filter((edge:any)=>String(edge.target)===nodeId);
    const eligible=incoming.filter((edge:any)=>{
     const source=String(edge.source),branch=conditionResults.get(source),handle=String(edge.sourceHandle??"").toLowerCase();
     if(!executed.has(source)) return false;
     if(branch===undefined||!handle) return true;
     if(["true","yes","passed","success"].includes(handle)) return branch===true;
     if(["false","no","failed","failure"].includes(handle)) return branch===false;
     return true;
    });
    if(incoming.length>0&&eligible.length===0){
     const {error:skipError}=await admin.from("workflow_run_steps").upsert({run_id:run.id,node_id:nodeId,node_type:String(node.data?.category||node.type||"node"),status:"skipped",input:null,output:null,error:null,attempt:Number(run.attempt||0)+1,finished_at:new Date().toISOString()},{onConflict:"run_id,node_id"});
     if(skipError) throw skipError;
     continue;
    }
    const nodeInput=incoming.length===0?(run.input||{}):eligible.length===1?(outputs.get(String(eligible[0].source))??{}):Object.fromEntries(eligible.map((edge:any)=>[String(edge.source),outputs.get(String(edge.source))??null]));
    const {data:step,error:stepError}=await admin.from("workflow_run_steps").upsert({run_id:run.id,node_id:nodeId,node_type:String(node.data?.category||node.type||"node"),status:"running",input:nodeInput,output:null,error:null,attempt:Number(run.attempt||0)+1,started_at:new Date().toISOString(),finished_at:null},{onConflict:"run_id,node_id"}).select("id").single();
    if(stepError) throw stepError;
    try{
     const output=await execute(node,nodeInput,run.workspace_id,run.id);
     const {error:stepUpdateError}=await admin.from("workflow_run_steps").update({status:"succeeded",output,finished_at:new Date().toISOString()}).eq("id",step.id);
     if(stepUpdateError) throw stepUpdateError;
     outputs.set(nodeId,output);executed.add(nodeId);value=output;done++;
     if(String(node.data?.icon||node.data?.category||node.type||"").toLowerCase().includes("condition")) conditionResults.set(nodeId,Boolean(output?.condition));
    }catch(e){
     await admin.from("workflow_run_steps").update({status:"failed",error:{message:String(e)},finished_at:new Date().toISOString()}).eq("id",step.id);
     throw e;
    }
   }
   await admin.from("workflow_runs").update({status:"succeeded",output:value,finished_at:new Date().toISOString()}).eq("id",run.id);
   await admin.from("usage_events").insert({workspace_id:run.workspace_id,user_id:run.requested_by,run_id:run.id,event_type:"workflow_execution",quantity:1,unit:"run",metadata:{completed_steps:done}});
   await admin.rpc("complete_workflow_job",{p_job_id:job.id,p_success:true});
   results.push({runId:run.id,status:"succeeded",completedSteps:done});
  }catch(e){
   const message=String(e);
   const willRetry=Number(job.attempts)<Number(job.max_attempts);
   await admin.from("workflow_runs").update({status:willRetry?"queued":"failed",error:{message,retryable:willRetry,attempt:job.attempts,maxAttempts:job.max_attempts},finished_at:willRetry?null:new Date().toISOString()}).eq("id",job.run_id);
   await admin.rpc("complete_workflow_job",{p_job_id:job.id,p_success:false,p_error:{message},p_retry_seconds:Math.min(900,15*Math.max(1,job.attempts))});
   results.push({runId:job.run_id,status:willRetry?"retry_queued":"failed",error:message});
  }
 }
 return json({processed:results.length,results});
});
