import { getRequestContext, jsonError } from "@/lib/supabase/request-context";
import { createRequire } from "node:module";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function cleanXml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export async function POST(request: Request) {
  const { user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const body = await request.json().catch(() => null);
  const format = body?.format;
  const title = typeof body?.title === "string" ? body.title.slice(0, 140) : "AUTONOMIQ report";
  const content = typeof body?.content === "string" ? body.content : "";
  if (!["pdf", "docx"].includes(format)) return jsonError("Choose PDF or DOCX.", 400);
  if (!content.trim() || content.length > 100_000) return jsonError("Document content must contain 1–100,000 characters.", 400);
  try {
    if (format === "pdf") {
      const require = createRequire(process.cwd() + "/package.json");
      const PDFDocument = require("pdfkit");
      const doc = new PDFDocument({ size: "A4", margin: 52, info: { Title: title, Author: "AUTONOMIQ" } });
      const chunks: Buffer[] = [];
      const output = new Promise<Buffer>((resolve, reject) => {
        doc.on("data", (chunk: Buffer) => chunks.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
      });
      doc.fontSize(20).font("Helvetica-Bold").text(title, { align: "left" });
      doc.moveDown(0.8).fontSize(10).font("Helvetica").fillColor("#333333");
      for (const paragraph of content.split(/\r?\n/)) {
        doc.text(paragraph || " ", { width: 490, lineGap: 3 });
        doc.moveDown(0.3);
      }
      doc.end();
      const pdf = await output;
      return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="autonomiq-report.pdf"', "Cache-Control": "no-store" } });
    }
    const require = createRequire(process.cwd() + "/package.json");
    const { Document, Packer, Paragraph, TextRun, HeadingLevel } = require("docx");
    const paragraphs = content.split(/\r?\n/).map((line: string, index: number) => new Paragraph({
      heading: index === 0 ? HeadingLevel.HEADING_1 : undefined,
      children: [new TextRun({ text: line || " ", bold: index === 0 })]
    }));
    const document = new Document({ sections: [{ properties: {}, children: [new Paragraph({ text: title, heading: HeadingLevel.TITLE }), ...paragraphs] }] });
    const buffer = await Packer.toBuffer(document);
    return new Response(new Uint8Array(buffer), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": 'attachment; filename="autonomiq-report.docx"', "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("AUTONOMIQ_ARTIFACT_EXPORT_FAILED", error instanceof Error ? error.message : "unknown");
    return jsonError("Document generation dependencies are not installed or export failed.", 501);
  }
}
