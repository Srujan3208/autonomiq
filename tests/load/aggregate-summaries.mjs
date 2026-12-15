import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2] || "artifacts";
const targetVus = Number(process.argv[3] || "10000");
const files = fs.readdirSync(dir).filter((name) => /^load-test-summary-\d+\.json$/.test(name));
const ipFiles = fs.readdirSync(dir).filter((name) => /^runner-egress-\d+\.txt$/.test(name));

const metricValues = (summary, name) => summary.metrics?.[name]?.values ?? summary.metrics?.[name] ?? {};
const sumMetric = (summaries, name) => summaries.reduce((total, summary) => total + Number(metricValues(summary, name).count || 0), 0);
const worstPercentile = (summaries, name, percentile) => {
  const values = summaries.map((summary) => Number(metricValues(summary, name)[percentile] ?? NaN));
  return values.length > 0 && values.every(Number.isFinite) ? Math.max(...values) : null;
};

if (files.length !== 10) throw new Error(`Expected 10 shard summaries; found ${files.length}.`);

const summaries = files.map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")));
const ips = new Set(ipFiles.map((name) => fs.readFileSync(path.join(dir, name), "utf8").trim()).filter((ip) => ip && ip !== "unknown"));
const startTimes = summaries.map((summary) => Date.parse(summary.setup_data?.startedAt)).filter(Number.isFinite);
const startSpreadSeconds = startTimes.length === 10 ? (Math.max(...startTimes) - Math.min(...startTimes)) / 1000 : null;

const totalVus = summaries.reduce((total, summary) => total + Number(metricValues(summary, "vus_max").max || 0), 0);
const totalHttpRequestsIncludingPreflight = sumMetric(summaries, "http_reqs");
const totalRequestsPerSecond = summaries.reduce((total, summary) => total + Number(metricValues(summary, "http_reqs").rate || 0), 0);
const droppedIterations = sumMetric(summaries, "dropped_iterations");

const page = {
  http200: sumMetric(summaries, "page_status_200"),
  other2xx: sumMetric(summaries, "page_status_2xx_other"),
  http3xx: sumMetric(summaries, "page_status_3xx"),
  http4xx: sumMetric(summaries, "page_status_4xx"),
  http429: sumMetric(summaries, "page_status_429"),
  http5xx: sumMetric(summaries, "page_status_5xx"),
  other: sumMetric(summaries, "page_status_other"),
};
page.requests = Object.values(page).reduce((total, value) => total + value, 0);
const api = {
  http401: sumMetric(summaries, "api_status_401"),
  http2xx: sumMetric(summaries, "api_status_2xx"),
  http3xx: sumMetric(summaries, "api_status_3xx"),
  http4xx: sumMetric(summaries, "api_status_4xx"),
  http429: sumMetric(summaries, "api_status_429"),
  http5xx: sumMetric(summaries, "api_status_5xx"),
  other: sumMetric(summaries, "api_status_other"),
};
api.requests = Object.values(api).reduce((total, value) => total + value, 0);

const workloadRequests = page.requests + api.requests;
const pageErrorRate = page.requests ? (page.requests - page.http200) / page.requests : 1;
const apiErrorRate = api.requests ? (api.requests - api.http401) / api.requests : 1;
const overallErrorRate = workloadRequests ? ((page.requests - page.http200) + (api.requests - api.http401)) / workloadRequests : 1;

const pageP95 = worstPercentile(summaries, "page_latency", "p(95)");
const pageP99 = worstPercentile(summaries, "page_latency", "p(99)");
const apiP95 = worstPercentile(summaries, "auth_boundary_latency", "p(95)");
const apiP99 = worstPercentile(summaries, "auth_boundary_latency", "p(99)");
const overallP95 = worstPercentile(summaries, "http_req_duration", "p(95)");
const overallP99 = worstPercentile(summaries, "http_req_duration", "p(99)");

const checks = {
  tenConcurrentThousandUsers: totalVus >= targetVus,
  tenIndependentShards: files.length === 10,
  distributedEgress: ips.size >= 5,
  synchronizedShardStarts: startSpreadSeconds !== null && startSpreadSeconds <= 45,
  pageErrorRateBelowOnePercent: pageErrorRate < 0.01,
  authBoundaryErrorRateBelowOnePercent: apiErrorRate < 0.01,
  overallErrorRateBelowOnePercent: overallErrorRate < 0.01,
  worstShardP95Below2500ms: [overallP95, pageP95, apiP95].every((value) => value !== null && value < 2500),
  worstShardP99Below5000ms: [overallP99, pageP99, apiP99].every((value) => value !== null && value < 5000),
  zeroDroppedIterations: droppedIterations === 0,
};
const passed = Object.values(checks).every(Boolean);

