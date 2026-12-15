import http from "k6/http";
import { check, sleep } from "k6";
import { Trend } from "k6/metrics";

const edgeLatency = new Trend("autonomiq_edge_latency", true);
const baseUrl = (__ENV.EDGE_BASE_URL || "https://autonomiq-edge.trean-ai-edge.workers.dev").replace(/\/$/, "");
const upstreamPath = __ENV.UPSTREAM_READ_PATH || "/auth/v1/health";
const apiKey = __ENV.SUPABASE_ANON_KEY || "";
const accessToken = __ENV.TEST_ACCESS_TOKEN || "";

export const options = {
  stages: [
    { duration: "1m", target: 100 },
    { duration: "2m", target: 500 },
    { duration: "2m", target: 1000 },
    { duration: "2m", target: 2500 },
    { duration: "2m", target: 5000 },
    { duration: "2m", target: 10000 },
    { duration: "1m", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<1000", "p(99)<2500"],
    autonomiq_edge_latency: ["p(95)<1000"],
  },
};

export default function () {
  const health = http.get(baseUrl + "/health", { tags: { path: "edge-health" } });
  edgeLatency.add(health.timings.duration);
  check(health, {
    "edge health is HTTP 200": (r) => r.status === 200,
    "edge health identifies AUTONOMIQ": (r) => r.body && r.body.includes("autonomiq-edge"),
  });

  const headers = {};
  if (apiKey) headers.apikey = apiKey;
  if (accessToken) headers.Authorization = "Bearer " + accessToken;

  // /auth/v1/health is read-only and does not execute a workflow or a paid model call.
  const upstream = http.get(baseUrl + upstreamPath, {
    headers,
    tags: { path: "supabase-upstream-health" },
  });
  check(upstream, {
    "Supabase upstream health is HTTP 2xx": (r) => r.status >= 200 && r.status < 300,
    "response is never cached": (r) => r.headers["Cache-Control"]?.includes("no-store") || r.headers["Cache-Control"]?.includes("private"),
  });

  sleep(1);
}
