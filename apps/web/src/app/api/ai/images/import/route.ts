import {randomUUID} from "node:crypto";
import {lookup} from "node:dns/promises";
import {isIP} from "node:net";
import {getRequestContext,jsonError} from "@/lib/supabase/request-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
const blocked=(ip:string)=>ip==="::1"||ip==="0.0.0.0"||ip.startsWith("10.")||ip.startsWith("127.")||ip.startsWith("192.168.")||ip.startsWith("169.254.")||/^172\.(1[6-9]|2\d|3[01])\./.test(ip)||ip.startsWith("fc")||ip.startsWith("fd")||ip.startsWith("fe80:");
async function safeUrl(value:string){const u=new URL(value);if(u.protocol!=="https:"||u.username||u.password||u.port&&u.port!=="443")throw new Error("Only public HTTPS image URLs are allowed.");const host=u.hostname.toLowerCase();if(host==="localhost"||host.endsWith(".local"))throw new Error("Private hosts are not allowed.");const addresses=isIP(host)?[{address:host}]:await lookup(host,{all:true,verbatim:true});if(!addresses.length||addresses.some(a=>blocked(a.address)))throw new Error("The image host resolves to a private or reserved address.");return u;}
export async function POST(req:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const b=await req.json().catch(()=>null);if(typeof b?.imageUrl!=="string"||typeof b?.sourceUrl!=="string")return jsonError("Image and source URLs are required.",400);
 let image:URL,source:URL;try{image=await safeUrl(b.imageUrl);source=new URL(b.sourceUrl);if(source.protocol!=="https:")throw new Error("Source must use HTTPS.");}catch(e){return jsonError(e instanceof Error?e.message:"Invalid image URL.",400);}
 const response=await fetch(image,{redirect:"manual",signal:AbortSignal.timeout(15000)}).catch(()=>null);if(!response)return jsonError("Could not download the selected web image.",502);
 if(response.status>=300&&response.status<400)return jsonError("Image host redirected the request. Select a direct image result instead.",400);
 if(!response.ok)return jsonError("The selected image could not be downloaded.",502);
 const mime=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()||"";
 const extensions:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif","image/avif":"avif"};
 if(!extensions[mime])return jsonError("Only JPEG, PNG, WebP, GIF and AVIF web images can be imported.",415);
 const length=Number(response.headers.get("content-length")||0);if(length>15*1024*1024)return jsonError("Selected image exceeds the 15 MB limit.",413);
 const bytes=Buffer.from(await response.arrayBuffer());if(!bytes.length||bytes.length>15*1024*1024)return jsonError("Selected image is empty or exceeds the 15 MB limit.",413);
 const id=randomUUID(),name=String(b.title||"web-image").replace(/[^a-zA-Z0-9-_]+/g,"-").slice(0,70)||"web-image",path=`${workspaceId}/artifacts/${user.id}/${id}-${name}.${extensions[mime]}`;
 const {error:up}=await supabase.storage.from("autonomiq-artifacts").upload(path,bytes,{contentType:mime,upsert:false});if(up)return jsonError("Could not save the selected image to private storage.",503);
 const {data:record,error}=await supabase.from("workspace_artifacts").insert({id,workspace_id:workspaceId,created_by:user.id,kind:"research_image",file_name:name+"."+extensions[mime],mime_type:mime,storage_path:path,byte_size:bytes.length,status:"ready",source_url:source.toString(),metadata:{sourceUrl:source.toString(),imageSourceUrl:image.toString(),title:String(b.title||"").slice(0,180)}}).select("id,file_name,mime_type,byte_size,status,source_url,created_at").single();
 if(error){await supabase.storage.from("autonomiq-artifacts").remove([path]);return jsonError("Image was stored but could not be added to artifact history.",500);}
 const {data:signed}=await supabase.storage.from("autonomiq-artifacts").createSignedUrl(path,3600);
 return Response.json({artifact:{...record,downloadUrl:signed?.signedUrl||null}},{status:201,headers:{"Cache-Control":"no-store"}});
}
