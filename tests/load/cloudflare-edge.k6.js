import http from "k6/http";
import { check, sleep } from "k6";
import { Trend } from "k6/metrics";
import exec from "k6/execution";

const edgeLatency = new Trend("autonomiq_edge_latency", true);
const authenticatedReadLatency = new Trend("autonomiq_authenticated_read_latency", true);

const baseUrl = (__ENV.EDGE_BASE_URL || "").replace(/\/$/, "");
const readPath = __ENV.UPSTREAM_READ_PATH || "";
const tokenList = (__ENV.TEST_ACCESS_TOKENS || "").trim();
const apiKey = (__ENV.SUPABASE_ANON_KEY || "").trim();

export const options = {
  discardResponseBodies: true,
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
    autonomiq_authenticated_read_latency: ["p(95)<1000"],
  },
};

function loadTokens() {
  if (!tokenList) {
    throw new Error("Set TEST_ACCESS_TOKENS to a JSON array of dedicated test-user access tokens.");
  }

  let tokens;
  try {
    tokens = JSON.parse(tokenList);
  } catch {
    throw new Error("TEST_ACCESS_TOKENS must be valid JSON.");
  }

  if (!Array.isArray(tokens) || tokens.length === 0 || tokens.some((token) => typeof token !== "string" || !token.trim())) {
    throw new Error("TEST_ACCESS_TOKENS must be a non-empty JSON array of non-empty strings.");
  }

  return tokens;
}

export function setup() {
  if (!baseUrl) {
    throw new Error("Set EDGE_BASE_URL explicitly. Production traffic is never selected implicitly.");
  }
  if (!/^https:\/\//i.test(baseUrl)) {
    throw new Error("EDGE_BASE_URL must use HTTPS.");
  }
  if (!readPath.startsWith("/rest/v1/") || !readPath.includes("select=")) {
    throw new Error("UPSTREAM_READ_PATH must be an explicitly selected, read-only Supabase REST query under /rest/v1/ with a select= parameter.");
  }
  if (!apiKey) {
    throw new Error("Set SUPABASE_ANON_KEY for the dedicated test environment.");
  }

  const tokens = loadTokens();
  const headers = {
    apikey: apiKey,
    Authorization: "Bearer " + tokens[0],
  };
  const response = http.get(baseUrl + readPath, { headers, tags: { path: "preflight-authenticated-read" } });

  if (response.status < 200 || response.status >= 300) {
    throw new Error("Authenticated read-only preflight failed with HTTP " + response.status + ". No load stage was started.");
  }

  return { tokens };
}

export default function (data) {
  const tokenIndex = (exec.vu.idInTest - 1) % data.tokens.length;
  const headers = {
    apikey: apiKey,
    Authorization: "Bearer " + data.tokens[tokenIndex],
  };

  const health = http.get(baseUrl + "/health", {
    tags: { path: "edge-health" },
  });
  edgeLatency.add(health.timings.duration);
  check(health, {
    "edge health is HTTP 200": (response) => response.status === 200,
  });

  const upstream = http.get(baseUrl + readPath, {
    headers,
    tags: { path: "authenticated-read-only" },
  });
  authenticatedReadLatency.add(upstream.timings.duration);
  check(upstream, {
    "authenticated read returns HTTP 2xx": (response) => response.status >= 200 && response.status < 300,
    "authenticated response is not cached": (response) => {
      const cacheControl = response.headers["Cache-Control"] || "";
      return cacheControl.includes("no-store") || cacheControl.includes("private");
    },
  });

  sleep(1);
}
