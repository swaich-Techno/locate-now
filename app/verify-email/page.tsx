import type { Metadata } from "next";
import { MailCheck, ShieldCheck } from "lucide-react";
import { Brand } from "@/components/brand";
import { EmailVerificationClient } from "@/components/email-verification";
import styles from "@/components/password-reset.module.css";
import { getActiveSession } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Verify work email | Locate Now",
  description:
    "Verify your Locate Now work email with a secure, single-use link.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

type VerifyEmailPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

function safeNextPath(value: string | string[] | undefined): string {
  const candidate = (
    Array.isArray(value) ? value[0] : value
  )?.trim();
  if (
    !candidate ||
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.includes("\\") ||
    candidate.length > 500
  ) {
    return "/dashboard/verification";
  }
  return candidate;
}

export default async function VerifyEmailPage({
  searchParams,
}: VerifyEmailPageProps) {
  const [session, query] = await Promise.all([
    getActiveSession(),
    searchParams,
  ]);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Brand />
      </header>

      <div className={styles.content}>
        <section
          className={styles.card}
          aria-labelledby="verify-email-title"
        >
          <span className={styles.icon} aria-hidden="true">
            <MailCheck size={25} strokeWidth={1.9} />
          </span>
          <p className={styles.eyebrow}>Account verification</p>
          <h1 id="verify-email-title">Verify your work email.</h1>
          <p className={styles.intro}>
            Email verification protects your business identity and is
            required before business review, trial activation, or live
            dispatch access.
          </p>
          <EmailVerificationClient
            accountEmail={session?.email}
            initialVerified={Boolean(session?.emailVerifiedAt)}
            nextPath={safeNextPath(query.next)}
          />
        </section>

        <p className={styles.securityNote}>
          <ShieldCheck aria-hidden="true" size={17} />
          Links are stored only as secure hashes, expire automatically, and
          can be used once. Locate Now never asks you to share the link.
        </p>
      </div>
    </main>
  );
}
