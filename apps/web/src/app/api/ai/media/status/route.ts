import { getRequestContext,jsonError } from "@/lib/supabase/request-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(req:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const id=new URL(req.url).searchParams.get("id");if(!id)return jsonError("Artifact id is required.",400);
 const {data:artifact,error}=await supabase.from("workspace_artifacts").select("id,kind,file_name,mime_type,status,provider,provider_job_id,storage_path,metadata,error_message,created_at").eq("id",id).eq("workspace_id",workspaceId).maybeSingle();
 if(error||!artifact)return jsonError("Artifact not found.",404);
 let updated=artifact;
 if(artifact.provider==="replicate"&&artifact.provider_job_id&&artifact.status==="processing"){
  const token=process.env.REPLICATE_API_TOKEN;if(!token)return jsonError("Replicate API token is not configured.",424);
  const r=await fetch("https://api.replicate.com/v1/predictions/"+encodeURIComponent(artifact.provider_job_id),{headers:{Authorization:`Bearer ${token}`},cache:"no-store",signal:AbortSignal.timeout(15000)}).catch(()=>null);
  if(!r)return jsonError("Could not reach the video provider status service.",504);
  const result=await r.json().catch(()=>({}));if(!r.ok)return jsonError("Video provider status lookup failed.",r.status);
  if(result.status==="succeeded"){
   const output=Array.isArray(result.output)?result.output[0]:result.output;
   const outputUrl=typeof output==="string"?output:null;
   if(outputUrl){
    const file=await fetch(outputUrl,{signal:AbortSignal.timeout(60000)}).catch(()=>null);
    if(file?.ok){
     const bytes=Buffer.from(await file.arrayBuffer());
     if(bytes.length<=50*1024*1024){
      const path=artifact.storage_path||`${workspaceId}/artifacts/${user.id}/${artifact.id}-video.mp4`;
      const {error:up}=await supabase.storage.from("autonomiq-artifacts").upload(path,bytes,{contentType:"video/mp4",upsert:true});
      if(!up){const {data:row}=await supabase.from("workspace_artifacts").update({storage_path:path,byte_size:bytes.length,status:"ready",metadata:{...artifact.metadata,providerStatus:"succeeded"}}).eq("id",id).eq("workspace_id",workspaceId).select().single();if(row)updated=row;}
     }
    }
   }
  }else if(["failed","canceled"].includes(result.status)){
   const {data:row}=await supabase.from("workspace_artifacts").update({status:"failed",error_message:String(result.error||"Video generation failed").slice(0,500),metadata:{...artifact.metadata,providerStatus:result.status}}).eq("id",id).eq("workspace_id",workspaceId).select().single();if(row)updated=row;
  }
 }
 let downloadUrl:string|null=null;if(updated.storage_path){const {data:signed}=await supabase.storage.from("autonomiq-artifacts").createSignedUrl(updated.storage_path,3600);downloadUrl=signed?.signedUrl||null;}
 const {storage_path:_path,...safe}=updated;return Response.json({artifact:safe,downloadUrl},{headers:{"Cache-Control":"no-store"}});
}
