import type { MetadataRoute } from "next";

const site = "https://autonomiq-nu.vercel.app";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/features", "/login", "/signup", "/forgot-password"],
      disallow: [
        "/",
        "/api/",
        "/auth/",
        "/website-audits",
        "/settings",
        "/credentials",
        "/executions",
        "/integrations",
        "/workflows",
        "/ai-builder",
      ],
    },
    sitemap: site + "/sitemap.xml",
    host: site,
  };
}
