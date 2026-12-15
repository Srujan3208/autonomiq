import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2";
import PptxGenJS from "npm:pptxgenjs@3.12.0";
const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={"Access-Control-Allow-Origin":Deno.env.get("APP_ORIGIN")??"https://autonomiq-nu.vercel.app","Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
async function authenticate(req:Request){const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");if(!token)return null;const client=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});const {data:{user},error}=await client.auth.getUser(token);return error||!user?null:user;}
async function workspaceAccess(workspaceId:string,userId:string){const {data:ws,error}=await admin.from("workspaces").select("id,owner_id").eq("id",workspaceId).maybeSingle();if(error||!ws)return false;if(ws.owner_id===userId)return true;const {data:member,error:me}=await admin.from("workspace_members").select("role").eq("workspace_id",workspaceId).eq("user_id",userId).not("accepted_at","is",null).maybeSingle();return !me&&["owner","admin","editor","member","viewer"].includes(String(member?.role));}
async function providerKey(workspaceId:string,userId:string,provider:string){const {data:row,error}=await admin.from("model_providers").select("credential_secret_id,owner_user_id,sharing_scope,enabled").eq("workspace_id",workspaceId).eq("provider",provider).eq("enabled",true).or("owner_user_id.eq."+userId+",sharing_scope.eq.workspace").order("created_at",{ascending:false}).limit(1).maybeSingle();if(error||!row?.credential_secret_id)return null;const {data:secret,error:secretError}=await admin.rpc("read_vault_secret",{p_secret_id:row.credential_secret_id});return secretError||typeof secret!=="string"?null:secret;}
const id=()=>crypto.randomUUID();
async function saveArtifact(workspaceId:string,userId:string,kind:string,fileName:string,mime:string,bytes:Uint8Array,provider:string,metadata:Record<string,unknown>,sourceUrl?:string){const artifactId=id(),path=workspaceId+"/artifacts/"+userId+"/"+artifactId+"-"+fileName;const {error:uploadError}=await admin.storage.from("autonomiq-artifacts").upload(path,bytes,{contentType:mime,upsert:false});if(uploadError)throw new Error("Generated media could not be saved to private workspace storage.");const {data,error}=await admin.from("workspace_artifacts").insert({id:artifactId,workspace_id:workspaceId,created_by:userId,kind,file_name:fileName,mime_type:mime,storage_path:path,byte_size:bytes.length,status:"ready",provider,source_url:sourceUrl??null,metadata}).select("id,file_name,mime_type,byte_size,status,source_url,created_at").single();if(error){await admin.storage.from("autonomiq-artifacts").remove([path]);throw new Error("Generated media could not be added to artifact history.");}const {data:signed}=await admin.storage.from("autonomiq-artifacts").createSignedUrl(path,3600);return {...data,downloadUrl:signed?.signedUrl??null};}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"POST required"},405);
 const user=await authenticate(req);if(!user)return json({error:"Unauthorized"},401);
 const body=await req.json().catch(()=>({})),workspaceId=String(body.workspaceId??""),action=String(body.action??"");
 if(!workspaceId||!await workspaceAccess(workspaceId,user.id))return json({error:"Workspace access denied"},403);
 const rateLimit=action==="video_status"?30:action==="search_images"?20:8;
 const {data:rate,error:rateError}=await admin.rpc("consume_media_studio_rate_limit",{p_workspace_id:workspaceId,p_user_id:user.id,p_action:action,p_limit:rateLimit,p_window_seconds:60});
 if(rateError||!rate?.allowed)return json({error:{code:"RATE_LIMITED",message:"Media Studio request limit reached. Wait briefly and retry.",retryAt:rate?.reset_at??null}},429);
 if(action==="generate_image"){
  const prompt=String(body.prompt??"").trim();if(!prompt||prompt.length>4000)return json({error:"Image prompt must contain 1–4,000 characters"},400);
  const key=await providerKey(workspaceId,user.id,"openai");if(!key)return json({error:{code:"PROVIDER_KEY_REQUIRED",message:"OpenAI API key is required. Open Integrations → Model Providers → OpenAI and add your API key securely."},requiredProvider:"openai",requiredCredential:"OpenAI API key",setupUrl:"/integrations"},424);
  const r=await fetch("https://api.openai.com/v1/images/generations",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model:Deno.env.get("OPENAI_IMAGE_MODEL")??"gpt-image-1",prompt,size:"1024x1024",quality:"medium",n:1,output_format:"png"}),signal:AbortSignal.timeout(120000)}).catch(()=>null);
  if(!r)return json({error:"Image provider timed out. Retry later."},504);const d=await r.json().catch(()=>({}));if(!r.ok)return json({error:{code:"IMAGE_PROVIDER_FAILED",message:String(d?.error?.message??"Image generation failed").slice(0,300)}},r.status);
  const encoded=d.data?.[0]?.b64_json;if(!encoded)return json({error:"Image provider returned no image bytes"},502);
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));if(bytes.length>20*1024*1024)return json({error:"Generated image exceeds 20 MB"},413);
  const name=String(body.title??"autonomiq-image").replace(/[^a-zA-Z0-9-_]+/g,"-").slice(0,70)||"autonomiq-image";
  try{return json({artifact:await saveArtifact(workspaceId,user.id,"generated",name+".png","image/png",bytes,"openai",{prompt,model:Deno.env.get("OPENAI_IMAGE_MODEL")??"gpt-image-1"})},201);}catch(e){return json({error:e instanceof Error?e.message:"Artifact storage failed"},503);}
 }
 if(action==="edit_image"){
  const prompt=String(body.prompt??"").trim(),artifactId=String(body.artifactId??"");
  if(!prompt||prompt.length>4000||!artifactId)return json({error:"Image edit requires a source image and an edit prompt up to 4,000 characters."},400);
  const key=await providerKey(workspaceId,user.id,"openai");if(!key)return json({error:{code:"PROVIDER_KEY_REQUIRED",message:"OpenAI API key is required. Open Integrations → Model Providers → OpenAI and add your API key securely."},requiredProvider:"openai",requiredCredential:"OpenAI API key",setupUrl:"/integrations"},424);
  const {data:source,error:sourceError}=await admin.from("workspace_artifacts").select("storage_path,file_name,mime_type,status").eq("id",artifactId).eq("workspace_id",workspaceId).maybeSingle();
  if(sourceError||!source||source.status!=="ready"||!source.storage_path||!String(source.mime_type).startsWith("image/"))return json({error:"Select a ready image uploaded to this workspace."},404);
  const {data:file,error:downloadError}=await admin.storage.from("autonomiq-artifacts").download(source.storage_path);if(downloadError||!file)return json({error:"Could not read the source image."},503);
  const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.length>15*1024*1024)return json({error:"Source image exceeds the 15 MB editing limit."},413);
  const ext=source.mime_type==="image/jpeg"?"jpg":source.mime_type==="image/webp"?"webp":source.mime_type==="image/png"?"png":"png";
  const form=new FormData();form.set("model",Deno.env.get("OPENAI_IMAGE_MODEL")??"gpt-image-1");form.set("prompt",prompt);form.set("image",new Blob([bytes],{type:source.mime_type}),"reference."+ext);form.set("size","1024x1024");form.set("quality","medium");form.set("n","1");form.set("output_format","png");
  const r=await fetch("https://api.openai.com/v1/images/edits",{method:"POST",headers:{Authorization:"Bearer "+key},body:form,signal:AbortSignal.timeout(120000)}).catch(()=>null);
  if(!r)return json({error:"Image editing provider timed out."},504);const d=await r.json().catch(()=>({}));if(!r.ok)return json({error:{code:"IMAGE_EDIT_FAILED",message:String(d?.error?.message??"Image editing failed").slice(0,300)}},r.status);
  const encoded=d.data?.[0]?.b64_json;if(!encoded)return json({error:"Image editing provider returned no image data."},502);
  const output=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0));const name=String(body.title??"autonomiq-edited-image").replace(/[^a-zA-Z0-9-_]+/g,"-").slice(0,70)||"autonomiq-edited-image";
  try{return json({artifact:await saveArtifact(workspaceId,user.id,"generated",name+".png","image/png",output,"openai",{prompt,sourceArtifactId:artifactId,operation:"image_edit",model:Deno.env.get("OPENAI_IMAGE_MODEL")??"gpt-image-1"})},201);}catch(e){return json({error:e instanceof Error?e.message:"Edited image storage failed"},503);}
 }
 if(action==="generate_video"){
  const prompt=String(body.prompt??"").trim();if(!prompt||prompt.length>4000)return json({error:"Video prompt must contain 1–4,000 characters"},400);
  const key=await providerKey(workspaceId,user.id,"replicate");if(!key)return json({error:{code:"PROVIDER_KEY_REQUIRED",message:"Replicate API token is required. Open Integrations → Model Providers → Replicate and add your API token securely."},requiredProvider:"replicate",requiredCredential:"Replicate API token",setupUrl:"/integrations"},424);
  const version=Deno.env.get("REPLICATE_VIDEO_MODEL_VERSION");if(!version)return json({error:{code:"VIDEO_MODEL_REQUIRED",message:"Set REPLICATE_VIDEO_MODEL_VERSION to the approved Replicate model version in the server environment."},requiredCredential:"Replicate video model version"},424);
  const r=await fetch("https://api.replicate.com/v1/predictions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Prefer":"wait=1"},body:JSON.stringify({version,input:{prompt}}),signal:AbortSignal.timeout(120000)}).catch(()=>null);
  if(!r)return json({error:"Video provider request timed out"},504);const d=await r.json().catch(()=>({}));if(!r.ok)return json({error:{code:"VIDEO_PROVIDER_FAILED",message:String(d?.detail??d?.title??"Video generation failed").slice(0,300)}},r.status);
  const artifactId=id(),name=String(body.title??"autonomiq-video").replace(/[^a-zA-Z0-9-_]+/g,"-").slice(0,70)||"autonomiq-video";
  const {data:artifact,error}=await admin.from("workspace_artifacts").insert({id:artifactId,workspace_id:workspaceId,created_by:user.id,kind:"video",file_name:name+".mp4",mime_type:"video/mp4",status:"processing",provider:"replicate",provider_job_id:d.id,metadata:{prompt,modelVersion:version,providerStatus:d.status}}).select("id,file_name,status,provider_job_id,created_at").single();
  if(error)return json({error:"Video job started but could not be registered in history"},500);
  return json({artifact,prediction:{id:d.id,status:d.status}},202);
 }
 if(action==="analyze_video"){
  const artifactId=String(body.artifactId??""),prompt=String(body.prompt??"Summarize this video, identify key scenes, spoken content and important events.").slice(0,2000);
  const key=await providerKey(workspaceId,user.id,"replicate");if(!key)return json({error:{code:"PROVIDER_KEY_REQUIRED",message:"Replicate API token is required. Open Integrations → Model Providers → Replicate and add your API token securely."},requiredProvider:"replicate",requiredCredential:"Replicate API token",setupUrl:"/integrations"},424);
  const version=Deno.env.get("REPLICATE_VIDEO_ANALYSIS_MODEL_VERSION");if(!version)return json({error:{code:"VIDEO_ANALYSIS_MODEL_REQUIRED",message:"Configure REPLICATE_VIDEO_ANALYSIS_MODEL_VERSION with a Replicate model that accepts a video URL and returns text analysis."},requiredCredential:"Replicate video analysis model version"},424);
  const {data:source,error:sourceError}=await admin.from("workspace_artifacts").select("id,file_name,mime_type,storage_path,status").eq("id",artifactId).eq("workspace_id",workspaceId).maybeSingle();
  if(sourceError||!source||source.status!=="ready"||!source.storage_path||!String(source.mime_type).startsWith("video/"))return json({error:"Select a ready video uploaded to this workspace."},404);
  const {data:signed,error:signedError}=await admin.storage.from("autonomiq-artifacts").createSignedUrl(source.storage_path,3600);if(signedError||!signed?.signedUrl)return json({error:"Could not create a private video reference URL."},503);
  const r=await fetch("https://api.replicate.com/v1/predictions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Prefer":"wait=1"},body:JSON.stringify({version,input:{video:signed.signedUrl,prompt}}),signal:AbortSignal.timeout(120000)}).catch(()=>null);
  if(!r)return json({error:"Video analysis provider timed out."},504);const d=await r.json().catch(()=>({}));if(!r.ok)return json({error:{code:"VIDEO_ANALYSIS_FAILED",message:String(d?.detail??d?.title??"Video analysis failed").slice(0,300)}},r.status);
  const id=crypto.randomUUID();const {data:record,error}=await admin.from("workspace_artifacts").insert({id,workspace_id:workspaceId,created_by:user.id,kind:"video",file_name:source.file_name+" analysis",mime_type:"application/json",status:"processing",provider:"replicate",provider_job_id:d.id,metadata:{operation:"video_analysis",sourceArtifactId:artifactId,modelVersion:version,prompt,providerStatus:d.status}}).select("id,file_name,status,provider_job_id,created_at").single();
  if(error)return json({error:"Video analysis job started but could not be registered."},500);
  if(d.status==="succeeded"){const analysis=typeof d.output==="string"?d.output:JSON.stringify(d.output??{});const {data:updated}=await admin.from("workspace_artifacts").update({status:"ready",metadata:{operation:"video_analysis",sourceArtifactId:artifactId,modelVersion:version,prompt,analysis:analysis.slice(0,60000),providerStatus:"succeeded"}}).eq("id",id).select("id,file_name,status,metadata").single();return json({artifact:updated},201);}
  return json({artifact:record,message:"Video analysis queued. Check the job status for its transcript and scene summary."},202);
 }
 if(action==="video_status"){
  const artifactId=String(body.artifactId??"");if(!artifactId)return json({error:"artifactId required"},400);
  const {data:a,error}=await admin.from("workspace_artifacts").select("*").eq("id",artifactId).eq("workspace_id",workspaceId).eq("created_by",user.id).maybeSingle();if(error||!a)return json({error:"Artifact not found"},404);
  if(a.provider==="replicate"&&a.provider_job_id&&a.status==="processing"){   if(a.metadata?.operation==="video_analysis"){
    const key=await providerKey(workspaceId,user.id,"replicate");if(!key)return json({error:{code:"PROVIDER_KEY_REQUIRED",message:"Replicate API token is required. Connect it in Integrations."},requiredProvider:"replicate"},424);
    const r=await fetch("https://api.replicate.com/v1/predictions/"+encodeURIComponent(a.provider_job_id),{headers:{Authorization:"Bearer "+key},signal:AbortSignal.timeout(20000)}).catch(()=>null);if(!r)return json({error:"Could not reach video analysis status endpoint"},504);const d=await r.json().catch(()=>({}));if(!r.ok)return json({error:"Video analysis status lookup failed"},r.status);
    if(d.status==="succeeded"){const analysis=typeof d.output==="string"?d.output:JSON.stringify(d.output??{});await admin.from("workspace_artifacts").update({status:"ready",metadata:{...a.metadata,providerStatus:"succeeded",analysis:analysis.slice(0,60000)}}).eq("id",a.id).eq("workspace_id",workspaceId);}
    else if(["failed","canceled"].includes(d.status)){await admin.from("workspace_artifacts").update({status:"failed",error_message:String(d.error??"Video analysis failed").slice(0,500),metadata:{...a.metadata,providerStatus:d.status}}).eq("id",a.id).eq("workspace_id",workspaceId);}
    const {data:updated}=await admin.from("workspace_artifacts").select("id,file_name,mime_type,status,error_message,metadata,created_at").eq("id",a.id).eq("workspace_id",workspaceId).single();return json({artifact:updated});
   }

   const key=await providerKey(workspaceId,user.id,"replicate");if(!key)return json({error:{code:"PROVIDER_KEY_REQUIRED",message:"Replicate API token is required. Connect it in Integrations."},requiredProvider:"replicate"},424);
   const r=await fetch("https://api.replicate.com/v1/predictions/"+encodeURIComponent(a.provider_job_id),{headers:{Authorization:"Bearer "+key},signal:AbortSignal.timeout(20000)}).catch(()=>null);if(!r)return json({error:"Could not reach video status endpoint"},504);const d=await r.json().catch(()=>({}));if(!r.ok)return json({error:"Video status lookup failed"},r.status);
   if(d.status==="succeeded"){
    const output=Array.isArray(d.output)?d.output[0]:d.output;
    if(typeof output==="string"){const file=await fetch(output,{signal:AbortSignal.timeout(60000)}).catch(()=>null);if(file?.ok){const size=Number(file.headers.get("content-length")||0);if(size>50*1024*1024)return json({error:"Generated video exceeds 50 MB"},413);const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.length<=50*1024*1024){const path=workspaceId+"/artifacts/"+user.id+"/"+a.id+"-video.mp4";const {error:up}=await admin.storage.from("autonomiq-artifacts").upload(path,bytes,{contentType:"video/mp4",upsert:false});if(!up){await admin.from("workspace_artifacts").update({storage_path:path,byte_size:bytes.length,status:"ready",metadata:{...a.metadata,providerStatus:"succeeded"}}).eq("id",a.id).eq("workspace_id",workspaceId);}}}}
   }else if(["failed","canceled"].includes(d.status)){await admin.from("workspace_artifacts").update({status:"failed",error_message:String(d.error??"Video generation failed").slice(0,500),metadata:{...a.metadata,providerStatus:d.status}}).eq("id",a.id).eq("workspace_id",workspaceId);}
  }
  const {data:updated}=await admin.from("workspace_artifacts").select("id,file_name,mime_type,status,error_message,created_at,storage_path").eq("id",artifactId).eq("workspace_id",workspaceId).single();let downloadUrl:string|null=null;if(updated?.storage_path){const {data:signed}=await admin.storage.from("autonomiq-artifacts").createSignedUrl(updated.storage_path,3600);downloadUrl=signed?.signedUrl??null;}return json({artifact:updated?{...updated,storage_path:undefined}:a,downloadUrl});
 }
 if(action==="generate_pptx"){
  const title=String(body.title??"AUTONOMIQ presentation").slice(0,140);
  const slides=Array.isArray(body.slides)?body.slides:[];
  if(!slides.length||slides.length>100||slides.some((s:any)=>!s||typeof s!=="object"||String(s.title??"").length>200))return json({error:"Provide 1–100 valid slide objects."},400);
  const Constructor=PptxGenJS as unknown as {new():any};const pptx=new Constructor();pptx.layout="LAYOUT_WIDE";pptx.author="AUTONOMIQ";pptx.subject="AI-generated presentation";pptx.title=title;
  for(const item of slides){const slide=pptx.addSlide();slide.background={color:"F7F8FC"};slide.addText(String(item.title??"AUTONOMIQ").slice(0,200),{x:0.6,y:0.45,w:12,h:0.8,fontSize:28,bold:true,color:"283BFF",margin:0.05});const lines=Array.isArray(item.body)?item.body:[String(item.body??"")];slide.addText(lines.map((v:any)=>String(v).slice(0,1200)).join("\\n"),{x:0.8,y:1.55,w:11.5,h:5.2,fontSize:17,color:"202B3D",breakLine:false,bullet:{indent:16},paraSpaceAfterPt:8,margin:0.08});slide.addText("AUTONOMIQ  ·  AI GENERATED",{x:0.7,y:7.05,w:11.8,h:0.2,fontSize:8,color:"8993AD",charSpacing:1});}
  const buffer=await pptx.write({outputType:"uint8array"} as any);const bytes=new Uint8Array(buffer as ArrayBuffer);if(bytes.length>20*1024*1024)return json({error:"Presentation exceeds 20 MB."},413);
  const name=String(body.fileName??"autonomiq-presentation").replace(/[^a-zA-Z0-9-_]+/g,"-").slice(0,70)||"autonomiq-presentation";
  try{return json({artifact:await saveArtifact(workspaceId,user.id,"generated",name+".pptx","application/vnd.openxmlformats-officedocument.presentationml.presentation",bytes,"autonomiq",{title,slides:slides.length,format:"pptx"})},201);}catch(e){return json({error:e instanceof Error?e.message:"Presentation storage failed"},503);}
 }
 if(action==="search_images"){
  const q=String(body.query??"").trim();if(q.length<2||q.length>300)return json({error:"Image search query must contain 2–300 characters"},400);
  const key=await providerKey(workspaceId,user.id,"brave");if(!key)return json({error:{code:"PROVIDER_KEY_REQUIRED",message:"Brave Search API key is required. Open Integrations → Model Providers → Brave Search and add your API key securely."},requiredProvider:"brave",requiredCredential:"Brave Search API key",setupUrl:"/integrations"},424);
  const r=await fetch("https://api.search.brave.com/res/v1/images/search?q="+encodeURIComponent(q)+"&count=20&safesearch=strict",{headers:{"X-Subscription-Token":key,Accept:"application/json"},signal:AbortSignal.timeout(20000)}).catch(()=>null);if(!r)return json({error:"Image search timed out"},504);const d=await r.json().catch(()=>({}));if(!r.ok)return json({error:"Brave Image Search failed"},r.status);
  const results=(d.results??[]).slice(0,20).map((x:any)=>({title:String(x.title??"Web image").slice(0,180),imageUrl:x.properties?.url??x.thumbnail?.src??null,thumbnailUrl:x.thumbnail?.src??null,sourceUrl:x.url??null,sourceDomain:x.meta_url?.hostname??null,width:x.properties?.width??null,height:x.properties?.height??null})).filter((x:any)=>x.imageUrl&&x.sourceUrl);
  return json({query:q,results});
 }
 return json({error:"Unsupported media studio action"},400);
});
