import http from "k6/http";
import { check, group, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

const pageFailures = new Rate("page_failures");
const pageLatency = new Trend("page_latency", true);
const apiAuthFailures = new Rate("api_auth_failures");

const maxVus = Number(__ENV.MAX_VUS || 200);
const stages = maxVus === 100
  ? [
      { duration: "30s", target: 20 },
      { duration: "30s", target: 50 },
      { duration: "60s", target: 100 },
      { duration: "20s", target: 0 },
    ]
  : [
      { duration: "30s", target: 20 },
      { duration: "30s", target: 50 },
      { duration: "45s", target: 100 },
      { duration: "45s", target: 150 },
      { duration: "60s", target: 200 },
      { duration: "20s", target: 0 },
    ];

export const options = {
  stages,
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<2500", "p(99)<5000"],
    page_failures: ["rate<0.01"],
    page_latency: ["p(95)<2500"],
    api_auth_failures: ["rate<0.01"],
  },
  userAgent: "AUTONOMIQ-Capacity-Test/1.0 (authorized staging load test)",
};

const base = (__ENV.BASE_URL || "").replace(/\/$/, "");
if (!base) throw new Error("BASE_URL is required. Use a staging/preview URL, never a production URL.");
if (![100, 200].includes(maxVus)) throw new Error("MAX_VUS must be 100 or 200.");

const publicPages = ["/login", "/signup", "/forgot-password"];

export default function () {
  group("public application page", () => {
    const path = publicPages[(__VU + __ITER) % publicPages.length];
    const started = Date.now();
    const response = http.get(base + path, {
      tags: { name: path, scenario: "public-page" },
      timeout: "15s",
    });
    pageLatency.add(Date.now() - started, { path });
    const ok = check(response, {
      [path + " returns HTTP 200"]: (r) => r.status === 200,
    });
    pageFailures.add(!ok, { path });
  });

  group("protected API boundary", () => {
    const response = http.get(base + "/api/health", {
      tags: { name: "/api/health", scenario: "auth-boundary" },
      timeout: "15s",
      responseCallback: http.expectedStatuses(401),
    });
    const ok = check(response, {
      "health endpoint rejects anonymous requests": (r) => r.status === 401,
    });
    apiAuthFailures.add(!ok);
  });

  sleep(3);
}
