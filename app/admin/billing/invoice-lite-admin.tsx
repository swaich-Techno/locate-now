"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";

type Company = {
  _id: string;
  name: string;
  billingEmail: string;
  countryCode: string;
};

type LineItem = {
  description: string;
  quantity: number;
  unitAmount: number;
};

type Invoice = {
  _id: string;
  companyId: string;
  invoiceNumber: string;
  billingCompanyName: string;
  billingEmail: string;
  countryCode: string;
  currency: "USD" | "CAD" | "INR";
  status: "DRAFT" | "ISSUED" | "PAID" | "OVERDUE" | "VOID";
  issueDate: string;
  dueDate: string;
  subtotal: number;
  taxAmount: number;
  total: number;
  paymentMethod: "MANUAL" | "STRIPE" | "RAZORPAY" | "TEST";
  paymentInstructions?: string;
  paymentReference?: string;
  notes?: string;
  items: Array<LineItem & { _id: string }>;
};

type InvoiceForm = {
  companyId: string;
  billingCompanyName: string;
  billingEmail: string;
  countryCode: string;
  currency: "USD" | "CAD" | "INR";
  issueDate: string;
  dueDate: string;
  taxAmount: number;
  paymentMethod: "MANUAL" | "STRIPE" | "RAZORPAY" | "TEST";
  paymentInstructions: string;
  paymentReference: string;
  notes: string;
  lineItems: LineItem[];
};

type ApiEnvelope<T> = {
  ok: boolean;
  data?: T;
  error?: { message?: string };
};

function dateInput(days = 0) {
  const value = new Date();
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function initialForm(company?: Company): InvoiceForm {
  return {
    companyId: company?._id ?? "",
    billingCompanyName: company?.name ?? "",
    billingEmail: company?.billingEmail ?? "",
    countryCode: company?.countryCode ?? "US",
    currency: company?.countryCode === "IN" ? "INR" : company?.countryCode === "CA" ? "CAD" : "USD",
    issueDate: dateInput(),
    dueDate: dateInput(14),
    taxAmount: 0,
    paymentMethod: "MANUAL",
    paymentInstructions: "",
    paymentReference: "",
    notes: "",
    lineItems: [{ description: "", quantity: 1, unitAmount: 0 }],
  };
}

async function invoiceApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/billing/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!response.ok || !payload?.ok || payload.data === undefined) {
    throw new Error(payload?.error?.message ?? "Invoice action failed.");
  }
  return payload.data;
}

function money(value: number, currency: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency }).format(value);
}

