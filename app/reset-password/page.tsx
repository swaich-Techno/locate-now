import type { Metadata } from "next";
import { LockKeyhole, ShieldCheck } from "lucide-react";
import { Brand } from "@/components/brand";
import { PasswordResetConfirmForm } from "@/components/password-reset-forms";
import styles from "@/components/password-reset.module.css";

export const metadata: Metadata = {
  title: "Choose a new password | Locate Now",
  description: "Choose a new password for your Locate Now account.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type ResetPasswordPageProps = {
  searchParams: Promise<{ token?: string | string[] }>;
};

function firstQueryValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const query = await searchParams;
  const token = firstQueryValue(query.token);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Brand />
      </header>

      <div className={styles.content}>
        <section className={styles.card} aria-labelledby="new-password-title">
          <span className={styles.icon} aria-hidden="true">
            <LockKeyhole size={25} strokeWidth={1.9} />
          </span>
          <p className={styles.eyebrow}>Secure reset</p>
          <h1 id="new-password-title">Choose a new password.</h1>
          <p className={styles.intro}>
            A successful reset signs out existing sessions so only the new
            password can access your workspace.
          </p>
          <PasswordResetConfirmForm token={token} />
        </section>

        <p className={styles.securityNote}>
          <ShieldCheck aria-hidden="true" size={17} />
          Locate Now never stores the reset link itself and will never ask you
          to share it.
        </p>
      </div>
    </main>
  );
}
