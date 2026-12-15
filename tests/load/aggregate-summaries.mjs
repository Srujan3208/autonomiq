import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2] || "artifacts";
const targetVus = Number(process.argv[3] || "10000");
const files = fs.readdirSync(dir).filter((name) => /^load-test-summary-\d+\.json$/.test(name));
const ipFiles = fs.readdirSync(dir).filter((name) => /^runner-egress-\d+\.txt$/.test(name));

const metricValues = (item, metric) => item.metrics?.[metric]?.values ?? item.metrics?.[metric] ?? {};
const sum = (summaries, metric) => summaries.reduce((total, item) => total + Number(metricValues(item, metric).count || 0), 0);
const worst = (summaries, metric, percentile) => {
  const values = summaries.map((item) => Number(metricValues(item, metric)[percentile] ?? NaN));
  return values.every(Number.isFinite) ? Math.max(...values) : null;
};
const read = (metric) => sum(summaries, metric);

if (files.length !== 10) {
  throw new Error(`Expected 10 shard summaries; found ${files.length}.`);
}

const summaries = files.map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")));
const ips = new Set(ipFiles.map((name) => fs.readFileSync(path.join(dir, name), "utf8").trim()).filter((ip) => ip && ip !== "unknown"));
const startTimes = summaries.map((item) => Date.parse(item.setup_data?.startedAt)).filter(Number.isFinite);
const startSpreadSeconds = startTimes.length === 10 ? (Math.max(...startTimes) - Math.min(...startTimes)) / 1000 : null;

const totalVus = summaries.reduce((n, item) => n + Number(item.metrics?.vus_max?.values?.max || 0), 0);
const totalRequests = summaries.reduce((n, item) => n + Number(metricValues(item, "http_reqs").count || 0), 0);
const totalRps = summaries.reduce((n, item) => n + Number(item.metrics?.http_reqs?.values?.rate || 0), 0);
const droppedIterations = sum(summaries, "dropped_iterations");

const page200 = read("page_status_200");
const page2xxOther = read("page_status_2xx_other");
const page3xx = read("page_status_3xx");
const page4xx = read("page_status_4xx");
const page429 = read("page_status_429");
const page5xx = read("page_status_5xx");
const pageOther = read("page_status_other");
const pageTotal = page200 + page2xxOther + page3xx + page4xx + page429 + page5xx + pageOther;

const api401 = read("api_status_401");
const api2xx = read("api_status_2xx");
const api3xx = read("api_status_3xx");
const api4xx = read("api_status_4xx");
const api429 = read("api_status_429");
const api5xx = read("api_status_5xx");
const apiOther = read("api_status_other");
const apiTotal = api401 + api2xx + api3xx + api4xx + api429 + api5xx + apiOther;

const workloadRequests = pageTotal + apiTotal;
const pageErrorRate = pageTotal ? (pageTotal - page200) / pageTotal : 1;
const apiErrorRate = apiTotal ? (apiTotal - api401) / apiTotal : 1;
const overallErrorRate = workloadRequests ? ((pageTotal - page200) + (apiTotal - api401)) / workloadRequests : 1;

const pageP95 = worst(summaries, "page_latency", "p(95)");
const pageP99 = worst(summaries, "page_latency", "p(99)");
const apiP95 = worst(summaries, "auth_boundary_latency", "p(95)");
const apiP99 = worst(summaries, "auth_boundary_latency", "p(99)");
const overallP95 = worst(summaries, "http_req_duration", "p(95)");
const overallP99 = worst(summaries, "http_req_duration", "p(99)");

