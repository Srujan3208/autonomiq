import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={"Access-Control-Allow-Origin":Deno.env.get("APP_ORIGIN")??"*","Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const presets:Record<string,{name:string;url:string}>={openrouter:{name:"OpenRouter",url:"https://openrouter.ai/api/v1"},groq:{name:"Groq",url:"https://api.groq.com/openai/v1"},gemini:{name:"Google Gemini",url:"https://generativelanguage.googleapis.com/v1beta"},nvidia:{name:"NVIDIA NIM",url:"https://integrate.api.nvidia.com/v1"},coarena:{name:"Coarena",url:"https://coarena.ai/api/v1"},openai:{name:"OpenAI",url:"https://api.openai.com/v1"},xai:{name:"xAI",url:"https://api.x.ai/v1"},deepseek:{name:"DeepSeek",url:"https://api.deepseek.com"},mistral:{name:"Mistral AI",url:"https://api.mistral.ai/v1"},together:{name:"Together AI",url:"https://api.together.xyz/v1"},fireworks:{name:"Fireworks AI",url:"https://api.fireworks.ai/inference/v1"},cerebras:{name:"Cerebras",url:"https://api.cerebras.ai/v1"},sambanova:{name:"SambaNova",url:"https://api.sambanova.ai/v1"},cohere:{name:"Cohere",url:"https://api.cohere.com/compatibility/v1"},deepinfra:{name:"DeepInfra",url:"https://api.deepinfra.com/v1/openai"},qwen:{name:"Qwen / DashScope",url:"https://dashscope-intl.aliyuncs.com/compatible-mode/v1"},moonshot:{name:"Moonshot AI",url:"https://api.moonshot.ai/v1"},replicate:{name:"Replicate",url:"https://api.replicate.com/v1"},brave:{name:"Brave Search",url:"https://api.search.brave.com/res/v1"}};
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Unauthorized"},401);
 const client=createClient(url,anon,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error}=await client.auth.getUser(token);if(error||!user)return json({error:"Unauthorized"},401);
 const b=await req.json().catch(()=>({})),provider=String(b.provider??"").toLowerCase(),apiKey=String(b.apiKey??""),workspaceId=String(b.workspaceId??"");
 if(!presets[provider]||apiKey.length<12||apiKey.length>512||!workspaceId)return json({error:"Valid provider, API key and workspaceId are required"},400);
 if(provider==="coarena"&&b.coarenaConsent!==true)return json({error:"Review and acknowledge Coarena data-use terms before connecting this provider."},400);
 const {data:ws}=await admin.from("workspaces").select("id").eq("id",workspaceId).eq("owner_id",user.id).maybeSingle();
 const {data:members}=await admin.from("workspace_members").select("role").eq("workspace_id",workspaceId).eq("user_id",user.id).not("accepted_at","is",null).limit(1);
 const role=members?.[0]?.role;if(!ws&&!["owner","admin","editor"].includes(String(role)))return json({error:"Workspace editor permission or above is required to add a private provider key"},403);
 const base=presets[provider].url;let modelList:any[]=[];
 try{
  if(provider==="brave"){
   const r=await fetch("https://api.search.brave.com/res/v1/images/search?q=AUTONOMIQ%20credential%20check&count=1&safesearch=strict",{headers:{"X-Subscription-Token":apiKey,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
   const d=await r.json().catch(()=>({}));
   if(!r.ok)return json({error:r.status===401||r.status===403?"Brave API key was rejected. Check that it is active and has Image Search access.":r.status===429?"Brave API quota or rate limit reached. Check your Brave plan.":"Brave Image Search validation failed.",providerStatus:r.status},400);
   if(!Array.isArray(d.results))return json({error:"Brave returned an unexpected image-search response."},502);
   modelList=d.results;
  }else{
   const endpoint=base+"/models";
   const headers:Record<string,string>=provider==="gemini"?{"x-goog-api-key":apiKey}:{Authorization:`Bearer ${apiKey}`};
   const r=await fetch(endpoint,{headers,signal:AbortSignal.timeout(12000)});
   const d=await r.json().catch(()=>({}));if(!r.ok)return json({error:"Provider credential validation failed",providerStatus:r.status},400);
   modelList=d.data??d.models??d.web?.results??[];
  }
 }catch{return json({error:"Could not reach provider for credential validation"},502);}
 const secretName=`autonomiq_${workspaceId}_${provider}_${crypto.randomUUID().slice(0,8)}`;
 const {data:secretId,error:secretError}=await admin.rpc("store_provider_secret",{p_secret:apiKey,p_name:secretName,p_description:`AUTONOMIQ ${provider} API credential for workspace ${workspaceId}`});
 if(secretError||!secretId)return json({error:"Secure Vault write failed",detail:secretError?.message},500);
 const {data:old}=await admin.from("model_providers").select("id,default_model").eq("workspace_id",workspaceId).eq("provider",provider).eq("owner_user_id",user.id).maybeSingle();
 const {data:row,error:upsertError}=await admin.from("model_providers").upsert({workspace_id:workspaceId,provider,owner_user_id:user.id,sharing_scope:"private",display_name:presets[provider].name,base_url:base,credential_secret_id:secretId,enabled:true,default_model:old?.default_model??null,configuration:{adapter:provider,credential_validated:true,validated_at:new Date().toISOString(),catalogue_count:modelList.length},created_by:user.id},{onConflict:"workspace_id,provider,owner_user_id"}).select("id,provider,display_name,enabled,base_url").single();
 if(upsertError)return json({error:"Provider record could not be saved",detail:upsertError.message},500);
 return json({ok:true,provider:row,validated:true,discoveredModelCount:modelList.length,secretStoredInVault:true});
});