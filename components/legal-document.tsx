import Link from "next/link";
import { ArrowLeft, Scale, ShieldAlert } from "lucide-react";
import { Brand } from "@/components/brand";
import {
  type LegalPolicy,
  publicLegalLinks,
} from "@/lib/legal-policies";

export function LegalDocument({ policy }: { policy: LegalPolicy }) {
  return (
    <main className="legal-shell">
      <article className="legal-paper">
        <header className="legal-header">
          <Brand compact />
          <Link href="/">
            <ArrowLeft aria-hidden="true" size={16} />
            Back to Locate Now
          </Link>
        </header>

        <p className="eyebrow">{policy.eyebrow}</p>
        <h1>{policy.title}</h1>
        <p className="legal-updated">
          Last updated July 29, 2026 · Counsel review required
        </p>

        <div className="legal-highlight is-warning">
          <Scale aria-hidden="true" size={21} />
          <p>
            This is a production-oriented policy structure, not final legal
            advice. Qualified counsel must confirm the operator identity,
            contacts, jurisdictions, and enforceable terms before commercial
            launch.
          </p>
        </div>

        <p className="legal-intro">{policy.summary}</p>

        {policy.sections.map((section) => (
          <section key={section.heading}>
            <h2>{section.heading}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {section.bullets ? (
              <ul>
                {section.bullets.map((item) => (
                  <li key={item}>
                    <ShieldAlert aria-hidden="true" size={16} />
                    {item}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}

        <nav className="legal-index" aria-label="Legal and policy pages">
          <strong>Legal and policy index</strong>
          <div>
            {publicLegalLinks.map((link) => (
              <Link href={link.href} key={link.href}>
                {link.label}
              </Link>
            ))}
          </div>
        </nav>
      </article>
    </main>
  );
}
