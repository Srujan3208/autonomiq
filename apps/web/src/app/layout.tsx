import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AUTONOMIQ — AI-native workflow automation",
  description: "Design workflows. Deploy intelligent automation.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
