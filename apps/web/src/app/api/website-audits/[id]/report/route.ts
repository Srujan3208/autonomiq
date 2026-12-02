import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);
  const { id } = await context.params;
  const { data: job, error } = await supabase.from("website_audit_jobs")
    .select("report_path,report_file_name,status")
    .eq("id", id).eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
  if (error || !job) return jsonError("Website audit not found.", 404);
  if (job.status !== "completed" || !job.report_path) return jsonError("The PDF report is not ready yet.", 409);
  const { data, error: signedError } = await supabase.storage
    .from("autonomiq-artifacts").createSignedUrl(job.report_path, 300, { download: job.report_file_name || "website-audit.pdf" });
  if (signedError || !data?.signedUrl) return jsonError("Could not create a secure report download link.", 500);
  const file = await fetch(data.signedUrl, { cache: "no-store", signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!file?.ok) return jsonError("The stored PDF report could not be retrieved.", 502);
  const bytes = await file.arrayBuffer();
  return new Response(bytes, { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": 'attachment; filename="autonomiq-website-audit.pdf"',
    "Cache-Control": "private, no-store",
  } });
}
