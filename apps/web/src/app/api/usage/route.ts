import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET(request: Request) {
  const { supabase, user, workspaceId } = await getRequestContext();
  if (!user || !workspaceId) return jsonError("Unauthorized", 401);

  const now = new Date();
  const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const since = new URL(request.url).searchParams.get("since")
    || new Date(Date.now() - 30 * 86400000).toISOString();

  const [limitResult, periodResult, eventsResult] = await Promise.all([
    supabase.from("workspace_usage_limits")
      .select("plan_code,monthly_requests,monthly_tokens,monthly_cost_usd,max_concurrent_runs")
      .eq("workspace_id", workspaceId).maybeSingle(),
    supabase.from("workspace_usage_periods")
      .select("requests,input_tokens,output_tokens,cost_usd,period_start,period_end")
      .eq("workspace_id", workspaceId).eq("period_start", periodStart).maybeSingle(),
    supabase.from("usage_events")
      .select("event_type,provider,model,quantity,unit,input_tokens,output_tokens,cost_usd,created_at")
      .eq("workspace_id", workspaceId).gte("created_at", since)
      .order("created_at", { ascending: false }).limit(100),
  ]);

  if (limitResult.error || periodResult.error || eventsResult.error) {
    return jsonError("Could not load workspace usage and plan limits", 500);
  }

  const limits = limitResult.data ?? {
    plan_code: "free", monthly_requests: 1000, monthly_tokens: 1000000,
    monthly_cost_usd: 10, max_concurrent_runs: 3,
  };
  const usage = periodResult.data ?? {
    requests: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0,
    period_start: periodStart, period_end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10),
  };
  const tokens = Number(usage.input_tokens) + Number(usage.output_tokens);
  const percent = (used: number, max: number) => max > 0 ? Math.min(100, Math.round(used / max * 100)) : 0;

  return Response.json({
    workspaceId,
    period: { start: usage.period_start, end: usage.period_end },
    plan: limits.plan_code,
    limits: {
      requests: Number(limits.monthly_requests),
      tokens: Number(limits.monthly_tokens),
      costUsd: Number(limits.monthly_cost_usd),
      concurrentRuns: Number(limits.max_concurrent_runs),
    },
    usage: {
      requests: Number(usage.requests),
      inputTokens: Number(usage.input_tokens),
      outputTokens: Number(usage.output_tokens),
      totalTokens: tokens,
      costUsd: Number(usage.cost_usd),
    },
    percentages: {
      requests: percent(Number(usage.requests), Number(limits.monthly_requests)),
      tokens: percent(tokens, Number(limits.monthly_tokens)),
      cost: percent(Number(usage.cost_usd), Number(limits.monthly_cost_usd)),
    },
    withinLimits: Number(usage.requests) < Number(limits.monthly_requests)
      && tokens < Number(limits.monthly_tokens)
      && Number(usage.cost_usd) < Number(limits.monthly_cost_usd),
    events: eventsResult.data ?? [],
  }, { headers: { "Cache-Control": "no-store" } });
}
