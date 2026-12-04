/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase JSONB workflow/agent configuration is validated at runtime. */
import { getRequestContext, jsonError } from "@/lib/supabase/request-context";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validGraph(def:any){if(!def||!Array.isArray(def.nodes)||!Array.isArray(def.edges)||def.nodes.length<1||def.nodes.length>200||def.edges.length>500)return false;const ids=new Set(def.nodes.map((n:any)=>String(n?.id??"")));if(ids.has("")||ids.size!==def.nodes.length)return false;return def.edges.every((e:any)=>e&&ids.has(String(e.source))&&ids.has(String(e.target))&&e.source!==e.target);}
function analyze(def:any){
 const findings:any[]=[];let score=0;
 for(const node of def.nodes){
  const data=node.data??{},cfg=data.config??{},id=String(node.id),label=String(data.title??data.label??data.name??node.type??"Workflow step").slice(0,100);
  const kind=(String(node.type??"")+" "+String(data.category??"")+" "+label+" "+String(cfg.action??"")).toLowerCase();
  const write=/(send|email|message|post|publish|create|update|delete|payment|order|purchase|book|sms|whatsapp|instagram|http request|api call)/.test(kind);
  const highRisk=/(payment|purchase|order|book|delete|refund|transfer|publish|post)/.test(kind);
  const needsIntegration=/(gmail|google|slack|github|microsoft|whatsapp|telegram|discord|twilio|instagram|http request|api call|database)/.test(kind);
  const hasConnection=Boolean(cfg.integrationId||cfg.connectionId||cfg.credentialId||cfg.provider||cfg.webhookUrl);
  if(needsIntegration&&!hasConnection){score+=3;findings.push({nodeId:id,nodeLabel:label,severity:"high",category:"missing_connection",message:"This step appears to call an external service, but no integration or connection is configured.",requiresAction:true});}
  if(write){score+=highRisk?5:2;findings.push({nodeId:id,nodeLabel:label,severity:highRisk?"critical":"medium",category:"external_side_effect",message:highRisk?"This step may create a high-impact external change. Require a human approval before live execution.":"This step may send or modify data in an external service. Verify its target and payload.",requiresApproval:true});}
  if(cfg.apiKey||cfg.token||cfg.password||cfg.secret){score+=4;findings.push({nodeId:id,nodeLabel:label,severity:"critical",category:"inline_secret",message:"A secret-like value appears in node configuration. Move it into encrypted workspace credentials before running.",requiresAction:true});}
 }
 const isolated=def.nodes.filter((n:any)=>!def.edges.some((e:any)=>String(e.source)===String(n.id))&&!def.edges.some((e:any)=>String(e.target)===String(n.id)));
 if(def.nodes.length>1&&isolated.length){score+=1;findings.push({severity:"medium",category:"unconnected_nodes",message:isolated.length+" node(s) are not connected to the workflow path.",requiresAction:true,nodes:isolated.map((n:any)=>String(n.id))});}
 const risk_level=score>=10?"critical":score>=5?"high":score>=2?"medium":"low";
 return {risk_level,findings,estimated_steps:def.nodes.length,summary:{nodes:def.nodes.length,connections:def.edges.length,externalWrites:findings.filter(x=>x.category==="external_side_effect").length,missingConnections:findings.filter(x=>x.category==="missing_connection").length,inlineSecrets:findings.filter(x=>x.category==="inline_secret").length}};
}
export async function GET(){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const [workflows,history]=await Promise.all([
  supabase.from("workflows").select("id,name,status,current_version").eq("workspace_id",workspaceId).order("updated_at",{ascending:false}).limit(100),
  supabase.from("workflow_simulations").select("id,workflow_id,status,risk_level,findings,estimated_steps,created_at").eq("workspace_id",workspaceId).eq("user_id",user.id).order("created_at",{ascending:false}).limit(20)
 ]);
 if(workflows.error||history.error)return jsonError("Could not load simulation workspace",500);
 return Response.json({workflows:workflows.data,simulations:history.data},{headers:{"Cache-Control":"no-store"}});
}
export async function POST(request:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const b=await request.json().catch(()=>null);if(!b||typeof b.workflowId!=="string"||!UUID.test(b.workflowId))return jsonError("Choose a valid workflow");
 const {data:workflow,error:workflowError}=await supabase.from("workflows").select("id,name,current_version").eq("id",b.workflowId).eq("workspace_id",workspaceId).single();
 if(workflowError||!workflow)return jsonError("Workflow not found",404);
 const {data:version,error:versionError}=await supabase.from("workflow_versions").select("version,definition").eq("workflow_id",workflow.id).order("version",{ascending:false}).limit(1).maybeSingle();
 if(versionError||!version||!validGraph(version.definition))return jsonError("Save a valid workflow before simulating it",422);
 const result=analyze(version.definition);
 const {data:record,error:saveError}=await supabase.from("workflow_simulations").insert({
  workspace_id:workspaceId,workflow_id:workflow.id,user_id:user.id,status:"completed",risk_level:result.risk_level,
  findings:result.findings,estimated_steps:result.estimated_steps,
  simulation_input:{workflow_name:workflow.name,workflow_version:version.version,summary:result.summary,mode:"static_dry_run"}
 }).select("id,workflow_id,status,risk_level,findings,estimated_steps,created_at").single();
 if(saveError)return jsonError("Could not save simulation report",500);
 return Response.json({simulation:record,summary:result.summary,disclaimer:"Static dry-run only. No external APIs, messages, payments, orders, or workflow nodes were executed."},{status:201});
}
