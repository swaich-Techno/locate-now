import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, LocateFixed, ShieldCheck } from "lucide-react";
import "../legal.css";

export const metadata: Metadata = {
  title: "Privacy notice",
  description: "Locate Now privacy and location-sharing notice.",
};

export default function PrivacyPage() {
  return (
    <main className="legal-shell">
      <article className="legal-paper">
        <header className="legal-header">
          <Link href="/"><span><LocateFixed size={21} /></span><strong>Locate Now</strong></Link>
          <Link href="/"><ArrowLeft size={16} /> Back</Link>
        </header>
        <p className="eyebrow">PRIVACY NOTICE</p>
        <h1>Clear consent. Limited collection.</h1>
        <p className="legal-updated">Initial test release · July 25, 2026</p>

        <div className="legal-highlight">
          <ShieldCheck size={21} />
          <p>Locate Now sends location only after a person opens a secure request and chooses to start sharing. Browser tracking can be ended at any time.</p>
        </div>

        <section>
          <h2>What this test application collects</h2>
          <p>Company accounts store names, work email addresses, password hashes, roles, branches, billing records, and audit events. Tracking requests may store a driver or contact name, optional phone or unit label, GPS coordinates, accuracy, heading, speed, timestamps, and an anonymous device identifier.</p>
        </section>
        <section>
          <h2>Why location is used</h2>
          <p>Location data is used to fulfill a specific tracking request and show authorized dispatch users a current operational view. Creating a request does not automatically activate GPS; the recipient must approve browser permission and start sharing.</p>
        </section>
        <section>
          <h2>Retention and deletion</h2>
          <p>Location pings receive an automatic expiration date based on the company plan. The default is seven days; eligible plans can use other configured periods. Billing and security records may be retained separately for audit and accounting purposes.</p>
        </section>
        <section>
          <h2>Security and access</h2>
          <p>Tracking links use high-entropy tokens stored as one-way hashes. Company data is tenant-scoped on the server, sessions use HTTP-only cookies, and billing limits are enforced by server APIs. Anyone who receives an active tracking link can use that link, so it should be shared only with the intended recipient.</p>
        </section>
        <section>
          <h2>Important test-release notice</h2>
          <p>This page describes the implemented test application and is not a substitute for a jurisdiction-specific privacy policy, data-processing agreement, or legal review. Before public production use, the Locate Now operator should publish finalized controller/contact information and complete applicable regulatory review.</p>
        </section>
      </article>
    </main>
  );
}