const report = {
  status: passed ? "PASS" : "FAIL",
  scope: "Vercel/Next.js front door and anonymous API authorization boundary only",
  targetConcurrentUsers: targetVus,
  observedConcurrentUsers: totalVus,
  peakConcurrentUsersEstimate: checks.synchronizedShardStarts ? totalVus : null,
  shards: files.length,
  distinctRunnerEgressIps: ips.size,
  shardStartSpreadSeconds: startSpreadSeconds,
  workloadRequests,
  totalHttpRequestsIncludingPreflight,
  totalRequestsPerSecond: Number(totalRequestsPerSecond.toFixed(2)),
  droppedIterations,
  page: { ...page, errorRate: Number(pageErrorRate.toFixed(6)), worstShardP95Ms: pageP95, worstShardP99Ms: pageP99 },
  authBoundary: { ...api, errorRate: Number(apiErrorRate.toFixed(6)), worstShardP95Ms: apiP95, worstShardP99Ms: apiP99 },
  overall: { errorRate: Number(overallErrorRate.toFixed(6)), worstShardP95Ms: overallP95, worstShardP99Ms: overallP99 },
  checks,
  evidenceFiles: files,
};

fs.writeFileSync("capacity-aggregate.json", JSON.stringify(report, null, 2) + "\n");
const md = [
  "# AUTONOMIQ distributed capacity test",
  "",
  `**Result: ${report.status}**`,
  "",
  `- Target / observed concurrent VUs: ${targetVus} / ${totalVus}`,
  `- Peak concurrent VUs estimate: ${report.peakConcurrentUsersEstimate ?? "not established"}`,
  `- Parallel shards: ${files.length}; distinct runner egress IPs: ${ips.size}; start spread: ${startSpreadSeconds?.toFixed(1) ?? "n/a"}s`,
  `- Workload requests: ${workloadRequests}; aggregate request rate: ${report.totalRequestsPerSecond} req/s`,
  `- Overall unexpected-status rate: ${(overallErrorRate * 100).toFixed(3)}%`,
  `- Page error rate: ${(pageErrorRate * 100).toFixed(3)}%; protected API-boundary error rate: ${(apiErrorRate * 100).toFixed(3)}%`,
  `- Worst-shard p95 / p99: ${overallP95?.toFixed(1) ?? "n/a"} ms / ${overallP99?.toFixed(1) ?? "n/a"} ms`,
  `- Page worst-shard p95 / p99: ${pageP95?.toFixed(1) ?? "n/a"} ms / ${pageP99?.toFixed(1) ?? "n/a"} ms`,
  `- API-boundary worst-shard p95 / p99: ${apiP95?.toFixed(1) ?? "n/a"} ms / ${apiP99?.toFixed(1) ?? "n/a"} ms`,
  `- Dropped iterations: ${droppedIterations}`,
  "",
  "## HTTP status breakdown",
  "",
  "| Surface | Expected | 429 | 5xx | Other statuses |",
  "|---|---:|---:|---:|---:|",
  `| Public pages | ${page.http200} HTTP 200 | ${page.http429} | ${page.http5xx} | ${page.other2xx + page.http3xx + page.http4xx + page.other} |`,
  `| Protected API | ${api.http401} HTTP 401 | ${api.http429} | ${api.http5xx} | ${api.http2xx + api.http3xx + api.http4xx + api.other} |`,
  "",
  "## Acceptance checks",
  "",
  ...Object.entries(checks).map(([name, ok]) => `- ${ok ? "PASS" : "FAIL"} — ${name}`),
  "",
  "This verifies only the Vercel/Next.js front door and anonymous API authorization boundary. It does not certify authenticated Supabase database throughput, sign-in throughput, workflow-worker throughput, AI provider capacity or browser automation.",
].join("\n");

fs.writeFileSync("capacity-aggregate.md", md + "\n");
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
console.log(md);
if (!passed) process.exitCode = 1;
