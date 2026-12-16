import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2";
import {Buffer} from "node:buffer";
import {getDocument} from "npm:pdfjs-dist@4.10.38/legacy/build/pdf.mjs";
import mammoth from "npm:mammoth@1.9.0";
import * as XLSX from "npm:xlsx@0.18.5";
import JSZip from "npm:jszip@3.10.1";
const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={"Access-Control-Allow-Origin":Deno.env.get("APP_ORIGIN")??"https://autonomiq-nu.vercel.app","Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
async function auth(req:Request){const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");if(!token)return null;const client=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});const {data:{user},error}=await client.auth.getUser(token);return error?null:user;}
async function workspaceAccess(workspaceId:string,userId:string){const {data:ws}=await admin.from("workspaces").select("id,owner_id").eq("id",workspaceId).maybeSingle();if(!ws)return false;if(ws.owner_id===userId)return true;const {data:member}=await admin.from("workspace_members").select("user_id").eq("workspace_id",workspaceId).eq("user_id",userId).not("accepted_at","is",null).maybeSingle();return Boolean(member);}
const decode=(s:string)=>s.replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;/g,"'");
async function extract(mime:string,bytes:Uint8Array){
 if(mime==="application/pdf"){const doc=await getDocument({data:bytes}).promise;const pages:string[]=[];for(let i=1;i<=Math.min(doc.numPages,100);i++){const page=await doc.getPage(i),content=await page.getTextContent();pages.push(content.items.map((x:any)=>x.str||"").join(" "));}return pages.join("\n\n");}
 if(mime==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"){const result=await mammoth.extractRawText({buffer:Buffer.from(bytes)});return result.value||"";}
 if(mime==="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"){const workbook=XLSX.read(bytes,{type:"array"});return workbook.SheetNames.map(name=>"SHEET: "+name+"\n"+XLSX.utils.sheet_to_csv(workbook.Sheets[name])).join("\n\n");}
 if(mime==="application/vnd.openxmlformats-officedocument.presentationml.presentation"){const zip=await JSZip.loadAsync(bytes);const names=Object.keys(zip.files).filter(name=>/^ppt\/slides\/slide\d+\.xml$/.test(name)).sort((a,b)=>Number(a.match(/slide(\d+)/)?.[1]||0)-Number(b.match(/slide(\d+)/)?.[1]||0));const slides:string[]=[];for(const name of names.slice(0,100)){const xml=await zip.files[name].async("text");const text=[...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(match=>decode(match[1])).join(" ");slides.push(text);}return slides.map((s,i)=>"SLIDE "+(i+1)+": "+s).join("\n\n");}
 if(mime==="text/plain"||mime==="text/csv"||mime==="application/json")return new TextDecoder().decode(bytes);
 throw new Error("This file type does not support text extraction yet.");
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"POST required"},405);
 const user=await auth(req);if(!user)return json({error:"Unauthorized"},401);
 const b=await req.json().catch(()=>({})),workspaceId=String(b.workspaceId||""),artifactId=String(b.artifactId||"");
 if(!workspaceId||!artifactId||!await workspaceAccess(workspaceId,user.id))return json({error:"Workspace access denied"},403);
 const {data:artifact,error}=await admin.from("workspace_artifacts").select("id,file_name,mime_type,storage_path,status,metadata").eq("id",artifactId).eq("workspace_id",workspaceId).maybeSingle();
 if(error||!artifact||!artifact.storage_path||artifact.status!=="ready")return json({error:"Ready artifact not found in this workspace"},404);
 const {data:file,error:downloadError}=await admin.storage.from("autonomiq-artifacts").download(artifact.storage_path);if(downloadError||!file)return json({error:"Could not read uploaded file"},503);
 const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.length>50*1024*1024)return json({error:"File exceeds the 50 MB extraction limit"},413);
 try{const extracted=(await extract(artifact.mime_type,bytes)).slice(0,60000);if(!extracted.trim())return json({error:"No readable text was found in this file. It may contain only scanned pages or images."},422);
  const {error:updateError}=await admin.from("workspace_artifacts").update({metadata:{...(artifact.metadata||{}),extractedText:extracted,extractionStatus:"complete",extractedAt:new Date().toISOString()}}).eq("id",artifactId).eq("workspace_id",workspaceId);
  if(updateError)return json({error:"Text was extracted but could not be saved to artifact metadata"},500);
  return json({artifactId,fileName:artifact.file_name,mimeType:artifact.mime_type,extractedText:extracted,characterCount:extracted.length,truncated:extracted.length>=60000});
 }catch(e){return json({error:e instanceof Error?e.message:"Document extraction failed"},422);}
});
