import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-request-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
type Msg = { role: "system"|"user"|"assistant"; content: unknown };
type Provider = { id:string; workspace_id:string; provider:string; display_name:string; base_url:string|null; credential_secret_id:string|null; default_model:string|null; configuration:Record<string,unknown> };
type Model = { id:string; provider_id:string; provider:string; model_id:string; capabilities:string[]; input_modalities:string[]; supports_streaming:boolean; supports_tools:boolean; supports_json:boolean; supports_vision:boolean; supports_embeddings:boolean; context_window:number|null; max_output_tokens:number|null; latency_ms:number|null; input_cost_per_million:number|null; output_cost_per_million:number|null };
type Req = { workspaceId?:string; userId?:string; provider?:string; model?:string; messages?:Msg[]; prompt?:string; system?:string; temperature?:number; maxTokens?:number; task?:string; mode?:"auto"|"fast"|"reasoning"|"coding"|"fallback"; responseFormat?:"text"|"json"; metadata?:Record<string,unknown>; requestPlanId?:string; maxAttempts?:number };
const sleep=(n:number)=>new Promise(r=>setTimeout(r,n));
function tokenCount(value:unknown):number|null{
 if(value===null||value===undefined||value==="")return null;
 const n=Number(value);
 return Number.isSafeInteger(n)&&n>=0?n:null;
}
function estimateCostUsd(model:Model,inputTokens:number|null,outputTokens:number|null):number|null{
 if(inputTokens===null||outputTokens===null||model.input_cost_per_million===null||model.output_cost_per_million===null)return null;
 const inputRate=Number(model.input_cost_per_million),outputRate=Number(model.output_cost_per_million);
 if(!Number.isFinite(inputRate)||!Number.isFinite(outputRate)||inputRate<0||outputRate<0)return null;
 const cost=(inputTokens*inputRate+outputTokens*outputRate)/1_000_000;
 return Number.isFinite(cost)&&cost>=0?Number(cost.toFixed(12)):null;
}
async function recordGatewayUsage(workspaceId:string,userId:string,provider:string,model:Model,requestId:string,usage:any,task:string,mode:string,latency:number,fallbackCount:number,requestPlanId:string|null){
 const inputTokens=tokenCount(usage?.prompt_tokens??usage?.input_tokens);
 const outputTokens=tokenCount(usage?.completion_tokens??usage?.output_tokens);
 const costUsd=estimateCostUsd(model,inputTokens,outputTokens);
 const args={
  p_workspace_id:workspaceId,p_user_id:userId,p_provider:provider,p_model:model.model_id,
  p_request_id:requestId,p_input_tokens:inputTokens,p_output_tokens:outputTokens,p_cost_usd:costUsd,
  p_metadata:{task,mode,latency_ms:latency,fallback_count:fallbackCount,pricing_available:costUsd!==null,request_plan_id:requestPlanId}
 };
 let lastCode:string|null=null;
 for(let attempt=0;attempt<3;attempt++){
  const {data,error}=await admin.rpc("record_gateway_usage",args);
  if(!error&&data&&typeof data==="object"&&"event_id" in data){
   return {recorded:true,duplicate:Boolean((data as any).duplicate),costPriced:Boolean((data as any).cost_priced),errorCode:null};
  }
  lastCode=String((error as any)?.code??"UNKNOWN").slice(0,64);
  if(attempt<2)await sleep(150*(2**attempt));
 }
 return {recorded:false,duplicate:false,costPriced:false,errorCode:lastCode};
}
async function finalizeGatewayUsage(workspaceId:string,requestId:string,actualTokens:number|null){
 let lastCode:string|null=null;
 for(let attempt=0;attempt<3;attempt++){
  const {data,error}=await admin.rpc("finalize_gateway_usage",{p_workspace_id:workspaceId,p_request_id:requestId,p_actual_tokens:actualTokens});
  if(!error&&data&&data.completed===true)return true;
  lastCode=String((error as any)?.code??"FINALIZE_FAILED").slice(0,64);
  if(attempt<2)await sleep(150*(2**attempt));
 }
 console.error("AUTONOMIQ_USAGE_FINALIZE_FAILED",{requestId,code:lastCode});
 return false;
}
async function releaseGatewayUsage(workspaceId:string,requestId:string){
 const {data,error}=await admin.rpc("release_gateway_usage",{p_workspace_id:workspaceId,p_request_id:requestId});
 if(error||!data?.released)console.error("AUTONOMIQ_USAGE_RELEASE_FAILED",{requestId,code:String((error as any)?.code??"RELEASE_FAILED").slice(0,64)});
}
const retryable=(s:number)=>[408,409,425,429].includes(s)||s>=500;
function normalizeBase(s:string){ const b=s.replace(/\/+$/,""); const u=new URL(b); if(u.protocol!=="https:"||u.username||u.password) throw new Error("Invalid provider base URL"); return b; }
function classify(task:string, mode:string, model:Model):number {
 const caps=new Set(model.capabilities||[]);
 let score=0;
 if(task==="json") score+=model.supports_json?40:0;
 if(task==="coding") score+=caps.has("coding")?50:0;
 if(task==="reasoning") score+=caps.has("reasoning")?50:0;
 if(task==="vision") score+=model.supports_vision?80:-1000;
 if(task==="embedding") score+=model.supports_embeddings?80:-1000;
 if(task==="json") score+=model.supports_json?30:0;
 if(task==="chat") score+=caps.has("chat")?25:0;
 // latency_ms is measured in milliseconds; score fast-mode models using that unit.
 if(mode==="fast") score+=model.latency_ms===null?-5:Math.max(-30,30-(Number(model.latency_ms)/100));
 if(mode==="reasoning") score+=caps.has("reasoning")?30:0;
 if(mode==="coding") score+=caps.has("coding")?30:0;
 if(mode==="auto"||mode==="fallback") score+=model.latency_ms==null?0:Math.max(-10,20-model.latency_ms/100);
 score-=Number(model.input_cost_per_million??0)*0.001;
 return score;
}
function contentFrom(result:any){
 const candidates=[
  result?.choices?.[0]?.message?.content,
  result?.choices?.[0]?.message?.reasoning_content,
  result?.choices?.[0]?.message?.reasoning,
  result?.choices?.[0]?.delta?.content,
  result?.choices?.[0]?.text,
  result?.output_text,
  result?.output?.[0]?.content?.[0]?.text,
  result?.output?.[0]?.text,
  result?.message?.content,
  result?.message?.text,
  result?.reply?.text,
  result?.response?.text,
  result?.content,
  result?.text,
  result?.data
 ];
 const value=candidates.find(x=>x!==undefined&&x!==null);
 if(typeof value==="string")return value;
 if(Array.isArray(value))return value.map(x=>typeof x==="string"?x:String(x?.text??"")).join("");
 if(value&&typeof value==="object")return JSON.stringify(value);
 return null;
}
async function callCompat(p:Provider,key:string,m:Model,messages:Msg[],req:Req){
 const base=normalizeBase(p.base_url||"");
 const endpoint=String(p.configuration?.endpoint||"/chat/completions");
 if(!endpoint.startsWith("/")||endpoint.startsWith("//")) throw new Error("Bad provider endpoint");
 const payload:any={model:m.model_id,messages,temperature:Math.min(2,Math.max(0,Number(req.temperature??0.2))),max_tokens:Math.min(m.max_output_tokens??8192,Math.max(1,Math.floor(Number(req.maxTokens??1200))))};
 if((req.responseFormat==="json"||req.task==="json")&&m.supports_json) payload.response_format={type:"json_object"};
 if(p.provider==="cohere" && endpoint.includes("chat")) { payload.max_tokens=payload.max_tokens; }
 const maxAttempts=1; let last:any;
 for(let i=0;i<maxAttempts;i++){
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),10000);
  try{
   const res=await fetch(base+endpoint,{method:"POST",headers:{"Authorization":`Bearer ${key}`,"Content-Type":"application/json"},body:JSON.stringify(payload),signal:controller.signal});
   const data=await res.json().catch(()=>({}));
   if(res.ok){ const content=contentFrom(data); if(content===null||(typeof content==="string"&&!content.trim())) throw new Error("Unsupported or empty provider response; keys: "+Object.keys(data??{}).slice(0,12).join(",")+"; choice: "+Object.keys(data?.choices?.[0]??{}).join(",")+"; message: "+Object.keys(data?.choices?.[0]?.message??{}).join(",")); return {content,usage:data.usage??data.meta?.billed_units??{},rawId:data.id??null}; }
   const e=Object.assign(new Error(String(data?.error?.message??data?.error??data?.message??data?.detail??`HTTP ${res.status}`).slice(0,240)),{status:res.status,retryable:retryable(res.status)});
   last=e; if(!e.retryable||i===maxAttempts-1) throw e;
   const ra=Number(res.headers.get("retry-after")); await sleep(Number.isFinite(ra)&&ra>0?Math.min(ra*1000,6000):400*2**i);
  }catch(e){ if((e as any)?.status) throw e; last=e; if(i===maxAttempts-1) throw e; await sleep(300*2**i); }
  finally{clearTimeout(timer);}
 }
 throw last??new Error("Provider call failed");
}
async function callGemini(p:Provider,key:string,m:Model,messages:Msg[],req:Req){
 const base=normalizeBase(p.base_url||"https://generativelanguage.googleapis.com/v1beta");
 const contents=messages.filter(x=>x.role!=="system").map(x=>({role:x.role==="assistant"?"model":"user",parts:[{text:typeof x.content==="string"?x.content:JSON.stringify(x.content)}]}));
 const system=messages.find(x=>x.role==="system")?.content;
 const generationConfig:any={temperature:Math.min(2,Math.max(0,Number(req.temperature??0.2))),maxOutputTokens:Math.min(m.max_output_tokens??8192,Math.max(1,Number(req.maxTokens??1200)))};if((req.responseFormat==="json"||req.task==="json")&&m.supports_json)generationConfig.responseMimeType="application/json";const payload:any={contents,generationConfig};
 if(system) payload.systemInstruction={parts:[{text:String(system)}]};
 const endpoint=`${base}/models/${encodeURIComponent(m.model_id)}:generateContent?key=${encodeURIComponent(key)}`;
 const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
 const data=await res.json().catch(()=>({}));
 if(!res.ok) throw Object.assign(new Error(String(data?.error?.message??`Gemini HTTP ${res.status}`).slice(0,240)),{status:res.status,retryable:retryable(res.status)});
 const text=data.candidates?.[0]?.content?.parts?.map((x:any)=>x.text??"").join("")??null;
 if(text===null) throw new Error("Gemini returned no text candidate");
 return {content:text,usage:{prompt_tokens:data.usageMetadata?.promptTokenCount,completion_tokens:data.usageMetadata?.candidatesTokenCount},rawId:null};
}
async function invoke(p:Provider,key:string,m:Model,msgs:Msg[],req:Req){
 if(p.provider==="gemini") return await callGemini(p,key,m,msgs,req);
 return await callCompat(p,key,m,msgs,req);
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(req.method!=="POST") return json({error:{code:"METHOD_NOT_ALLOWED"}},405);
 const auth=req.headers.get("Authorization")??"", token=auth.replace(/^Bearer\s+/i,"");
 if(!token||token===auth) return json({error:{code:"UNAUTHORIZED"}},401);
 let user:any=null, internalCall=token===service;
 if(!internalCall){
  const {data:dispatchSecret,error:dispatchError}=await admin.rpc("read_vault_secret",{p_secret_id:"ab51afaf-2692-4e47-ac85-60de2e9dad45"});
  internalCall=!dispatchError&&typeof dispatchSecret==="string"&&dispatchSecret.length>=32&&token===dispatchSecret;
 }
 if(!internalCall){
  const userClient=createClient(url,anon,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false}});
  const authResult=await userClient.auth.getUser(token);user=authResult.data.user;
  if(authResult.error||!user) return json({error:{code:"UNAUTHORIZED"}},401);
 }
 let body:Req; try{body=await req.json();}catch{return json({error:{code:"INVALID_JSON"}},400);}
 if(!Array.isArray(body.messages)&&typeof body.prompt!=="string") return json({error:{code:"INVALID_REQUEST",message:"Provide messages[] or prompt"}},400);
 if(body.messages&&(body.messages.length<1||body.messages.length>40||body.messages.some(x=>!["system","user","assistant"].includes(x.role)||!(typeof x.content==="string"||Array.isArray(x.content))))) return json({error:{code:"INVALID_MESSAGES"}},400);
 if((body.prompt?.length??0)>50000 || (typeof body.system==="string" && body.system.length>20000)) return json({error:{code:"INPUT_TOO_LARGE"}},413);
 if(body.maxTokens!==undefined && (!Number.isSafeInteger(Number(body.maxTokens)) || Number(body.maxTokens)<1 || Number(body.maxTokens)>8192)) return json({error:{code:"INVALID_MAX_TOKENS",message:"maxTokens must be an integer between 1 and 8192."}},400);
 if(body.temperature!==undefined && (!Number.isFinite(Number(body.temperature)) || Number(body.temperature)<0 || Number(body.temperature)>2)) return json({error:{code:"INVALID_TEMPERATURE",message:"temperature must be between 0 and 2."}},400);
 if(body.mode!==undefined && !["auto","fast","reasoning","coding","fallback"].includes(body.mode)) return json({error:{code:"INVALID_MODE"}},400);
 let ids:string[]=[];
 if(internalCall){
  if(!body.workspaceId) return json({error:{code:"WORKSPACE_REQUIRED"}},400);
  const {data:target,error:targetError}=await admin.from("workspaces").select("id,owner_id").eq("id",body.workspaceId).maybeSingle();
  if(targetError||!target) return json({error:{code:"WORKSPACE_NOT_FOUND"}},404);
  const requestedActor=typeof body.userId==="string"&&body.userId.trim()?body.userId.trim():target.owner_id;
  if(requestedActor!==target.owner_id){
   const {data:membership,error:membershipError}=await admin.from("workspace_members").select("user_id").eq("workspace_id",target.id).eq("user_id",requestedActor).not("accepted_at","is",null).maybeSingle();
   if(membershipError) return json({error:{code:"WORKSPACE_MEMBERSHIP_LOOKUP_FAILED"}},500);
   if(!membership) return json({error:{code:"WORKSPACE_ACTOR_FORBIDDEN"}},403);
  }
  user={id:requestedActor};ids=[target.id];
 }else{
  const [ow,mem]=await Promise.all([admin.from("workspaces").select("id").eq("owner_id",user.id),admin.from("workspace_members").select("workspace_id").eq("user_id",user.id).not("accepted_at","is",null)]);
  if(ow.error||mem.error) return json({error:{code:"WORKSPACE_LOOKUP_FAILED"}},500);
  ids=[...new Set([...(ow.data??[]).map(x=>x.id),...(mem.data??[]).map(x=>x.workspace_id)])];
  if(!ids.length) return json({error:{code:"NO_WORKSPACE"}},403);
  if(body.workspaceId&&!ids.includes(body.workspaceId)) return json({error:{code:"WORKSPACE_FORBIDDEN"}},403);
 }
 const workspaceId=body.workspaceId??ids[0], started=Date.now();
 const requestPlanId=typeof body.requestPlanId==="string"&&/^[0-9a-f-]{36}$/i.test(body.requestPlanId)?body.requestPlanId:null;
 if(requestPlanId){const planQuery=admin.from("ai_request_plans").select("id,approval_state").eq("id",requestPlanId).eq("workspace_id",workspaceId);const {data:plan,error:planError}=internalCall?await planQuery.maybeSingle():await planQuery.eq("user_id",user.id).maybeSingle();if(planError)return json({error:{code:"REQUEST_PLAN_LOOKUP_FAILED",message:"Could not validate the workflow request plan."}},500);if(!plan)return json({error:{code:"REQUEST_PLAN_NOT_FOUND",message:"The workflow request plan was not found."}},404);if(!["approved","not_required"].includes(String(plan.approval_state)))return json({error:{code:"REQUEST_PLAN_NOT_APPROVED",message:"This workflow request plan has not been approved for execution."}},409);}
 const suppliedRequestId=(req.headers.get("x-request-id")??"").trim();
 const requestId=/^[!-~]{1,128}$/.test(suppliedRequestId)?suppliedRequestId:crypto.randomUUID();
 const task=["chat","reasoning","coding","json","vision","embedding"].includes(body.task??"")?body.task!:"chat";
 const mode=body.mode??"auto";
 const [pr,mr]=await Promise.all([
  admin.from("model_providers").select("id,workspace_id,provider,display_name,base_url,credential_secret_id,default_model,configuration,owner_user_id,sharing_scope").eq("workspace_id",workspaceId).eq("enabled",true).or(`owner_user_id.eq.${user.id},sharing_scope.eq.workspace`),
  admin.from("provider_models").select("*").eq("workspace_id",workspaceId).eq("is_active",true).eq("is_available",true)
 ]);
 if(pr.error||mr.error) return json({error:{code:"REGISTRY_LOOKUP_FAILED"}},500);
 const providers=(pr.data??[]) as Provider[], models=(mr.data??[]) as Model[];
 const pmap=new Map(providers.map(p=>[p.id,p]));
 let candidates=models.filter(m=>pmap.has(m.provider_id)&&(!body.model||m.model_id===body.model));
 // Realtime language requests exclude batch-only, embedding and non-chat model entries.
 if(["chat","json","coding","reasoning"].includes(task)){
  candidates=candidates.filter(m=>Array.isArray(m.capabilities)&&m.capabilities.includes("chat")&&!m.supports_embeddings);
  candidates=candidates.filter(m=>!/:batch(?:$|\\b)/i.test(m.model_id));
 }
 if(body.model&&!candidates.length){
  candidates=providers.filter(p=>(!body.provider||p.provider===body.provider)&&p.default_model===body.model).map(p=>({id:"default",provider_id:p.id,provider:p.provider,model_id:body.model!,capabilities:["chat"],input_modalities:["text"],supports_streaming:false,supports_tools:false,supports_json:false,supports_vision:false,supports_embeddings:false,context_window:null,max_output_tokens:null,latency_ms:null,input_cost_per_million:null,output_cost_per_million:null} as Model));
 }
 if(!body.model&&candidates.length===0) candidates=providers.filter(p=>!body.provider||p.provider===body.provider).filter(p=>p.default_model).map(p=>({id:"default",provider_id:p.id,provider:p.provider,model_id:p.default_model!,capabilities:["chat"],input_modalities:["text"],supports_streaming:false,supports_tools:false,supports_json:false,supports_vision:false,supports_embeddings:false,context_window:null,max_output_tokens:null,latency_ms:null,input_cost_per_million:null,output_cost_per_million:null} as Model));
 // Apply the realtime chat/batch eligibility policy to synthesized default-model fallbacks too.
 if(["chat","json","coding","reasoning"].includes(task)){
  candidates=candidates.filter(m=>Array.isArray(m.capabilities)&&m.capabilities.includes("chat")&&!m.supports_embeddings&&!/:batch(?:$|\\b)/i.test(m.model_id));
 }
 
