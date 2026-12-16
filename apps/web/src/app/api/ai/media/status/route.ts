import {getRequestContext,jsonError} from "@/lib/supabase/request-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(req:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const artifactId=new URL(req.url).searchParams.get("id");if(!artifactId)return jsonError("Artifact id is required.",400);
 const {data,error}=await supabase.functions.invoke("media-studio",{body:{action:"video_status",workspaceId,artifactId}});
 if(error||!data)return jsonError("Video status service is unavailable. Ensure the media-studio Edge Function is deployed.",503);
 if(data.error)return Response.json(data,{status:data.requiredProvider?424:502});
 return Response.json(data,{headers:{"Cache-Control":"no-store"}});
}
