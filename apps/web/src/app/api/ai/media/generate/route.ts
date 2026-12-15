import { randomUUID } from "node:crypto";
import { getRequestContext, jsonError } from "@/lib/supabase/request-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
const MAX_PROMPT=4000;
const safeName=(s:string)=>s.replace(/[^a-zA-Z0-9-_]+/g,"-").replace(/^-+|-+$/g,"").slice(0,70)||"autonomiq-media";
export async function POST(req:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const body=await req.json().catch(()=>null),kind=body?.kind,prompt=typeof body?.prompt==="string"?body.prompt.trim():"";
 if(!["image","video"].includes(kind)||!prompt||prompt.length>MAX_PROMPT)return jsonError("Choose image or video and provide a prompt up to 4,000 characters.",400);
 const provider=kind==="image"?"openai":"replicate";
 const key=kind==="image"?process.env.OPENAI_API_KEY:process.env.REPLICATE_API_TOKEN;
 if(!key)return Response.json({error:{code:"PROVIDER_KEY_REQUIRED",message:`${kind==="image"?"OpenAI API key (OPENAI_API_KEY)":"Replicate API token (REPLICATE_API_TOKEN)"} is not configured. Add it through the secure provider connection flow before generating media.`},requiredProvider:provider,requiredCredential:kind==="image"?"OpenAI API key":"Replicate API token",setupUrl:"/integrations"},{status:424,headers:{"Cache-Control":"no-store"}});
 const id=randomUUID(),title=safeName(typeof body.title==="string"?body.title:"autonomiq-"+kind);
 if(kind==="image"){
  const response=await fetch("https://api.openai.com/v1/images/generations",{method:"POST",headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json"},body:JSON.stringify({model:process.env.OPENAI_IMAGE_MODEL||"gpt-image-1",prompt,size:"1024x1024",quality:"medium",n:1,output_format:"png"}),signal:AbortSignal.timeout(120000)}).catch(()=>null);
  if(!response)return jsonError("Image provider timed out. Retry or check provider availability.",504);
  const result=await response.json().catch(()=>({}));if(!response.ok)return Response.json({error:{code:"IMAGE_PROVIDER_FAILED",message:String(result?.error?.message||"Image generation failed").slice(0,300)}},{status:response.status});
  const b64=result.data?.[0]?.b64_json;if(!b64)return jsonError("Image provider returned no image data.",502);
  const bytes=Buffer.from(b64,"base64");if(bytes.length>20*1024*1024)return jsonError("Generated image exceeds the 20 MB artifact limit.",413);
  const path=`${workspaceId}/artifacts/${user.id}/${id}-${title}.png`;
  const {error:uploadError}=await supabase.storage.from("autonomiq-artifacts").upload(path,bytes,{contentType:"image/png",upsert:false});
  if(uploadError)return jsonError("Image was generated but private storage upload failed. Check the artifact migration and bucket policies.",503);
  const {data:record,error:recordError}=await supabase.from("workspace_artifacts").insert({id,workspace_id:workspaceId,created_by:user.id,kind:"generated",file_name:title+".png",mime_type:"image/png",storage_path:path,byte_size:bytes.length,status:"ready",provider:"openai",metadata:{prompt,model:process.env.OPENAI_IMAGE_MODEL||"gpt-image-1"}}).select("id,file_name,mime_type,byte_size,status,created_at").single();
  if(recordError){await supabase.storage.from("autonomiq-artifacts").remove([path]);return jsonError("Generated image could not be registered in artifact history.",500);}
  const {data:signed}=await supabase.storage.from("autonomiq-artifacts").createSignedUrl(path,3600);
  return Response.json({artifact:record,previewUrl:signed?.signedUrl||null},{status:201,headers:{"Cache-Control":"no-store"}});
 }
 const version=process.env.REPLICATE_VIDEO_MODEL_VERSION;
 if(!version)return Response.json({error:{code:"VIDEO_MODEL_REQUIRED",message:"Configure REPLICATE_VIDEO_MODEL_VERSION with the selected, approved Replicate video model version."},requiredProvider:"replicate",requiredCredential:"Replicate API token and video model version",setupUrl:"/integrations"},{status:424});
 const response=await fetch("https://api.replicate.com/v1/predictions",{method:"POST",headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json","Prefer":"wait=1"},body:JSON.stringify({version,input:{prompt}}),signal:AbortSignal.timeout(120000)}).catch(()=>null);
 if(!response)return jsonError("Video provider timed out while creating the generation job.",504);
 const result=await response.json().catch(()=>({}));if(!response.ok)return Response.json({error:{code:"VIDEO_PROVIDER_FAILED",message:String(result?.detail||result?.title||"Video generation failed").slice(0,300)}},{status:response.status});
 const {data:record,error:recordError}=await supabase.from("workspace_artifacts").insert({id,workspace_id:workspaceId,created_by:user.id,kind:"video",file_name:title+".mp4",mime_type:"video/mp4",status:result.status==="succeeded"?"processing":"processing",provider:"replicate",provider_job_id:result.id,metadata:{prompt,modelVersion:version,providerStatus:result.status}}).select("id,file_name,status,provider_job_id,created_at").single();
 if(recordError)return jsonError("Video job was created but could not be registered for tracking.",500);
 return Response.json({artifact:record,prediction:{id:result.id,status:result.status},message:"Video generation queued. Poll the artifact status endpoint for completion."},{status:202,headers:{"Cache-Control":"no-store"}});
}
