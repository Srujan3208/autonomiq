import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import "./features.css";

export const metadata: Metadata = {
  title: "AI Workflow Automation, Agents & Website Testing",
  description: "AUTONOMIQ brings AI agents, visual workflow automation, app integrations and live website quality testing into one workspace.",
  alternates: { canonical: "/features" },
  openGraph: {
    title: "AUTONOMIQ — Build, automate and test with AI",
    description: "Create AI-powered workflows, connect your tools and test websites across real device viewports.",
    url: "https://autonomiq-nu.vercel.app/features",
    type: "website",
  },
};

const productSchema = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "AUTONOMIQ",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description: "An AI workflow automation workspace for agents, integrations, orchestration and website quality testing.",
  url: "https://autonomiq-nu.vercel.app/features",
};

const capabilities = [
  { number: "01", title: "Visual workflow builder", description: "Design multi-step automations with triggers, logic, API requests, data operations and connected services." },
  { number: "02", title: "AI agents and orchestration", description: "Configure AI agents to reason through tasks and coordinate approved tools with controlled execution." },
  { number: "03", title: "Connected integrations", description: "Bring APIs and external services into one workspace, then monitor runs and execution history." },
  { number: "04", title: "Website Lab", description: "Inspect public websites in a browser, review safe interactions and measure responsive layouts across device viewports." },
];

export default function FeaturesPage() {
  return (
    <main className="marketing-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(productSchema) }} />
      <header className="marketing-nav">
        <Link href="/features" className="marketing-brand"><Image src="/autonomiq-mark.svg" alt="" width={30} height={30} priority/> AUTONOMIQ</Link>
        <nav aria-label="Main navigation"><a href="#capabilities">Capabilities</a><a href="#security">Security</a></nav>
        <div className="marketing-nav-actions"><Link href="/login">Sign in</Link><Link href="/signup" className="marketing-cta">Get started <span>↗</span></Link></div>
      </header>

      <section className="marketing-hero">
        <div className="marketing-orbit marketing-orbit-one"/><div className="marketing-orbit marketing-orbit-two"/>
        <div className="marketing-eyebrow"><i/> AI AUTOMATION WORKSPACE</div>
        <h1>Build smarter workflows.<br/><span>Make work move.</span></h1>
        <p>Design visual automations, orchestrate AI agents, connect your tools and test websites from one secure workspace.</p>
        <div className="marketing-hero-actions"><Link href="/signup" className="marketing-cta">Create your workspace <span>↗</span></Link><Link href="/login" className="marketing-secondary">Explore your workspace</Link></div>
        <div className="marketing-trustline"><span/> Visual automation <b>·</b> AI agents <b>·</b> Website quality testing</div>
      </section>

      <section id="capabilities" className="marketing-capabilities">
        <div className="marketing-section-head"><span>ONE WORKSPACE · MANY POSSIBILITIES</span><h2>From first trigger to verified result.</h2><p>Build, connect, execute and improve without stitching together disconnected tools.</p></div>
        <div className="marketing-grid">
          {capabilities.map(item => <article key={item.number}><span>{item.number}</span><h3>{item.title}</h3><p>{item.description}</p></article>)}
        </div>
      </section>

      <section id="security" className="marketing-security">
        <div><span>BUILT WITH SAFETY IN MIND</span><h2>Automation with visibility and control.</h2><p>Review execution history, inspect website-test evidence and apply account protections including rate-limited sign-in and account-level access controls.</p></div>
        <ul><li>Workspace-scoped data access</li><li>Rate-limited authentication flows</li><li>Account security controls</li><li>Session activity audit records</li><li>Responsive website test evidence</li></ul>
      </section>

      <footer className="marketing-footer"><Link href="/features" className="marketing-brand"><Image src="/autonomiq-mark.svg" alt="" width={30} height={30}/> AUTONOMIQ</Link><span>AI workflow automation and website quality testing.</span><div><Link href="/login">Sign in</Link><Link href="/signup">Create account</Link></div></footer>
    </main>
  );
}
