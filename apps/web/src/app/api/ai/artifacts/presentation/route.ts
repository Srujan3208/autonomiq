import {getRequestContext,jsonError} from "@/lib/supabase/request-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(req:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const b=await req.json().catch(()=>null);const slides=b?.slides;
 if(!Array.isArray(slides)||!slides.length||slides.length>100)return jsonError("Provide 1–100 slides.",400);
 const {data,error}=await supabase.functions.invoke("media-studio",{body:{action:"generate_pptx",workspaceId,title:b?.title,slides}});
 if(error||!data)return jsonError("Presentation generation service is unavailable. Ensure media-studio is deployed.",503);
 if(data.error)return Response.json(data,{status:502});
 return Response.json(data,{status:201,headers:{"Cache-Control":"no-store"}});
}
