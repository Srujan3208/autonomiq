import { randomUUID } from "node:crypto";
import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BYTES = 50 * 1024 * 1024;
const allowed = new Set([
 "image/jpeg","image/png","image/webp","image/gif","image/avif",
 "video/mp4","video/webm","video/quicktime",
 "application/pdf","application/vnd.openxmlformats-officedocument.wordprocessingml.document",
 "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
 "application/vnd.openxmlformats-officedocument.presentationml.presentation",
 "text/plain","text/csv","application/json"
]);
const safeName=(value:string)=>value.normalize("NFKC").replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^[-.]+/,"").slice(0,120)||"upload";
export async function POST(request:Request) {
 const {supabase,user,workspaceId}=await getRequestContext();
 if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const form=await request.formData().catch(()=>null);
 const file=form?.get("file");
 if(!(file instanceof File))return jsonError("Attach a file using the file field.",400);
 if(file.size<1||file.size>MAX_BYTES)return jsonError("Files must be between 1 byte and 50 MB.",413);
 if(!allowed.has(file.type))return jsonError("This file type is not supported. Upload an image, video, PDF, DOCX, XLSX, PPTX, CSV, TXT or JSON file.",415);
 const fileName=safeName(file.name);
 const kind=file.type.startsWith("video/")?"video":"upload";
 const path=workspaceId+"/artifacts/"+user.id+"/"+randomUUID()+"-"+fileName;
 const {error:uploadError}=await supabase.storage.from("autonomiq-artifacts").upload(path,file,{contentType:file.type,upsert:false});
 if(uploadError)return jsonError("Secure upload failed. Apply the AUTONOMIQ artifact storage migration and retry.",503);
 const {data:record,error:recordError}=await supabase.from("workspace_artifacts").insert({
  workspace_id:workspaceId,created_by:user.id,kind,file_name:fileName,mime_type:file.type,
  storage_path:path,byte_size:file.size,status:"ready",metadata:{uploaded:true}
 }).select("id,file_name,mime_type,byte_size,status,created_at").single();
 if(recordError){await supabase.storage.from("autonomiq-artifacts").remove([path]);return jsonError("Upload was stored but its artifact record could not be created.",500);}
 const {data:signed,error:signedError}=await supabase.storage.from("autonomiq-artifacts").createSignedUrl(path,3600);
 if(signedError)return jsonError("Upload succeeded, but a preview link could not be created.",500);
 return Response.json({artifact:record,previewUrl:signed.signedUrl},{status:201,headers:{"Cache-Control":"no-store"}});
}
