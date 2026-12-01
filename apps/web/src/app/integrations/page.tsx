import Link from "next/link";
import { ArrowLeft, Boxes } from "lucide-react";
import IntegrationsPanel from "@/components/integrations-panel";

export default function IntegrationsPage() {
  return (
    <main className="integrations-page">
      <div className="integrations-page-inner">
        <Link href="/" className="integrations-back"><ArrowLeft size={14}/> Workspace</Link>
        <header className="integrations-page-head">
          <div>
            <div className="eyebrow"><i/> AUTONOMIQ · WORKSPACE</div>
            <h1>Integrations</h1>
            <p>Connect the services your workflows rely on. Manage access from one secure workspace.</p>
          </div>
          <div className="integration-provider-icon"><Boxes size={22}/></div>
        </header>
        <IntegrationsPanel/>
      </div>
    </main>
  );
}
