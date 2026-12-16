import {getRequestContext,jsonError} from "@/lib/supabase/request-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(req:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const b=await req.json().catch(()=>null);if(typeof b?.artifactId!=="string")return jsonError("artifactId is required.",400);
 const {data,error}=await supabase.functions.invoke("media-studio",{body:{action:"analyze_video",workspaceId,artifactId:b.artifactId,prompt:b.prompt}});
 if(error||!data)return jsonError("Video analysis service is unavailable. Ensure media-studio is deployed.",503);
 if(data.error)return Response.json(data,{status:data.requiredProvider?424:502});
 return Response.json(data,{status:data.artifact?.status==="ready"?201:202,headers:{"Cache-Control":"no-store"}});
}
