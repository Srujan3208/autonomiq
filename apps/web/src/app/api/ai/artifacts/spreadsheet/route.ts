import { randomUUID } from "node:crypto";
import { getRequestContext, jsonError } from "@/lib/supabase/request-context";
export const runtime="nodejs";
const enc=new TextEncoder(), u16=(n:number)=>[n&255,(n>>>8)&255],u32=(n:number)=>[n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255];
const concat=(parts:Uint8Array[])=>{const out=new Uint8Array(parts.reduce((s,p)=>s+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;};
function crc32(b:Uint8Array){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
function zip(files:{name:string;content:string}[]){const local:Uint8Array[]=[],central:Uint8Array[]=[];let offset=0;for(const f of files){const n=enc.encode(f.name),d=enc.encode(f.content),crc=crc32(d);const lh=new Uint8Array([80,75,3,4,20,0,0,8,0,0,0,0,0,0,...u32(crc),...u32(d.length),...u32(d.length),...u16(n.length),0,0]);local.push(lh,n,d);const ch=new Uint8Array([80,75,1,2,20,0,20,0,0,8,0,0,0,0,0,0,...u32(crc),...u32(d.length),...u32(d.length),...u16(n.length),0,0,0,0,0,0,0,0,...u32(offset)]);central.push(ch,n);offset+=lh.length+n.length+d.length;}const l=concat(local),c=concat(central),end=new Uint8Array([80,75,5,6,0,0,0,0,...u16(files.length),...u16(files.length),...u32(c.length),...u32(l.length),0,0]);return concat([l,c,end]);}
const xml=(s:string)=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
function col(n:number){let s="";while(n){const r=(n-1)%26;s=String.fromCharCode(65+r)+s;n=Math.floor((n-1)/26);}return s;}
function xlsx(rows:unknown[][]){const sheet=rows.map((row,r)=>`<row r="${r+1}">${row.map((v,c)=>{const ref=col(c+1)+(r+1);if(typeof v==="number"&&Number.isFinite(v))return `<c r="${ref}"><v>${v}</v></c>`;if(typeof v==="boolean")return `<c r="${ref}" t="b"><v>${v?1:0}</v></c>`;return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(String(v??""))}</t></is></c>`;}).join("")}</row>`).join("");return zip([
{name:"[Content_Types].xml",content:'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'},
{name:"_rels/.rels",content:'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
{name:"xl/workbook.xml",content:'<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="AUTONOMIQ Data" sheetId="1" r:id="rId1"/></sheets></workbook>'},
{name:"xl/_rels/workbook.xml.rels",content:'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'},
{name:"xl/worksheets/sheet1.xml",content:`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`}
]);}
function csv(rows:unknown[][]){return "\uFEFF"+rows.map(row=>row.map(v=>{const s=String(v??"");return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}).join(",")).join("\r\n");}
export async function POST(req:Request){
 const {supabase,user,workspaceId}=await getRequestContext();if(!user||!workspaceId)return jsonError("Unauthorized",401);
 const body=await req.json().catch(()=>null);const format=body?.format;
 if(!["xlsx","csv"].includes(format))return jsonError("Choose XLSX or CSV.",400);
 const rows=body?.rows;if(!Array.isArray(rows)||rows.length<1||rows.length>10000||rows.some((r:unknown)=>!Array.isArray(r)||r.length>100))return jsonError("Provide 1–10,000 rows with at most 100 columns each.",400);
 const normalized=rows.map((row:unknown[])=>row.map(v=>typeof v==="string"||typeof v==="number"||typeof v==="boolean"?v:String(v??"").slice(0,20000)));
 const title=typeof body?.title==="string"?body.title.slice(0,100):"autonomiq-data";const name=title.replace(/[^a-zA-Z0-9-_]+/g,"-").replace(/^-+|-+$/g,"")||"autonomiq-data";
 const data=format==="xlsx"?xlsx(normalized):enc.encode(csv(normalized));
 const id=randomUUID(),mime=format==="xlsx"?"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":"text/csv";
 const path=`${workspaceId}/artifacts/${user.id}/${id}-${name}.${format}`;
 const {error:uploadError}=await supabase.storage.from("autonomiq-artifacts").upload(path,data,{contentType:mime,upsert:false});
 if(uploadError)return jsonError("Spreadsheet generated but private artifact storage is unavailable. Apply the artifact migration first.",503);
 const {error:recordError}=await supabase.from("workspace_artifacts").insert({id,workspace_id:workspaceId,created_by:user.id,kind:"generated",file_name:name+"."+format,mime_type:mime,storage_path:path,byte_size:data.length,status:"ready",provider:"autonomiq",metadata:{format,rows:normalized.length,columns:Math.max(...normalized.map(row=>row.length))}});
 if(recordError){await supabase.storage.from("autonomiq-artifacts").remove([path]);return jsonError("Spreadsheet generated but artifact history could not be saved.",500);}
 return new Response(data,{headers:{"Content-Type":mime,"Content-Disposition":`attachment; filename="${name}.${format}"`,"Cache-Control":"no-store","X-AUTONOMIQ-Artifact-Id":id}});
}
