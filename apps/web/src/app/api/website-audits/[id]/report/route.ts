import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { id } = await context.params;
  const reportKind = new URL(request.url).searchParams.get("kind") || "audit";
  if (!["audit", "performance", "guide"].includes(reportKind)) return jsonError("Unknown report type.", 400);
  const { data: job, error } = await supabase.from("website_audit_jobs")
    .select("report_path,report_file_name,status,result")
    .eq("id", id).eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
  if (error || !job) return jsonError("Website audit not found.", 404);
  const reports = job.result && typeof job.result === "object" && job.result.reports && typeof job.result.reports === "object"
    ? job.result.reports as Record<string, unknown> : {};
  const reportPath = typeof reports[reportKind] === "string" ? reports[reportKind] as string : reportKind === "audit" ? job.report_path : null;
  if (job.status !== "completed" || !reportPath) return jsonError("This PDF report is not ready yet.", 409);
  const fileName = reportKind === "performance" ? "autonomiq-performance-report.pdf" : reportKind === "guide" ? "autonomiq-website-user-guide.pdf" : job.report_file_name || "autonomiq-website-audit.pdf";
  const { data, error: signedError } = await supabase.storage
    .from("autonomiq-artifacts").createSignedUrl(reportPath, 300, { download: fileName });
  if (signedError || !data?.signedUrl) return jsonError("Could not create a secure report download link.", 500);
  const file = await fetch(data.signedUrl, { cache: "no-store", signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!file?.ok) return jsonError("The stored PDF report could not be retrieved.", 502);
  const bytes = await file.arrayBuffer();
  return new Response(bytes, { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": 'attachment; filename="' + fileName + '"',
    "Cache-Control": "private, no-store",
  } });
}
