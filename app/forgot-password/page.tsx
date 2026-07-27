import type { Metadata } from "next";
import { KeyRound, ShieldCheck } from "lucide-react";
import { Brand } from "@/components/brand";
import { PasswordResetRequestForm } from "@/components/password-reset-forms";
import styles from "@/components/password-reset.module.css";

export const metadata: Metadata = {
  title: "Forgot password | Locate Now",
  description: "Request a secure Locate Now password reset link.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ForgotPasswordPage() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Brand />
      </header>

      <div className={styles.content}>
        <section className={styles.card} aria-labelledby="reset-request-title">
          <span className={styles.icon} aria-hidden="true">
            <KeyRound size={25} strokeWidth={1.9} />
          </span>
          <p className={styles.eyebrow}>Account recovery</p>
          <h1 id="reset-request-title">Reset your password securely.</h1>
          <p className={styles.intro}>
            Enter your work email. For your privacy, we show the same response
            whether or not an account matches.
          </p>
          <PasswordResetRequestForm />
        </section>

        <p className={styles.securityNote}>
          <ShieldCheck aria-hidden="true" size={17} />
          Reset links are single-use, stored only as secure hashes, and expire
          after 30 minutes.
        </p>
      </div>
    </main>
  );
}
