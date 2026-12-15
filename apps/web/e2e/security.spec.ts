import { test, expect } from "@playwright/test";

const publicPages = ["/features", "/login", "/signup", "/forgot-password", "/privacy", "/website-audits/guide"];

test("public pages render at mobile and desktop sizes without uncaught browser errors", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    for (const path of publicPages) {
      const response = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(response, path).not.toBeNull();
      expect(response!.status(), path).toBe(200);
      await expect(page.locator("body")).toBeVisible();
      const layout = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
        title: document.title,
      }));
      expect(layout.title.length, path + " title").toBeGreaterThan(0);
      expect(layout.width, path + " horizontal overflow").toBeLessThanOrEqual(layout.viewport + 2);
    }
  }
  expect(pageErrors).toEqual([]);
});

test("each HTML response has a fresh nonce-based restrictive CSP and baseline security headers", async ({ request }) => {
  const first = await request.get("/login");
  const second = await request.get("/login");
  expect(first.status()).toBe(200);
  expect(second.status()).toBe(200);

  const csp1 = first.headers()["content-security-policy"] || "";
  const csp2 = second.headers()["content-security-policy"] || "";
  const nonce1 = csp1.match(/'nonce-([^']+)'/)?.[1];
  const nonce2 = csp2.match(/'nonce-([^']+)'/)?.[1];
  expect(nonce1).toBeTruthy();
  expect(nonce2).toBeTruthy();
  expect(nonce1).not.toBe(nonce2);
  expect(csp1).toContain("script-src-attr 'none'");
  expect(csp1).toContain("object-src 'none'");
  expect(csp1).toContain("base-uri 'self'");
  expect(csp1).not.toContain("script-src 'self' 'unsafe-inline'");
  expect(csp1).not.toContain("'unsafe-eval'");
  const edgeOrigin = "https://autonomiq-edge.trean-ai-edge.workers.dev";
  expect(csp1).toContain("connect-src 'self' " + edgeOrigin + " wss://autonomiq-edge.trean-ai-edge.workers.dev");
  expect(csp1).toContain("frame-src 'self' https://accounts.google.com " + edgeOrigin);
  expect(csp1).not.toContain("connect-src 'self' https: wss:");
  expect(csp1).not.toContain("https://*.supabase.co");
  const imgSrc = csp1.split(";").find((directive) => directive.trim().startsWith("img-src")) || "";
  expect(imgSrc).toContain(edgeOrigin);
  expect(imgSrc).not.toMatch(/[ ]https:(?:[ ]|$)/);

  const headers = first.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["strict-transport-security"]).toContain("max-age=31536000");
  expect(headers["cross-origin-resource-policy"]).toBe("same-origin");
});

test("protected APIs reject unauthenticated access", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(401);
  const workflows = await request.get("/api/workflows");
  expect(workflows.status()).toBe(401);
  const aiPlan = await request.post("/api/ai/plan", { data: { prompt: "Create a daily workflow" } });
  expect(aiPlan.status()).toBe(401);
  const aiJobs = await request.get("/api/ai/jobs?jobId=00000000-0000-4000-8000-000000000000");
  expect(aiJobs.status()).toBe(401);
});

test("login next parameter cannot navigate the browser to an external origin", async ({ page }) => {
  await page.goto("/login?next=https%3A%2F%2Fevil.example");
  expect(new URL(page.url()).origin).toBe(new URL(process.env.AUTONOMIQ_BASE_URL || "https://autonomiq-nu.vercel.app").origin);
});
