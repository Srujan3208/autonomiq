import { getRequestContext, jsonError } from "@/lib/supabase/request-context";
export async function GET(){
 const {supabase,user,workspaceId}=await getRequestContext();
 if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const {data,error}=await supabase.from("workspace_artifacts").select("id,kind,file_name,mime_type,byte_size,status,provider,source_url,metadata,error_message,created_at,storage_path").eq("workspace_id",workspaceId).order("created_at",{ascending:false}).limit(100);
 if(error)return jsonError("Could not load artifact history. Apply the AUTONOMIQ artifact migration first.",503);
 const artifacts=await Promise.all((data||[]).map(async item=>{
  let downloadUrl:string|null=null;
  if(item.storage_path){const {data:signed}=await supabase.storage.from("autonomiq-artifacts").createSignedUrl(item.storage_path,3600);downloadUrl=signed?.signedUrl||null;}
  const {storage_path:_path,...safe}=item;
  return {...safe,downloadUrl};
 }));
 return Response.json({artifacts},{headers:{"Cache-Control":"no-store"}});
}
