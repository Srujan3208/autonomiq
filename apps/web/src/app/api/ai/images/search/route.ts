import {getRequestContext,jsonError} from "@/lib/supabase/request-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(req:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const q=new URL(req.url).searchParams.get("q")?.trim()||"";if(q.length<2||q.length>300)return jsonError("Enter an image search query between 2 and 300 characters.",400);
 const {data,error}=await supabase.functions.invoke("media-studio",{body:{action:"search_images",workspaceId,query:q}});
 if(error||!data)return jsonError("Image search service is unavailable. Ensure the media-studio Edge Function is deployed.",503);
 if(data.error)return Response.json(data,{status:data.requiredProvider?424:502});
 return Response.json(data,{headers:{"Cache-Control":"private, no-store"}});
}