// Strict capability filtering: never route vision or embeddings to a text-only model.
 if(task==="vision") candidates=candidates.filter(m=>m.supports_vision===true);
 if(task==="embedding") candidates=candidates.filter(m=>m.supports_embeddings===true);
 // Enforce provider circuit-breaker cooldowns before scoring or dispatch.
 const {data:healthRows,error:healthErr}=await admin.from("provider_health").select("provider_id,status,cooldown_until,consecutive_failures,last_latency_ms,last_error_code").eq("workspace_id",workspaceId);
 if(healthErr) return json({error:{code:"PROVIDER_HEALTH_LOOKUP_FAILED"}},500);
 const health=new Map((healthRows??[]).map(h=>[h.provider_id,h]));
 const now=Date.now();
 candidates=candidates.filter(m=>{
   const h=health.get(m.provider_id);
   if(!h) return true;
   if(h.cooldown_until && new Date(h.cooldown_until).getTime()>now) return false;
   if(h.status==="down") return false;
   return true;
 });
 if(!candidates.length) return json({error:{code:providers.length?"NO_COMPATIBLE_MODEL_OR_PROVIDER_COOLDOWN":"NO_PROVIDER_CONFIGURED",message:"No compatible model is available outside provider cooldown. Retry after cooldown or connect/sync provider models."}},503);
 const messages:Msg[]=[...(body.system?[{role:"system" as const,content:body.system}]:[]),...(body.messages??[{role:"user" as const,content:body.prompt??""}])];
 if(!messages.some(x=>x.role==="system")&&body.task==="coding") messages.unshift({role:"system",content:"You are a precise software engineering assistant. Explain assumptions and return robust, secure code."});
 if(!body.model){
  // A selected provider is a preference, not a single point of failure.
  // Keep its models first, then allow healthy providers to recover the request.
  if(body.provider){
   const preferredProvider=candidates.filter(m=>m.provider===body.provider);
   const alternateProviders=candidates.filter(m=>m.provider!==body.provider);
   candidates=[...preferredProvider,...alternateProviders];
  }
  const preferred=candidates.filter(m=>pmap.get(m.provider_id)?.default_model===m.model_id);
  const nonPreferred=candidates.filter(m=>pmap.get(m.provider_id)?.default_model!==m.model_id);
  if(preferred.length)candidates=[...preferred,...nonPreferred];
 }
 const routingScore=(m:Model)=>{
  const h=health.get(m.provider_id);
  const statusScore=h?.status==="healthy"?20:h?.status==="degraded"?-10:h?.status==="down"?-100:0;
  const latencyScore=h?.last_latency_ms==null?0:Math.max(-30,20-Number(h.last_latency_ms)/100);
  return classify(task,mode,m)+statusScore+latencyScore;
 };
 candidates.sort((a,b)=>routingScore(b)-routingScore(a));
 // In automatic routing, make the first fallback attempt on a different provider.
 // This prevents a large catalogue from filling the retry window with one vendor's models.
 if(!body.provider&&!body.model){
  // Probe each provider once in automatic mode. Repeating many model IDs from
  // one unhealthy vendor can turn a transient outage into a 40+ second request.
  const seenProviders=new Set<string>();
  candidates=candidates.filter(candidate=>{
   const providerKey=candidate.provider||candidate.provider_id;
   if(seenProviders.has(providerKey))return false;
   seenProviders.add(providerKey);
   return true;
  });
 }
 const serializedMessages=JSON.stringify(messages);
 const estimatedInputTokens=Math.ceil(new TextEncoder().encode(serializedMessages).length/4);
 const outputTokenBudget=Math.max(1,Math.min(8192,Math.floor(Number(body.maxTokens??1200)||1200)));
 const reservedTokens=estimatedInputTokens+outputTokenBudget;
 const {data:reservation,error:reservationError}=await admin.rpc("reserve_gateway_usage",{
  p_workspace_id:workspaceId,p_user_id:user.id,p_request_id:requestId,p_reserved_tokens:reservedTokens
 });
 if(reservationError||!reservation||typeof reservation!=="object"){
  console.error("AUTONOMIQ_USAGE_RESERVATION_FAILED",{requestId,code:String((reservationError as any)?.code??"INVALID_RESERVATION_RESPONSE").slice(0,64)});
  return json({error:{code:"USAGE_RESERVATION_UNAVAILABLE",message:"Usage limits could not be verified. Retry shortly."},requestId},503);
 }
 if(reservation.duplicate===true){
  return json({error:{code:"DUPLICATE_REQUEST_ID",message:"This request ID has already been used."},requestId},409);
 }
 if(reservation.allowed!==true){
  const quotaCode=String(reservation.code??"QUOTA_EXCEEDED");
  return json({error:{code:quotaCode,message:quotaCode==="USER_QUOTA_EXCEEDED"?"Your monthly account usage limit has been reached.":"Workspace monthly usage limit has been reached."},requestId},429);
 }
 const errors:any[]=[]; let fallbackCount=0;
 const candidateLimit=Number.isInteger(body.maxAttempts)?Math.max(1,Math.min(5,Number(body.maxAttempts))):(body.model?1:4);
 for(const m of candidates.slice(0,candidateLimit)){
  const p=pmap.get(m.provider_id); if(!p?.credential_secret_id||!p.base_url){errors.push({provider:m.provider,code:"PROVIDER_INCOMPLETE"});continue;}
  const {data:key,error:keyErr}=await admin.rpc("read_vault_secret",{p_secret_id:p.credential_secret_id});
  if(keyErr||typeof key!=="string"||!key){errors.push({provider:m.provider,code:"CREDENTIAL_UNAVAILABLE"});continue;}
  try{
   const result=await invoke(p,key,m,messages,body);
   const latency=Date.now()-started, usage=result.usage as any;
   const metering=await recordGatewayUsage(workspaceId,user.id,p.provider,m,requestId,usage,task,mode,latency,fallbackCount,requestPlanId);
   if(!metering.recorded)console.error("AUTONOMIQ_USAGE_RECORD_FAILED",{requestId,workspaceId,provider:p.provider,model:m.model_id,code:metering.errorCode});
   const actualInputTokens=tokenCount(usage?.prompt_tokens??usage?.input_tokens);
   const actualOutputTokens=tokenCount(usage?.completion_tokens??usage?.output_tokens);
   const actualTokens=actualInputTokens===null||actualOutputTokens===null?null:actualInputTokens+actualOutputTokens;
   const usageFinalized=await finalizeGatewayUsage(workspaceId,requestId,actualTokens);
   await admin.from("provider_health").upsert({workspace_id:workspaceId,provider_id:p.id,status:"healthy",consecutive_failures:0,last_latency_ms:latency,last_error_code:null,last_checked_at:new Date().toISOString(),cooldown_until:null},{onConflict:"provider_id"});
   await admin.from("provider_models").update({latency_ms:latency,last_checked_at:new Date().toISOString()}).eq("id",m.id).neq("id","default");
   await admin.from("model_routing_events").insert({workspace_id:workspaceId,user_id:user.id,request_id:requestId,task,requested_provider:body.provider??null,selected_provider:p.provider,selected_model:m.model_id,fallback_count:fallbackCount,outcome:"success",latency_ms:latency,metadata:{mode,request_plan_id:requestPlanId}});
   return json({ok:true,content:result.content,provider:p.provider,model:m.model_id,task,mode,latencyMs:latency,fallbackCount,requestPlanId,usageRecorded:metering.recorded,usageFinalized,usageDuplicate:metering.duplicate,costPriced:metering.costPriced,requestId});
  }catch(e){
   const status=Number((e as any)?.status??0);
   const providerMessage=String((e as any)?.message??"").slice(0,180);
   // Some inference vendors report per-minute token quota exhaustion as HTTP 413.
   // Treat this specific capacity error like 429 so automatic routing can try another vendor.
   const tokenCapacityLimited=status===413&&/(tokens? per minute|input tokens per minute|rate.?limit|quota exceeded)/i.test(providerMessage);
   const rateLimited=status===429||tokenCapacityLimited;
   const code=rateLimited?"RATE_LIMITED":status===401||status===403?"PROVIDER_AUTH_FAILED":status?"PROVIDER_HTTP_ERROR":"PROVIDER_NETWORK_ERROR";
   errors.push({provider:p.provider,model:m.model_id,status:status||undefined,code,message:providerMessage});
   const failures=Number(health.get(p.id)?.consecutive_failures??0)+1;
   const cooldownMs=rateLimited?60000:(status===0||status>=500)?30000:0;
   await admin.from("provider_health").upsert({workspace_id:workspaceId,provider_id:p.id,status:status===401||status===403?"down":"degraded",consecutive_failures:failures,last_error_code:code,last_checked_at:new Date().toISOString(),cooldown_until:cooldownMs?new Date(Date.now()+cooldownMs).toISOString():null},{onConflict:"provider_id"});
   if(status===404&&m.id!=="default")await admin.from("provider_models").update({is_available:false,last_checked_at:new Date().toISOString()}).eq("id",m.id).eq("workspace_id",workspaceId);
   // Model inference has no external side effect, so transient network, server and capacity errors can safely fail over.
   const canFailover=rateLimited||[401,402,403,404,408,409,425].includes(status)||status===0||status>=500;
   if(!canFailover) break;
   fallbackCount++;
  }
 }
 const latency=Date.now()-started;
 await releaseGatewayUsage(workspaceId,requestId);
 await admin.from("model_routing_events").insert({workspace_id:workspaceId,user_id:user.id,request_id:requestId,task,requested_provider:body.provider??null,fallback_count:fallbackCount,outcome:"failed",latency_ms:latency,error_code:"ALL_CANDIDATES_FAILED",metadata:{errors,request_plan_id:requestPlanId}});
 return json({error:{code:"ALL_CANDIDATES_FAILED",message:"No compatible configured model completed the request."},attempts:errors,requestId},502);
});