const checks = {
  tenConcurrentThousandUsers: totalVus >= targetVus,
  tenIndependentShards: files.length === 10,
  distributedEgress: ips.size >= 5,
  synchronizedShardStarts: startSpreadSeconds !== null && startSpreadSeconds <= 45,
  pageErrorRateBelowOnePercent: pageErrorRate < 0.01,
  authBoundaryErrorRateBelowOnePercent: apiErrorRate < 0.01,
  overallErrorRateBelowOnePercent: overallErrorRate < 0.01,
  worstShardP95Below2500ms: overallP95 !== null && pageP95 !== null && apiP95 !== null && overallP95 < 2500 && pageP95 < 2500 && apiP95 < 2500,
  worstShardP99Below5000ms: overallP99 !== null && pageP99 !== null && apiP99 !== null && overallP99 < 5000 && pageP99 < 5000 && apiP99 < 5000,
  zeroDroppedIterations: droppedIterations === 0,
};

const passed = Object.values(checks).every(Boolean);
const report = {
  status: passed ? "PASS" : "FAIL",
  scope: "Vercel/Next.js front door and anonymous API authorization boundary only",
  targetConcurrentUsers: targetVus,
  observedConcurrentUsers: totalVus,
  shards: files.length,
  distinctRunnerEgressIps: ips.size,
  shardStartSpreadSeconds: startSpreadSeconds,
  totalRequests: workloadRequests,
  totalHttpRequestsIncludingPreflight: totalRequests,
  totalRequestsPerSecond: Number(totalRps.toFixed(2)),
  droppedIterations,
  page: { requests: pageTotal, http200: page200, errorRate: Number(pageErrorRate.toFixed(5)), worstShardP95Ms: pageP95, worstShardP99Ms: pageP99 },
  authBoundary: { requests: apiTotal, http401: api401, errorRate: Number(apiErrorRate.toFixed(5)), worstShardP95Ms: apiP95, worstShardP99Ms: apiP99 },
  overall: { errorRate: Number(overallErrorRate.toFixed(5)), worstShardP95Ms: overallP95, worstShardP99Ms: overallP99 },
  statusCounts: { page: { http200: page200, other2xx: page2xxOther, http3xx: page3xx, http4xx: page4xx, http429: page429, http5xx: page5xx, other: pageOther }, api: { http401: api401, http2xx: api2xx, http3xx: api3xx, http4xx: api4xx, http429: api429, http5xx: api5xx, other: apiOther } },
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
  `- Parallel shards: ${files.length}; distinct runner egress IPs: ${ips.size}; shard start spread: ${startSpreadSeconds?.toFixed(1) ?? "n/a"}s`,
  `- Workload requests: ${workloadRequests}; HTTP requests including preflight: ${totalRequests}; aggregate request rate: ${report.totalRequestsPerSecond} req/s`,
  `- Overall error rate: ${(overallErrorRate * 100).toFixed(2)}%`,
  `- Page error rate: ${(pageErrorRate * 100).toFixed(2)}%; API-boundary error rate: ${(apiErrorRate * 100).toFixed(2)}%`,
  `- Worst-shard p95 / p99: ${overallP95?.toFixed(1) ?? "n/a"} ms / ${overallP99?.toFixed(1) ?? "n/a"} ms`,
  `- Dropped iterations: ${droppedIterations}`,
  "",
  "## Status breakdown",
  "",
  "| Surface | 200 / expected | 429 | 5xx | Other errors |",
  "|---|---:|---:|---:|---:|",
  `| Public pages | ${page200} | ${page429} | ${page5xx} | ${page2xxOther + page3xx + page4xx + pageOther} |`,
  `| Protected API | ${api401} expected 401 | ${api429} | ${api5xx} | ${api2xx + api3xx + api4xx + apiOther} |`,
  "",
  "## Acceptance checks",
  "",
  ...Object.entries(checks).map(([name, ok]) => `- ${ok ? "PASS" : "FAIL"} — ${name}`),
  "",
  "This is not a full-stack database/workflow/AI-provider certification. Authenticated database and workflow load require isolated staging data and separate tests.",
].join("\n");

fs.writeFileSync("capacity-aggregate.md", md + "\n");
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
console.log(md);
if (!passed) process.exitCode = 1;
