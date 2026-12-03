import type { MetadataRoute } from "next";

const site = "https://autonomiq-nu.vercel.app";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return [
    { url: site + "/features", lastModified, changeFrequency: "weekly", priority: 1 },
    { url: site + "/login", lastModified, changeFrequency: "monthly", priority: 0.6 },
    { url: site + "/signup", lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: site + "/forgot-password", lastModified, changeFrequency: "yearly", priority: 0.2 },
  ];
}
