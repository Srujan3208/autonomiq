import {getRequestContext,jsonError} from "@/lib/supabase/request-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(req:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const b=await req.json().catch(()=>null),kind=b?.kind,prompt=typeof b?.prompt==="string"?b.prompt.trim():"";
 if(!["image","video"].includes(kind)||!prompt||prompt.length>4000)return jsonError("Choose image or video and provide a prompt up to 4,000 characters.",400);
 const {data,error}=await supabase.functions.invoke("media-studio",{body:{action:kind==="image"?(b?.sourceArtifactId?"edit_image":"generate_image"):"generate_video",workspaceId,prompt,title:b?.title,artifactId:b?.sourceArtifactId}});
 if(error||!data)return Response.json({error:{code:"MEDIA_STUDIO_UNAVAILABLE",message:error?.message||"Media service is unavailable. Ensure the media-studio Edge Function is deployed."}},{status:503});
 if(data.error)return Response.json(data,{status:data.requiredProvider?424:502});
 return Response.json(data,{status:kind==="image"?201:202,headers:{"Cache-Control":"no-store"}});
}