export function InvoiceLiteAdmin({ companies }: { companies: Company[] }) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [form, setForm] = useState<InvoiceForm>(() => initialForm(companies[0]));
  const [editingId, setEditingId] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  const loadInvoices = useCallback(async () => {
    setInvoices(await invoiceApi<Invoice[]>("admin/invoices"));
  }, []);

  useEffect(() => {
    let active = true;
    void invoiceApi<Invoice[]>("admin/invoices")
      .then((records) => {
        if (active) setInvoices(records);
      })
      .catch((error: unknown) => {
        if (active) {
          setMessage(
            error instanceof Error
              ? error.message
              : "Invoices could not be loaded.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const selectCompany = (companyId: string) => {
    const company = companies.find((item) => item._id === companyId);
    setForm((current) => ({
      ...current,
      companyId,
      billingCompanyName: company?.name ?? current.billingCompanyName,
      billingEmail: company?.billingEmail ?? current.billingEmail,
      countryCode: company?.countryCode ?? current.countryCode,
      currency: company?.countryCode === "IN" ? "INR" : company?.countryCode === "CA" ? "CAD" : "USD",
    }));
  };

  const updateLine = (index: number, changes: Partial<LineItem>) => {
    setForm((current) => ({
      ...current,
      lineItems: current.lineItems.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...changes } : item,
      ),
    }));
  };

  const reset = () => {
    setEditingId("");
    setForm(initialForm(companies[0]));
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(editingId || "create");
    setMessage("");
    const { companyId, ...draft } = form;
    try {
      await invoiceApi(
        editingId ? `admin/invoices/${editingId}` : "admin/invoices",
        {
          method: editingId ? "PATCH" : "POST",
          body: JSON.stringify(
            editingId ? { action: "EDIT", ...draft } : { companyId, ...draft },
          ),
        },
      );
      setMessage(editingId ? "Draft invoice updated." : "Draft invoice created.");
      reset();
      await loadInvoices();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invoice could not be saved.");
    } finally {
      setBusy("");
    }
  };

  const mutate = async (invoiceId: string, body: Record<string, unknown>) => {
    setBusy(invoiceId);
    setMessage("");
    try {
      await invoiceApi(`admin/invoices/${invoiceId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setMessage("Invoice updated.");
      await loadInvoices();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invoice could not be updated.");
    } finally {
      setBusy("");
    }
  };

  const edit = (invoice: Invoice) => {
    setEditingId(invoice._id);
    setForm({
      companyId: String(invoice.companyId),
      billingCompanyName: invoice.billingCompanyName,
      billingEmail: invoice.billingEmail,
      countryCode: invoice.countryCode,
      currency: invoice.currency,
      issueDate: String(invoice.issueDate).slice(0, 10),
      dueDate: String(invoice.dueDate).slice(0, 10),
      taxAmount: invoice.taxAmount,
      paymentMethod: invoice.paymentMethod ?? "MANUAL",
      paymentInstructions: invoice.paymentInstructions ?? "",
      paymentReference: invoice.paymentReference ?? "",
      notes: invoice.notes ?? "",
      lineItems: invoice.items.map((item) => ({
        description: item.description,
        quantity: item.quantity,
        unitAmount: item.unitAmount,
      })),
    });
    document.getElementById("invoice-editor")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section id="invoices" className="ln-admin-section">
      <header className="ln-admin-section-heading">
        <div>
          <p className="ln-admin-eyebrow">Invoice Lite</p>
          <h2>Company invoices</h2>
          <p>Create, issue, record payment, void, and reference lightweight invoices.</p>
        </div>
      </header>

      {message ? <div className="ln-admin-message is-info" role="status"><span>{message}</span></div> : null}

      <details id="invoice-editor" className="ln-admin-operation" open={Boolean(editingId)}>
        <summary>{editingId ? "Edit draft invoice" : "Create draft invoice"}</summary>
        <form className="ln-invoice-form" onSubmit={save}>
          <label>Company<select value={form.companyId} onChange={(event) => selectCompany(event.currentTarget.value)} disabled={Boolean(editingId)} required><option value="">Choose company</option>{companies.map((company) => <option key={company._id} value={company._id}>{company.name}</option>)}</select></label>
          <label>Billing company<input value={form.billingCompanyName} onChange={(event) => setForm({ ...form, billingCompanyName: event.currentTarget.value })} required /></label>
          <label>Billing email<input type="email" value={form.billingEmail} onChange={(event) => setForm({ ...form, billingEmail: event.currentTarget.value })} required /></label>
          <label>Country code<input value={form.countryCode} maxLength={2} onChange={(event) => setForm({ ...form, countryCode: event.currentTarget.value.toUpperCase() })} required /></label>
          <label>Currency<select value={form.currency} onChange={(event) => setForm({ ...form, currency: event.currentTarget.value as InvoiceForm["currency"] })}>{["USD", "CAD", "INR"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label>Issue date<input type="date" value={form.issueDate} onChange={(event) => setForm({ ...form, issueDate: event.currentTarget.value })} required /></label>
          <label>Due date<input type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.currentTarget.value })} required /></label>
          <label>Tax amount<input type="number" min="0" step="0.01" value={form.taxAmount} onChange={(event) => setForm({ ...form, taxAmount: Number(event.currentTarget.value) })} /></label>
          <label>Payment method<select value={form.paymentMethod} onChange={(event) => setForm({ ...form, paymentMethod: event.currentTarget.value as InvoiceForm["paymentMethod"] })}>{["MANUAL", "STRIPE", "RAZORPAY", "TEST"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label className="is-wide">Payment instructions<textarea value={form.paymentInstructions} onChange={(event) => setForm({ ...form, paymentInstructions: event.currentTarget.value })} /></label>
          <label className="is-wide">Notes<textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.currentTarget.value })} /></label>
          <div className="ln-invoice-lines is-wide">
            <strong>Line items</strong>
            {form.lineItems.map((item, index) => (
              <div key={index}>
                <input aria-label={`Line ${index + 1} description`} placeholder="Description" value={item.description} onChange={(event) => updateLine(index, { description: event.currentTarget.value })} required />
                <input aria-label={`Line ${index + 1} quantity`} type="number" min="0.01" step="0.01" value={item.quantity} onChange={(event) => updateLine(index, { quantity: Number(event.currentTarget.value) })} required />
                <input aria-label={`Line ${index + 1} unit amount`} type="number" min="0" step="0.01" value={item.unitAmount} onChange={(event) => updateLine(index, { unitAmount: Number(event.currentTarget.value) })} required />
                <button type="button" disabled={form.lineItems.length === 1} onClick={() => setForm({ ...form, lineItems: form.lineItems.filter((_, itemIndex) => itemIndex !== index) })}>Remove</button>
              </div>
            ))}
            <button type="button" onClick={() => setForm({ ...form, lineItems: [...form.lineItems, { description: "", quantity: 1, unitAmount: 0 }] })}>Add line item</button>
          </div>
          <div className="ln-invoice-form-actions is-wide">
            {editingId ? <button type="button" className="ln-admin-button is-ghost" onClick={reset}>Cancel</button> : null}
            <button className="ln-admin-button is-primary" disabled={Boolean(busy)}>{busy ? "Saving…" : editingId ? "Save draft" : "Create draft"}</button>
          </div>
        </form>
      </details>

      <div className="ln-admin-card ln-admin-table-card">
        <table className="ln-admin-table">
          <thead><tr><th>Invoice</th><th>Company</th><th>Status</th><th>Total</th><th>Due</th><th>Actions</th></tr></thead>
          <tbody>
            {invoices.map((invoice) => (
              <tr key={invoice._id}>
                <td><strong>{invoice.invoiceNumber}</strong><small>{invoice.paymentReference || "No reference"}</small></td>
                <td>{invoice.billingCompanyName}</td>
                <td><span className={`ln-admin-status is-${invoice.status.toLowerCase()}`}><span />{invoice.status}</span></td>
                <td>{money(invoice.total, invoice.currency)}</td>
                <td>{new Date(invoice.dueDate).toLocaleDateString()}</td>
                <td><div className="ln-invoice-actions">
                  {invoice.status === "DRAFT" ? <><button onClick={() => edit(invoice)}>Edit</button><button disabled={busy === invoice._id} onClick={() => void mutate(invoice._id, { action: "ISSUE" })}>Issue</button></> : null}
                  {["ISSUED", "OVERDUE"].includes(invoice.status) ? <button disabled={busy === invoice._id} onClick={() => { const reference = window.prompt("Payment reference (optional)", invoice.paymentReference ?? ""); if (reference !== null) void mutate(invoice._id, { action: "MARK_PAID", paymentReference: reference || undefined }); }}>Mark paid</button> : null}
                  {invoice.status !== "VOID" ? <button disabled={busy === invoice._id} onClick={() => { const reference = window.prompt("Payment reference", invoice.paymentReference ?? ""); if (reference) void mutate(invoice._id, { action: "ADD_PAYMENT_REFERENCE", paymentReference: reference }); }}>Reference</button> : null}
                  {["DRAFT", "ISSUED", "OVERDUE"].includes(invoice.status) ? <button disabled={busy === invoice._id} onClick={() => { if (window.confirm("Void this invoice?")) void mutate(invoice._id, { action: "VOID" }); }}>Void</button> : null}
                </div></td>
              </tr>
            ))}
            {!invoices.length ? <tr><td colSpan={6}>No invoices have been created.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
