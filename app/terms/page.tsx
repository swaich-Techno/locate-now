import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, LocateFixed } from "lucide-react";
import "../legal.css";

export const metadata: Metadata = {
  title: "Test terms",
  description: "Locate Now initial test-release terms.",
};

export default function TermsPage() {
  return (
    <main className="legal-shell">
      <article className="legal-paper">
        <header className="legal-header">
          <Link href="/"><span><LocateFixed size={21} /></span><strong>Locate Now</strong></Link>
          <Link href="/"><ArrowLeft size={16} /> Back</Link>
        </header>
        <p className="eyebrow">TEST RELEASE TERMS</p>
        <h1>Use Locate Now responsibly.</h1>
        <p className="legal-updated">Initial test release · July 25, 2026</p>

        <div className="legal-highlight is-warning">
          <AlertTriangle size={21} />
          <p>This deployment is for evaluation. Test-mode payments are simulated, are always labeled, and do not represent a real purchase.</p>
        </div>

        <section>
          <h2>Authorized use</h2>
          <p>You may use the application only for lawful location requests involving people who understand the request and freely consent. Do not use Locate Now for covert surveillance, harassment, emergency response, or any purpose prohibited by law.</p>
        </section>
        <section>
          <h2>Account responsibility</h2>
          <p>Keep passwords and tracking links confidential, use accurate company information, and remove access when a team member no longer needs it. Company administrators are responsible for their users, link recipients, and data-entry choices.</p>
        </section>
        <section>
          <h2>Location limitations</h2>
          <p>Browser geolocation depends on device hardware, user permission, network conditions, and operating-system behavior. Mobile browsers can pause GPS when the screen locks or the page moves into the background. Locate Now is not an emergency or life-safety system.</p>
        </section>
        <section>
          <h2>Subscriptions and test billing</h2>
          <p>Plans, quotas, grace periods, add-ons, and cancellation behavior are implemented for testing. Live Stripe or Razorpay processing must remain disabled until provider credentials, prices, tax settings, policies, and the payment lifecycle have completed production review.</p>
        </section>
        <section>
          <h2>Production review required</h2>
          <p>These concise test terms are not final commercial terms. Before accepting real customers or payments, the Locate Now operator should publish legally reviewed terms covering support, refunds, service levels, privacy, acceptable use, liability, and governing law.</p>
        </section>
      </article>
    </main>
  );
}
