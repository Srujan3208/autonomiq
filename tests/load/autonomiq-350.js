import http from "k6/http";
import { Counter } from "k6/metrics";
import { check, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

// Ramps through 25, 50, 100, 200, 300 and 350 active virtual users with an 8-second think time.
// The explicit request counter and http_reqs threshold prevent false-green empty runs.
const base = (__ENV.AUTONOMIQ_BASE_URL || "https://autonomiq-nu.vercel.app").replace(/\/$/, "");
const errors = new Rate("autonomiq_http_errors");
const requests = new Counter("autonomiq_requests_sent");
const pageLatency = new Trend("autonomiq_public_page_latency", true);
const paths = ["/features", "/login", "/signup", "/forgot-password", "/privacy"];
const accessToken = __ENV.AUTONOMIQ_E2E_ACCESS_TOKEN || "";

export const options = {
  scenarios: {
    staged_350_user_capacity: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: 25 },
        { duration: "30s", target: 50 },
        { duration: "30s", target: 100 },
        { duration: "45s", target: 200 },
        { duration: "45s", target: 300 },
        { duration: "45s", target: 350 },
        { duration: "30s", target: 0 },
      ],
      gracefulRampDown: "15s",
    },
  },
  thresholds: {
    http_reqs: ["count>500"],
    autonomiq_requests_sent: ["count>500"],
    checks: ["rate>0.98"],
    http_req_failed: ["rate<0.02"],
    http_req_duration: ["p(95)<2500", "p(99)<5000"],
    autonomiq_http_errors: ["rate<0.02"],
    autonomiq_public_page_latency: ["p(95)<2500"],
  },
  noConnectionReuse: false,
  userAgent: "AUTONOMIQ-Staged-Capacity-Test/1.0",
};

export default function () {
  const path = paths[Math.floor(Math.random() * paths.length)];
  const response = http.get(base + path, {
    headers: accessToken ? { Authorization: "Bearer " + accessToken } : {},
    redirects: 3,
    timeout: "15s",
    tags: { route: path },
  });
  requests.add(1);
  pageLatency.add(response.timings.duration);
  const ok = check(response, {
    "public page returns HTTP 200": (r) => r.status === 200,
    "HTML response is non-empty": (r) => Boolean(r.body && r.body.length > 100),
    "CSP header is present": (r) => Boolean(r.headers["Content-Security-Policy"]),
  });
  errors.add(!ok);
  if (accessToken) {
    const api = http.get(base + "/api/health", { headers: { Authorization: "Bearer " + accessToken }, timeout: "15s" });
    check(api, { "authenticated health endpoint returns HTTP 200": (r) => r.status === 200 });
  }
  sleep(8);
}

export function handleSummary(data) {
  return {
    "load-test-summary.json": JSON.stringify(data, null, 2),
  };
}
