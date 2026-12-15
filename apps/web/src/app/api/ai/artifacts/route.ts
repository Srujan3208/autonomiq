import { randomUUID } from "node:crypto";
import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const encoder = new TextEncoder();
const bytes = (value: string) => encoder.encode(value);
const pdfEscape = (value: string) => value.replace(/[^\x20-\x7E]/g, "?").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
function makePdf(title: string, content: string): Uint8Array {
  const textLines = [title, "", ...content.split(/\r?\n/)].flatMap(line => {
    const parts: string[] = []; let remaining = line;
    while (remaining.length > 92) { let split = remaining.lastIndexOf(" ", 92); if (split < 20) split = 92; parts.push(remaining.slice(0, split)); remaining = remaining.slice(split).trimStart(); }
    parts.push(remaining); return parts;
  });
  const pages: string[][] = [];
  for (let i = 0; i < textLines.length; i += 48) pages.push(textLines.slice(i, i + 48));
  const objects: string[] = [], pageRefs = pages.map((_, i) => 4 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageRefs.map(id => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pages.forEach((lines, i) => {
    const contentId = 5 + i * 2, pageId = 4 + i * 2;
    let stream = "BT\n/F1 10 Tf\n50 790 Td\n14 TL\n";
    lines.forEach((line, j) => { stream += i === 0 && j === 0 ? "/F1 16 Tf\n(" + pdfEscape(line) + ") Tj\n/F1 10 Tf\nT*\nT*\n" : "(" + pdfEscape(line) + ") Tj\nT*\n"; });
    stream += "ET";
    objects[contentId] = `<< /Length ${bytes(stream).length} >>\nstream\n${stream}\nendstream`;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
  });
  let pdf = "%PDF-1.4\n%AUTONOMIQ\n"; const offsets = [0];
  for (let i = 1; i < objects.length; i++) { offsets[i] = bytes(pdf).length; pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`; }
  const xref = bytes(pdf).length; pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i++) pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return bytes(pdf);
}
function crc32(input: Uint8Array) {
  let crc = 0xffffffff;
  for (const value of input) { crc ^= value; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function zipStore(files: { name: string; content: string }[]) {
  const local: Uint8Array[] = [], central: Uint8Array[] = []; let offset = 0;
  const u16 = (n: number) => [n & 255, (n >>> 8) & 255];
  const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  const concat = (chunks: Uint8Array[]) => { const total = chunks.reduce((n,c)=>n+c.length,0), out = new Uint8Array(total); let at=0; for(const c of chunks){out.set(c,at);at+=c.length;} return out; };
  for (const file of files) {
    const name=bytes(file.name), data=bytes(file.content), crc=crc32(data);
    const lh=new Uint8Array([0x50,0x4b,0x03,0x04,20,0,0,8,0,0,0,0,0,0,...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),0,0]);
    local.push(lh,name,data);
    const ch=new Uint8Array([0x50,0x4b,0x01,0x02,20,0,20,0,0,8,0,0,0,0,0,0,...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),0,0,0,0,0,0,0,0,...u32(offset)]);
    central.push(ch,name); offset+=lh.length+name.length+data.length;
  }
  const concatChunks=concat(central),localBytes=concat(local);
  const end=new Uint8Array([0x50,0x4b,0x05,0x06,0,0,0,0,...u16(files.length),...u16(files.length),...u32(concatChunks.length),...u32(localBytes.length),0,0]);
  return concat([localBytes,concatChunks,end]);
}
function makeDocx(title: string, content: string) {
  const xml=(s:string)=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
  const paragraphs=[title,"",...content.split(/\r?\n/)].map((line,index)=>`<w:p><w:pPr>${index===0?'<w:pStyle w:val="Title"/>':''}</w:pPr><w:r><w:t xml:space="preserve">${xml(line||" ")}</w:t></w:r></w:p>`).join("");
  const document=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
  return zipStore([
    {name:"[Content_Types].xml",content:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'},
    {name:"_rels/.rels",content:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'},
    {name:"word/document.xml",content:document},
    {name:"word/styles.xml",content:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style></w:styles>'}
  ]);
}
function toArrayBuffer(value: Uint8Array): ArrayBuffer { const copy = new Uint8Array(value.byteLength); copy.set(value); return copy.buffer as ArrayBuffer; }

export async function POST(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body=await request.json().catch(()=>null),format=body?.format;
  const title=typeof body?.title==="string"?body.title.slice(0,140):"AUTONOMIQ report";
  const content=typeof body?.content==="string"?body.content:"";
  if (!["pdf","docx"].includes(format)) return jsonError("Choose PDF or DOCX.",400);
  if (!content.trim()||content.length>100000) return jsonError("Document content must contain 1–100,000 characters.",400);
  const safe=title.replace(/[^a-zA-Z0-9-_]+/g,"-").replace(/^-+|-+$/g,"").slice(0,70)||"autonomiq-report";
  const id=randomUUID(), mime=format==="pdf"?"application/pdf":"application/vnd.openxmlformats-officedocument.wordprocessingml.document", extension=format==="pdf"?"pdf":"docx";
  const artifactBytes=format==="pdf"?makePdf(title,content):makeDocx(title,content);
  const path=`${workspaceId}/artifacts/${user.id}/${id}-${safe}.${extension}`;
  const {error:uploadError}=await supabase.storage.from("autonomiq-artifacts").upload(path,artifactBytes,{contentType:mime,upsert:false});
  if(uploadError)return jsonError("Document generated but private artifact storage is unavailable. Apply the artifact migration first.",503);
  const {error:recordError}=await supabase.from("workspace_artifacts").insert({id,workspace_id:workspaceId,created_by:user.id,kind:"generated",file_name:safe+"."+extension,mime_type:mime,storage_path:path,byte_size:artifactBytes.length,status:"ready",provider:"autonomiq",metadata:{title,format}}); 
  if(recordError){await supabase.storage.from("autonomiq-artifacts").remove([path]);return jsonError("Document generated but artifact history could not be saved.",500);}
  return new Response(toArrayBuffer(artifactBytes),{headers:{"Content-Type":mime,"Content-Disposition":`attachment; filename="${safe}.${extension}"`,"Cache-Control":"no-store","X-AUTONOMIQ-Artifact-Id":id}});
}
