import http from "k6/http";
import { check, group, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const pageFailures = new Rate("page_failures");
const pageLatency = new Trend("page_latency", true);
const authBoundaryFailures = new Rate("auth_boundary_failures");
const authBoundaryLatency = new Trend("auth_boundary_latency", true);
const authBoundaryStatuses = new Counter("auth_boundary_status_count");

const maxVus = Number(__ENV.MAX_VUS || 10000);
const allowedVus = [100, 200, 1000, 2500, 5000, 10000];

const profiles = {
  100: [
    { duration: "20s", target: 25 },
    { duration: "30s", target: 50 },
    { duration: "30s", target: 100 },
    { duration: "20s", target: 0 },
  ],
  200: [
    { duration: "20s", target: 50 },
    { duration: "30s", target: 100 },
    { duration: "30s", target: 200 },
    { duration: "20s", target: 0 },
  ],
  1000: [
    { duration: "30s", target: 250 },
    { duration: "30s", target: 500 },
    { duration: "45s", target: 1000 },
    { duration: "30s", target: 0 },
  ],
  2500: [
    { duration: "30s", target: 500 },
    { duration: "45s", target: 1000 },
    { duration: "45s", target: 1750 },
    { duration: "60s", target: 2500 },
    { duration: "45s", target: 0 },
  ],
  5000: [
    { duration: "30s", target: 500 },
    { duration: "45s", target: 1500 },
    { duration: "60s", target: 3000 },
    { duration: "60s", target: 5000 },
    { duration: "60s", target: 5000 },
    { duration: "45s", target: 0 },
  ],
  10000: [
    { duration: "30s", target: 500 },
    { duration: "45s", target: 1000 },
    { duration: "60s", target: 2500 },
    { duration: "60s", target: 5000 },
    { duration: "60s", target: 7500 },
    { duration: "90s", target: 10000 },
    { duration: "120s", target: 10000 },
    { duration: "45s", target: 0 },
  ],
};

export const options = {
  stages: profiles[maxVus],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<2500", "p(99)<5000"],
    page_failures: ["rate<0.01"],
    page_latency: ["p(95)<2500", "p(99)<5000"],
    auth_boundary_failures: ["rate==0"],
    auth_boundary_latency: ["p(95)<2500", "p(99)<5000"],
    dropped_iterations: ["count==0"],
  },
  userAgent: "AUTONOMIQ-Capacity-Test/2.0 (authorized preview-only test)",
  discardResponseBodies: true,
  noConnectionReuse: false,
  batch: 20,
  batchPerHost: 20,
};

const base = (__ENV.BASE_URL || "").replace(/\/$/, "");
if (!base) throw new Error("BASE_URL is required.");
if (!allowedVus.includes(maxVus)) throw new Error("MAX_VUS must be one of: " + allowedVus.join(", "));

const target = new URL(base);
const allowedHost = "autonomiq-git-test-autonomiq-load-200-srujan3208-2877s-projects.vercel.app";
if (target.protocol !== "https:" || target.hostname !== allowedHost || target.username || target.password) {
  throw new Error("Only the dedicated AUTONOMIQ load-test preview host is permitted.");
}

const publicPages = ["/login", "/signup", "/forgot-password", "/features"];

export function setup() {
  const page = http.get(base + "/login", { timeout: "20s", tags: { scenario: "preflight" } });
  const api = http.get(base + "/api/health", {
    timeout: "20s",
    responseCallback: http.expectedStatuses(401),
    tags: { scenario: "preflight" },
  });
  if (page.status !== 200) throw new Error("Preview preflight failed: /login returned " + page.status);
  if (api.status !== 401) throw new Error("Auth-boundary preflight failed: expected 401, received " + api.status);
  return { startedAt: new Date().toISOString() };
}

export default function () {
  group("public application page", () => {
    const path = publicPages[(__VU + __ITER) % publicPages.length];
    const response = http.get(base + path, {
      tags: { name: path, scenario: "public-page" },
      timeout: "20s",
    });
    pageLatency.add(response.timings.duration, { path });
    const ok = check(response, {
      [path + " returns HTTP 200"]: (r) => r.status === 200,
    });
    pageFailures.add(!ok, { path });
  });

  group("protected API boundary", () => {
    const response = http.get(base + "/api/health", {
      tags: { name: "/api/health", scenario: "auth-boundary" },
      timeout: "20s",
      responseCallback: http.expectedStatuses(401),
    });
    authBoundaryLatency.add(response.timings.duration);
    authBoundaryStatuses.add(1, { status: String(response.status) });
    const ok = check(response, {
      "anonymous API requests are rejected": (r) => r.status === 401,
    });
    authBoundaryFailures.add(!ok);
  });

  // Deterministic per-VU jitter avoids a synchronized request burst.
  sleep(8 + ((__VU * 13 + __ITER * 7) % 5));
}
