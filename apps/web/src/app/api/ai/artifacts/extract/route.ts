import {getRequestContext,jsonError} from "@/lib/supabase/request-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(req:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const body=await req.json().catch(()=>null);const artifactId=typeof body?.artifactId==="string"?body.artifactId:"";if(!artifactId)return jsonError("artifactId is required.",400);
 const {data,error}=await supabase.functions.invoke("artifact-extract",{body:{workspaceId,artifactId}});
 if(error||!data)return jsonError("Document extraction service is unavailable. Ensure artifact-extract is deployed.",503);
 if(data.error)return Response.json(data,{status:422});
 return Response.json(data,{headers:{"Cache-Control":"private, no-store"}});
}
