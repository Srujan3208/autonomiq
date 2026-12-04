import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={"Access-Control-Allow-Origin":Deno.env.get("APP_ORIGIN")??"*","Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json"}});
type ProviderConfig={name:string;base:string;envNames:string[];kind:"openai"|"gemini"};
const configs:Record<string,ProviderConfig>={
 openrouter:{name:"OpenRouter",base:"https://openrouter.ai/api/v1",envNames:["OPENROUTER_API_KEY","OPENROUTER_KEY"],kind:"openai"},
 gemini:{name:"Google Gemini",base:"https://generativelanguage.googleapis.com/v1beta",envNames:["GEMINI_API_KEY","GOOGLE_GEMINI_API_KEY","GOOGLE_AI_API_KEY","GOOGLE_API_KEY"],kind:"gemini"},
 groq:{name:"Groq",base:"https://api.groq.com/openai/v1",envNames:["GROQ_API_KEY","GROQ_KEY"],kind:"openai"},
 nvidia:{name:"NVIDIA NIM",base:"https://integrate.api.nvidia.com/v1",envNames:["NVIDIA_NIM_API_KEY","NVIDIA_API_KEY","NIM_API_KEY"],kind:"openai"},
 coarena:{name:"Coarena",base:"https://coarena.ai/api/v1",envNames:["COARENA_API_KEY"],kind:"openai"},
 openai:{name:"OpenAI",base:"https://api.openai.com/v1",envNames:["OPENAI_API_KEY"],kind:"openai"},
 xai:{name:"xAI",base:"https://api.x.ai/v1",envNames:["XAI_API_KEY"],kind:"openai"},
 deepseek:{name:"DeepSeek",base:"https://api.deepseek.com",envNames:["DEEPSEEK_API_KEY"],kind:"openai"},
 mistral:{name:"Mistral AI",base:"https://api.mistral.ai/v1",envNames:["MISTRAL_API_KEY"],kind:"openai"},
 together:{name:"Together AI",base:"https://api.together.xyz/v1",envNames:["TOGETHER_API_KEY"],kind:"openai"},
 fireworks:{name:"Fireworks AI",base:"https://api.fireworks.ai/inference/v1",envNames:["FIREWORKS_API_KEY"],kind:"openai"},
 cerebras:{name:"Cerebras",base:"https://api.cerebras.ai/v1",envNames:["CEREBRAS_API_KEY"],kind:"openai"},
 sambanova:{name:"SambaNova",base:"https://api.sambanova.ai/v1",envNames:["SAMBANOVA_API_KEY"],kind:"openai"},
 cohere:{name:"Cohere",base:"https://api.cohere.com/compatibility/v1",envNames:["COHERE_API_KEY","CO_API_KEY"],kind:"openai"},
 deepinfra:{name:"DeepInfra",base:"https://api.deepinfra.com/v1/openai",envNames:["DEEPINFRA_API_KEY"],kind:"openai"},
 qwen:{name:"Qwen / DashScope",base:"https://dashscope-intl.aliyuncs.com/compatible-mode/v1",envNames:["QWEN_API_KEY","DASHSCOPE_API_KEY"],kind:"openai"},
 moonshot:{name:"Moonshot AI",base:"https://api.moonshot.ai/v1",envNames:["MOONSHOT_API_KEY"],kind:"openai"}
};
function envCredential(provider:string):{key:string;envName:string}|null{
 const all=Deno.env.toObject();
 for(const name of configs[provider].envNames){const value=all[name];if(value&&value.length>=12)return {key:value,envName:name};}
 const aliases:Record<string,RegExp>={openrouter:/OPENROUTER.*(API_KEY|TOKEN)$/i,gemini:/(GEMINI|GOOGLE_AI).*(API_KEY|TOKEN)$/i,groq:/GROQ.*(API_KEY|TOKEN)$/i,nvidia:/(NVIDIA|NIM).*(API_KEY|TOKEN)$/i,coarena:/COARENA.*(API_KEY|TOKEN)$/i,openai:/OPENAI.*(API_KEY|TOKEN)$/i,xai:/XAI.*(API_KEY|TOKEN)$/i,deepseek:/DEEPSEEK.*(API_KEY|TOKEN)$/i,mistral:/MISTRAL.*(API_KEY|TOKEN)$/i,together:/TOGETHER.*(API_KEY|TOKEN)$/i,fireworks:/FIREWORKS.*(API_KEY|TOKEN)$/i,cerebras:/CEREBRAS.*(API_KEY|TOKEN)$/i,sambanova:/SAMBANOVA.*(API_KEY|TOKEN)$/i,cohere:/COHERE.*(API_KEY|TOKEN)$/i,deepinfra:/DEEPINFRA.*(API_KEY|TOKEN)$/i,qwen:/QWEN.*(API_KEY|TOKEN)$/i,moonshot:/MOONSHOT.*(API_KEY|TOKEN)$/i};
 const re=aliases[provider];if(re){for(const [name,value] of Object.entries(all)){if(re.test(name)&&value.length>=12)return {key:value,envName:name};}}
 return null;
}
function modelRows(provider:string,providerId:string,workspaceId:string,raw:any[]){
 return raw.map(x=>{
  if(!x||typeof x!=="object")return null;
  const rawId=String(x.id??x.name??"");const id=rawId.startsWith("models/")?rawId.slice(7):rawId;if(!id)return null;
  if(provider==="gemini"&&id==="gemini-2.5-flash")return null;
   const desc=String(x.description??x.display_name??x.displayName??"").toLowerCase(),low=id.toLowerCase();
   const inMods=Array.isArray(x.architecture?.input_modalities)?x.architecture.input_modalities:Array.isArray(x.input_modalities)?x.input_modalities:[];
   const vision=inMods.includes("image")||Boolean(x.supportedGenerationMethods?.includes?.("generateContent")&&/gemini/.test(low))||/(vision|multimodal|vl)/.test(low);
   const embedding=/(embed|embedding|rerank)/.test(low+" "+desc);
   // Only synchronous text completion models can be routed to real-time chat/build flows.
   const batchOnly=/:batch(?:$|\\b)/i.test(low);
   const audioOnly=/(whisper|speech|tts|text-to-speech|transcri|orpheus|prompt-guard)/.test(low+" "+desc);
   const chatCapable=!embedding&&!batchOnly&&!audioOnly;
   const caps:string[]=chatCapable?["chat"]:[];
   if(embedding)caps.push("embedding");
   if(/reason|thinking|deepseek-r1|o[134]/.test(low+" "+desc))caps.push("reasoning");
   if(/code|coder|devstral/.test(low+" "+desc))caps.push("coding");
   const jsonSupport=Boolean(x.supports_response_format??x.supports_json_schema??x.supportsJson);
   const streaming=x.supports_streaming??x.supportsStreaming;
   return {workspace_id:workspaceId,provider_id:providerId,provider,model_id:id,display_name:x.name??x.display_name??x.displayName??id,capabilities:caps,input_modalities:inMods.length?inMods:(vision?["text","image"]:["text"]),output_modalities:Array.isArray(x.architecture?.output_modalities)?x.architecture.output_modalities:["text"],context_window:Number(x.context_length??x.context_window??x.inputTokenLimit)||null,max_output_tokens:Number(x.max_completion_tokens??x.max_output_tokens??x.outputTokenLimit)||null,supports_streaming:streaming===undefined?!embedding&&!audioOnly:Boolean(streaming),supports_tools:Boolean(x.supports_tools??x.supportsToolUse??false),supports_json:jsonSupport,supports_vision:vision,supports_embeddings:embedding,is_active:true,is_available:chatCapable||embedding||vision,metadata:{owned_by:x.owned_by??x.publisher??null,description:x.description??null,source:"provider_catalogue",batch_only:batchOnly,chat_capable:chatCapable},last_checked_at:new Date().toISOString()};
  return {workspace_id:workspaceId,provider_id:providerId,provider,model_id:id,display_name:x.name??x.display_name??x.displayName??id,capabilities:caps,input_modalities:inMods.length?inMods:(vision?["text","image"]:["text"]),output_modalities:Array.isArray(x.architecture?.output_modalities)?x.architecture.output_modalities:["text"],context_window:Number(x.context_length??x.context_window??x.inputTokenLimit)||null,max_output_tokens:Number(x.max_completion_tokens??x.max_output_tokens??x.outputTokenLimit)||null,supports_streaming:!embedding,supports_tools:Boolean(x.supports_tools??x.supportsToolUse??false),supports_json:Boolean(x.supports_response_format??false),supports_vision:vision,supports_embeddings:embedding,is_active:true,is_available:true,metadata:{owned_by:x.owned_by??x.publisher??null,description:x.description??null,source:"provider_catalogue"},last_checked_at:new Date().toISOString()};
 }).filter(Boolean);
}
async function getCatalogue(provider:string,key:string){
 const c=configs[provider];
 const endpoint=provider==="gemini"?c.base+"/models?key="+encodeURIComponent(key):c.base+"/models";
 const headers:Record<string,string>=provider==="gemini"?{}:{Authorization:"Bearer "+key};
 const res=await fetch(endpoint,{headers,signal:AbortSignal.timeout(18000)});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw Object.assign(new Error("Catalogue HTTP "+res.status),{status:res.status});
 return Array.isArray(data.data)?data.data:Array.isArray(data.models)?data.models:[];
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Unauthorized"},401);
 let internalCall=token===service;
 if(!internalCall){
  const {data:dispatchSecret,error:dispatchError}=await admin.rpc("read_vault_secret",{p_secret_id:"ab51afaf-2692-4e47-ac85-60de2e9dad45"});
  internalCall=!dispatchError&&typeof dispatchSecret==="string"&&dispatchSecret.length>=32&&token===dispatchSecret;
 }
 let user:any=null;
 if(!internalCall){
  const client=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const auth=await client.auth.getUser(token);user=auth.data.user;
  if(auth.error||!user)return json({error:"Unauthorized"},401);
 }
 const body=await req.json().catch(()=>({})),wid=String(body.workspaceId??"");if(!wid)return json({error:"workspaceId required"},400);
 let workspaceOwnerId:string|null=null;
 if(internalCall){
  const {data:workspace,error}=await admin.from("workspaces").select("id,owner_id").eq("id",wid).maybeSingle();
  if(error||!workspace)return json({error:"Workspace not found"},404);
  workspaceOwnerId=String(workspace.owner_id??"");
 }else{
  const [ws,mem]=await Promise.all([
   admin.from("workspaces").select("id").eq("id",wid).eq("owner_id",user.id).maybeSingle(),
   admin.from("workspace_members").select("role").eq("workspace_id",wid).eq("user_id",user.id).not("accepted_at","is",null).limit(1)
  ]);
  if(ws.error||mem.error)return json({error:"Workspace access lookup failed"},500);
  if(!ws.data&&!["owner","admin","editor"].includes(String(mem.data?.[0]?.role)))return json({error:"Workspace owner/admin required"},403);
 }
 const results:any[]=[];
 for(const provider of Object.keys(configs)){
  const c=configs[provider];
  try{
   const syncOwnerId=internalCall?String(workspaceOwnerId??""):user.id;
   if(!syncOwnerId)throw new Error("Workspace provider owner could not be resolved");
   const {data:existing,error:existingError}=await admin.from("model_providers").select("id,credential_secret_id,default_model,base_url,enabled,owner_user_id,sharing_scope").eq("workspace_id",wid).eq("provider",provider).eq("owner_user_id",syncOwnerId).maybeSingle();
   if(existingError)throw new Error("Provider registry lookup failed");
   if(internalCall&&existing&&existing.sharing_scope!=="workspace"){results.push({provider,status:"private_credential_not_shared"});continue;}
   let key:string|null=null,secretId=existing?.credential_secret_id??null,sourceName="vault";
   if(secretId){const read=await admin.rpc("read_vault_secret",{p_secret_id:secretId});if(!read.error&&typeof read.data==="string"&&read.data.length>=12)key=read.data;}
   if(!key&&internalCall){
    const env=envCredential(provider);
    if(env){
     key=env.key;sourceName="edge_environment";
     const stored=await admin.rpc("store_provider_secret",{p_secret:key,p_name:"autonomiq_"+wid+"_"+provider+"_env",p_description:"AUTONOMIQ "+provider+" environment credential"});
     if(stored.error||!stored.data)throw new Error("Vault write failed: "+String(stored.error?.code??"NO_ID")+" "+String(stored.error?.message??"no secret id").slice(0,160));
     secretId=stored.data;
    }
   }
   if(!key||!secretId){results.push({provider,status:"credential_not_detected"});continue;}
   const {data:providerRow,error:upsertError}=await admin.from("model_providers").upsert({
    workspace_id:wid,provider,owner_user_id:syncOwnerId,sharing_scope:internalCall?"workspace":(existing?.sharing_scope??"private"),display_name:c.name,base_url:c.base,credential_secret_id:secretId,enabled:true,
    default_model:existing?.default_model??null,created_by:existing?.owner_user_id??user?.id??syncOwnerId,
    configuration:{adapter:c.kind,credential_source:sourceName,credential_validated:true,last_catalogue_sync_at:new Date().toISOString()}
   },{onConflict:"workspace_id,provider,owner_user_id"}).select("id").single();
   if(upsertError||!providerRow)throw new Error("Provider registry upsert failed");
   const raw=await getCatalogue(provider,key);
   const rows=modelRows(provider,providerRow.id,wid,raw);
   for(let i=0;i<rows.length;i+=100){
    const {error}=await admin.from("provider_models").upsert(rows.slice(i,i+100),{onConflict:"provider_id,model_id"});
    if(error)throw new Error("Model catalogue upsert failed");
   }
   const {error:catalogueMetaError}=await admin.from("model_providers").update({configuration:{adapter:c.kind,credential_source:sourceName,credential_validated:true,last_catalogue_sync_at:new Date().toISOString(),catalogue_count:rows.length}}).eq("id",providerRow.id).eq("workspace_id",wid);
   if(catalogueMetaError)throw new Error("Provider catalogue metadata update failed");
   const {data:previousHealth,error:previousHealthError}=await admin.from("provider_health").select("status,consecutive_failures,last_error_code,cooldown_until,last_latency_ms,metadata").eq("workspace_id",wid).eq("provider_id",providerRow.id).maybeSingle();
   if(previousHealthError)throw new Error("Provider health lookup failed");
   const preserveDegraded=previousHealth?.status==="degraded"||previousHealth?.status==="down";
   const checkedAt=new Date().toISOString();
   const {error:healthError}=await admin.from("provider_health").upsert({
    workspace_id:wid,provider_id:providerRow.id,status:preserveDegraded?previousHealth.status:"healthy",
    consecutive_failures:preserveDegraded?previousHealth.consecutive_failures:0,
    last_error_code:preserveDegraded?previousHealth.last_error_code:null,
    cooldown_until:preserveDegraded?previousHealth.cooldown_until:null,
    last_latency_ms:previousHealth?.last_latency_ms??null,last_checked_at:checkedAt,
    metadata:{...(previousHealth?.metadata||{}),catalogue_models:rows.length,last_catalogue_sync_at:checkedAt}
   },{onConflict:"provider_id"});
   if(healthError)throw new Error("Provider health update failed");
   results.push({provider,status:"synced",models:rows.length,credentialSource:sourceName});
  }catch(e){results.push({provider,status:"failed",error:String(e).slice(0,180)});}
 }
 return json({ok:results.every(x=>x.status==="synced"||x.status==="credential_not_detected"),workspaceId:wid,results});
});