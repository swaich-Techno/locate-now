import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ChevronRight, FileText } from "lucide-react";
import {
  getActiveSession,
  getCompanyVerificationStatus,
} from "@/lib/auth";
import { listInvoicesForCompany } from "@/lib/billing/service";
import { WorkspaceFrame } from "@/components/workspace-frame";
import "../billing.css";

export const metadata: Metadata = {
  title: "Invoices",
  description: "View and print your Locate Now invoices.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

function money(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
  }).format(amount);
}

function date(value: unknown) {
  return new Date(String(value)).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default async function InvoiceListPage() {
  const session = await getActiveSession();
  if (!session) redirect("/login?next=%2Fdashboard%2Fbilling%2Finvoices");
  if (session.role === "SUPER_ADMIN") redirect("/admin/billing#invoices");
  if (!session.companyId || session.role !== "COMPANY_ADMIN") {
    redirect("/dashboard");
  }
  if (!session.emailVerifiedAt) {
    redirect("/verify-email?next=%2Fdashboard%2Fbilling%2Finvoices");
  }
  if (
    (await getCompanyVerificationStatus(session.companyId)) !== "VERIFIED"
  ) {
    redirect("/dashboard/verification");
  }

  const invoices = await listInvoicesForCompany(session.companyId);

  return (
    <WorkspaceFrame
      user={session}
      active="billing"
      verificationStatus="VERIFIED"
    >
      <div className="billing-page">
        <header className="billing-heading invoice-list-heading">
          <div>
            <p className="eyebrow">BILLING RECORDS</p>
            <h1>Invoices</h1>
            <p>View issued billing records and print or save them as PDF.</p>
          </div>
          <Link className="invoice-list-back" href="/dashboard/billing">
            <ArrowLeft size={16} /> Back to billing
          </Link>
        </header>

        <section className="history-card">
          <div className="section-card-heading">
            <div>
              <small>COMPANY INVOICES</small>
              <h2>Invoice history</h2>
            </div>
            <span className="tax-label">{invoices.length} records</span>
          </div>
          <div className="billing-table-wrap">
            <table className="billing-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Issue date</th>
                  <th>Due date</th>
                  <th>Status</th>
                  <th>Total</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={String(invoice._id)}>
                    <td>
                      <FileText size={16} />
                      <strong>{String(invoice.invoiceNumber)}</strong>
                    </td>
                    <td>{date(invoice.issueDate)}</td>
                    <td>{date(invoice.dueDate)}</td>
                    <td>
                      <span
                        className={`table-status status-${String(
                          invoice.status,
                        ).toLowerCase()}`}
                      >
                        {String(invoice.status)}
                      </span>
                    </td>
                    <td>
                      {money(Number(invoice.total), String(invoice.currency))}
                    </td>
                    <td>
                      <Link
                        href={`/dashboard/billing/invoices/${String(
                          invoice._id,
                        )}`}
                      >
                        View <ChevronRight size={15} />
                      </Link>
                    </td>
                  </tr>
                ))}
                {!invoices.length ? (
                  <tr>
                    <td colSpan={6} className="table-empty">
                      No invoices have been created yet.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </WorkspaceFrame>
  );
}
