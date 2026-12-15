import http from "k6/http";
import { check, group, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const pageFailures = new Rate("page_failures");
const pageLatency = new Trend("page_latency", true);
const authBoundaryFailures = new Rate("auth_boundary_failures");
const authBoundaryLatency = new Trend("auth_boundary_latency", true);

const pageStatus200 = new Counter("page_status_200");
const pageStatus2xxOther = new Counter("page_status_2xx_other");
const pageStatus3xx = new Counter("page_status_3xx");
const pageStatus4xx = new Counter("page_status_4xx");
const pageStatus429 = new Counter("page_status_429");
const pageStatus5xx = new Counter("page_status_5xx");
const pageStatusOther = new Counter("page_status_other");

const apiStatus401 = new Counter("api_status_401");
const apiStatus2xx = new Counter("api_status_2xx");
const apiStatus3xx = new Counter("api_status_3xx");
const apiStatus4xx = new Counter("api_status_4xx");
const apiStatus429 = new Counter("api_status_429");
const apiStatus5xx = new Counter("api_status_5xx");
const apiStatusOther = new Counter("api_status_other");

const maxVus = Number(__ENV.MAX_VUS || 1000);
const shardId = String(__ENV.SHARD_ID || "0");
const profiles = {
  100: [
    { duration: "20s", target: 25 },
    { duration: "30s", target: 50 },
    { duration: "30s", target: 100 },
    { duration: "120s", target: 100 },
    { duration: "30s", target: 0 },
  ],
  500: [
    { duration: "30s", target: 100 },
    { duration: "30s", target: 250 },
    { duration: "45s", target: 500 },
    { duration: "120s", target: 500 },
    { duration: "30s", target: 0 },
  ],
  1000: [
    { duration: "30s", target: 250 },
    { duration: "30s", target: 500 },
    { duration: "45s", target: 1000 },
    { duration: "120s", target: 1000 },
    { duration: "30s", target: 0 },
  ],
};

export const options = {
  stages: profiles[maxVus],
  tags: { shard: shardId },
  summaryTrendStats: ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)"],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<2500", "p(99)<5000"],
    page_failures: ["rate<0.01"],
    page_latency: ["p(95)<2500", "p(99)<5000"],
    auth_boundary_failures: ["rate<0.01"],
    auth_boundary_latency: ["p(95)<2500", "p(99)<5000"],
    dropped_iterations: ["count==0"],
  },
  userAgent: "AUTONOMIQ-Capacity-Test/3.0-shard-" + shardId,
  discardResponseBodies: true,
  noConnectionReuse: false,
  batch: 20,
  batchPerHost: 20,
};

const base = (__ENV.BASE_URL || "").replace(/\/$/, "");
const allowedBases = new Set([
  "https://autonomiq-git-capacity-autonom-71f6c7-srujan3208-2877s-projects.vercel.app",
  "https://autonomiq-git-capacity-next16-16434f-srujan3208-2877s-projects.vercel.app",
]);
if (!base) throw new Error("BASE_URL is required.");
if (![100, 500, 1000].includes(maxVus)) throw new Error("MAX_VUS must be 100, 500 or 1000 per shard.");
if (!allowedBases.has(base)) throw new Error("Only explicitly allowlisted AUTONOMIQ capacity preview hosts are permitted.");

function recordPageStatus(status) {
  if (status === 200) pageStatus200.add(1);
  else if (status >= 200 && status < 300) pageStatus2xxOther.add(1);
  else if (status >= 300 && status < 400) pageStatus3xx.add(1);
  else if (status === 429) pageStatus429.add(1);
  else if (status >= 400 && status < 500) pageStatus4xx.add(1);
  else if (status >= 500 && status < 600) pageStatus5xx.add(1);
  else pageStatusOther.add(1);
}

function recordApiStatus(status) {
  if (status === 401) apiStatus401.add(1);
  else if (status >= 200 && status < 300) apiStatus2xx.add(1);
  else if (status >= 300 && status < 400) apiStatus3xx.add(1);
  else if (status === 429) apiStatus429.add(1);
  else if (status >= 400 && status < 500) apiStatus4xx.add(1);
  else if (status >= 500 && status < 600) apiStatus5xx.add(1);
  else apiStatusOther.add(1);
}

const publicPages = ["/login", "/signup", "/forgot-password", "/features"];

export function setup() {
  const page = http.get(base + "/login", { timeout: "20s", tags: { scenario: "preflight", shard: shardId } });
  const api = http.get(base + "/api/health", {
    timeout: "20s",
    responseCallback: http.expectedStatuses(401),
    tags: { scenario: "preflight", shard: shardId },
  });
  if (page.status !== 200) throw new Error("Preview preflight failed: /login returned " + page.status);
  if (api.status !== 401) throw new Error("Auth-boundary preflight failed: expected 401, received " + api.status);
  return { startedAt: new Date().toISOString(), shardId, maxVus };
}

export default function () {
  group("public application page", () => {
    const path = publicPages[(__VU + __ITER) % publicPages.length];
    const response = http.get(base + path, {
      tags: { name: path, scenario: "public-page", shard: shardId },
      timeout: "20s",
    });
    recordPageStatus(response.status);
    pageLatency.add(response.timings.duration, { path, shard: shardId });
    const ok = check(response, {
      [path + " returns HTTP 200"]: (r) => r.status === 200,
    });
    pageFailures.add(!ok);
  });

  group("protected API boundary", () => {
    const response = http.get(base + "/api/health", {
      tags: { name: "/api/health", scenario: "auth-boundary", shard: shardId },
      timeout: "20s",
      responseCallback: http.expectedStatuses(401),
    });
    recordApiStatus(response.status);
    authBoundaryLatency.add(response.timings.duration);
    const ok = check(response, {
      "anonymous API requests are rejected": (r) => r.status === 401,
    });
    authBoundaryFailures.add(!ok);
  });

  sleep(8 + ((__VU * 13 + __ITER * 7) % 5));
}
