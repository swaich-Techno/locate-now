import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, FileText, LocateFixed, ShieldCheck } from "lucide-react";
import {
  getActiveSession,
  getCompanyVerificationStatus,
} from "@/lib/auth";
import { getInvoiceForCompany } from "@/lib/billing/service";
import { PrintButton } from "@/components/print-button";
import "../../invoice.css";

export const metadata: Metadata = {
  title: "Invoice",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type InvoiceItem = {
  _id: unknown;
  type: string;
  description: string;
  quantity: number;
  unitAmount: number;
  amount: number;
};

function money(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    minimumFractionDigits: currency === "INR" ? 0 : 2,
  }).format(amount);
}

function date(value: unknown) {
  return new Date(String(value)).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export default async function InvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getActiveSession();
  if (!session) redirect("/login");
  if (!session.companyId || session.role !== "COMPANY_ADMIN") redirect("/dashboard");
  if (!session.emailVerifiedAt) {
    redirect("/verify-email?next=%2Fdashboard%2Fbilling");
  }
  if (
    (await getCompanyVerificationStatus(session.companyId)) !==
    "VERIFIED"
  ) {
    redirect("/dashboard/verification");
  }
  const { id } = await params;

  let record: Record<string, unknown> & { items: InvoiceItem[] };
  try {
    record = (await getInvoiceForCompany(id, session.companyId)) as unknown as typeof record;
  } catch {
    notFound();
  }

  const currency = String(record.currency);
  return (
    <main className="invoice-shell">
      <div className="invoice-actions">
        <Link href="/dashboard/billing"><ArrowLeft size={17} /> Back to billing</Link>
        <PrintButton />
      </div>

      <article className="invoice-paper">
        {Boolean(record.isTest) && <div className="invoice-test-banner">TEST TRANSACTION — NO REAL PAYMENT</div>}
        <header className="invoice-header">
          <div className="invoice-brand">
            <span><LocateFixed size={24} /></span>
            <div><strong>Locate Now</strong><small>Live location subscription services</small></div>
          </div>
          <div className="invoice-title"><FileText size={22} /><div><small>INVOICE</small><strong>{String(record.invoiceNumber)}</strong></div></div>
        </header>

        <section className="invoice-meta">
          <div>
            <small>BILL TO</small>
            <strong>{String(record.companyName)}</strong>
            <p>{String(record.billingAddress || "Billing address not provided")}</p>
            {record.taxIdentificationNumber ? <span>Tax ID: {String(record.taxIdentificationNumber)}</span> : null}
          </div>
          <dl>
            <div><dt>Issue date</dt><dd>{date(record.createdAt)}</dd></div>
            <div><dt>Billing period</dt><dd>{date(record.billingPeriodStart)} – {date(record.billingPeriodEnd)}</dd></div>
            <div><dt>Payment status</dt><dd className={`invoice-status status-${String(record.paymentStatus).toLowerCase()}`}>{String(record.paymentStatus)}</dd></div>
            {record.paymentReference ? <div><dt>Payment reference</dt><dd>{String(record.paymentReference)}</dd></div> : null}
          </dl>
        </section>

        <div className="invoice-table-wrap">
          <table className="invoice-table">
            <thead><tr><th>Description</th><th>Type</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead>
            <tbody>
              {record.items.map((item) => (
                <tr key={String(item._id)}>
                  <td><strong>{item.description}</strong></td>
                  <td>{item.type.replaceAll("_", " ")}</td>
                  <td>{item.quantity}</td>
                  <td>{money(item.unitAmount, currency)}</td>
                  <td>{money(item.amount, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section className="invoice-summary">
          <div className="invoice-note">
            <ShieldCheck size={18} />
            <p>Tax-ready structured record. Local tax compliance is not claimed until configuration is reviewed by a qualified professional.</p>
          </div>
          <dl>
            <div><dt>Base amount</dt><dd>{money(Number(record.baseAmount), currency)}</dd></div>
            <div><dt>Discount</dt><dd>−{money(Number(record.discount), currency)}</dd></div>
            <div><dt>Overage</dt><dd>{money(Number(record.overageCharges), currency)}</dd></div>
            <div><dt>Add-ons</dt><dd>{money(Number(record.addOnCharges), currency)}</dd></div>
            <div><dt>Tax</dt><dd>{money(Number(record.tax), currency)}</dd></div>
            <div className="invoice-total"><dt>Total</dt><dd>{money(Number(record.total), currency)}</dd></div>
          </dl>
        </section>

        <footer className="invoice-footer">
          <span>Locate Now</span>
          <span>Generated {new Date().toLocaleString()}</span>
        </footer>
      </article>
    </main>
  );
}
