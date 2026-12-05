import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy & Security",
  description: "How AUTONOMIQ handles account, security and automation data.",
};

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[var(--background)] px-5 py-12 text-[var(--foreground)]">
      <article className="mx-auto max-w-3xl space-y-8">
        <header className="space-y-3">
          <Link href="/features" className="text-sm text-violet-600 hover:underline">← Back to AUTONOMIQ</Link>
          <p className="text-xs font-semibold tracking-[0.18em] text-violet-600">AUTONOMIQ</p>
          <h1 className="text-3xl font-bold">Privacy & Security</h1>
          <p className="text-sm text-[var(--muted-foreground)]">A plain-language summary of security telemetry and data handling currently implemented in AUTONOMIQ.</p>
        </header>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Security and IP telemetry</h2>
          <p>When you are signed in, AUTONOMIQ processes the network IP address supplied by its hosting edge to create a keyed HMAC fingerprint. The raw IP address is not written to the AUTONOMIQ application database.</p>
          <p>The fingerprint is associated with your account to help identify repeated access from the same network and investigate account-security events. A keyed fingerprint is pseudonymous data; it is not anonymous data.</p>
          <p>We also store a keyed fingerprint of your browser user-agent, the most recently visited path (with obvious identifier-like path segments removed), first and last observation times, and an observation counter. Telemetry is updated at most once per five-minute window for each account/IP pair.</p>
          <p>IP telemetry expires 90 days after the latest observation. An automated daily database task removes expired records.</p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Password security checks</h2>
          <p>During password creation and password reset, the password is checked against a local blocklist and the Have I Been Pwned Pwned Passwords range service. The external check uses a five-character SHA-1 hash prefix (k-anonymity); the full password and full hash are not sent to that service. If the breach-check service is unavailable, password creation or change fails closed rather than silently skipping the check.</p>
          <p>Passwords are handled by the authentication service and are not stored in AUTONOMIQ application logs.</p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Automation and connected services</h2>
          <p>When you use integrations, browser testing, AI providers, or file-generation features, the data needed to perform that task may be processed by the providers you connect or select. Do not connect accounts or submit information unless you are authorized to do so.</p>
          <p>Website Lab stores audit results and screenshots in private storage associated with your workspace. Credentials supplied for an authorized website audit are handled through the protected audit handoff and should be limited to dedicated test accounts.</p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Access and retention</h2>
          <p>IP telemetry is protected by row-level security so an authenticated user can read only their own telemetry rows. Raw IP addresses are not exposed in the application UI. Other account, workflow, integration and audit data may have separate retention rules.</p>
          <p>This page describes the current implementation, not a complete legal privacy notice. Before opening AUTONOMIQ to the public, the operator should add the legal entity/contact details, applicable jurisdiction, lawful basis, user-rights process, and provider-specific retention terms after legal review.</p>
        </section>

        <footer className="border-t border-[var(--border)] pt-5 text-sm text-[var(--muted-foreground)]">
          <Link href="/login" className="text-violet-600 hover:underline">Sign in</Link>
          <span className="mx-2">·</span>
          <Link href="/signup" className="text-violet-600 hover:underline">Create an account</Link>
        </footer>
      </article>
    </main>
  );
}
