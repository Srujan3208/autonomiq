import type { Metadata, Viewport } from "next";
import "./globals.css";

export const dynamic = "force-dynamic";

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export const metadata: Metadata = {
  metadataBase: new URL("https://autonomiq-nu.vercel.app"),
  title: { default: "AUTONOMIQ — AI workflow automation platform", template: "%s | AUTONOMIQ" },
  description: "Build AI agents, automate business workflows, connect integrations and test websites with AUTONOMIQ.",
  applicationName: "AUTONOMIQ",
  keywords: ["AI workflow automation", "AI agents", "no-code automation", "business process automation", "website testing", "workflow builder", "AI automation platform"],
  alternates: { canonical: "/" },
  openGraph: { type: "website", siteName: "AUTONOMIQ", title: "AUTONOMIQ — AI workflow automation platform", description: "Build AI agents, automate business workflows and test websites with AUTONOMIQ.", url: "https://autonomiq-nu.vercel.app/features", images: [{ url: "/icon.svg", width: 512, height: 512, alt: "AUTONOMIQ" }] },
  twitter: { card: "summary", title: "AUTONOMIQ — AI workflow automation platform", description: "Build AI agents and automate workflows with AUTONOMIQ.", images: ["/icon.svg"] },
  icons: { icon: "/icon.svg", shortcut: "/icon.svg", apple: "/icon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
