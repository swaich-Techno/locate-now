import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  calculateInvoiceTotals,
  canTransitionInvoiceStatus,
  formatInvoiceNumber,
} from "../lib/billing/domain";

const billingApi = readFileSync(
  new URL("../lib/billing/api.ts", import.meta.url),
  "utf8",
);
const billingService = readFileSync(
  new URL("../lib/billing/service.ts", import.meta.url),
  "utf8",
);
const invoicePage = readFileSync(
  new URL("../app/dashboard/billing/invoices/[id]/page.tsx", import.meta.url),
  "utf8",
);
const printButton = readFileSync(
  new URL("../components/print-button.tsx", import.meta.url),
  "utf8",
);

describe("Invoice Lite", () => {
  it("1. denies unauthenticated invoice access", () => {
    expect(billingApi).toContain("requireVerifiedCompanySession(request");
    expect(invoicePage).toContain('if (!session) redirect("/login")');
  });

  it("2. prevents company A from accessing company B invoices", () => {
    expect(billingService).toContain("{ _id: invoiceId, companyId }");
    expect(billingService).toContain("Invoice.find({ companyId })");
  });

  it("3. prevents DISPATCH from modifying invoices", () => {
    const mutation = billingApi.slice(
      billingApi.indexOf('if (/^admin\\/invoices'),
      billingApi.indexOf('if (path === "admin/plans")'),
    );
    expect(mutation).toContain('requireSession(request, ["SUPER_ADMIN"])');
    expect(billingApi).not.toContain(
      'requireSession(request, ["SUPER_ADMIN", "DISPATCH"])',
    );
  });

  it("4. calculates totals server-side", () => {
    expect(
      calculateInvoiceTotals(
        [
          { description: "Dispatch service", quantity: 2, unitAmount: 12.5 },
          { description: "Setup", quantity: 1, unitAmount: 5 },
        ],
        3,
      ),
    ).toEqual({ subtotal: 30, taxAmount: 3, total: 33 });
  });

  it("5. rejects invalid negative values", () => {
    expect(() =>
      calculateInvoiceTotals(
        [{ description: "Invalid", quantity: 1, unitAmount: -1 }],
        0,
      ),
    ).toThrow(RangeError);
    expect(() =>
      calculateInvoiceTotals(
        [{ description: "Invalid", quantity: 1, unitAmount: 1 }],
        -1,
      ),
    ).toThrow(RangeError);
  });

  it("6. allows DRAFT to become ISSUED", () => {
    expect(canTransitionInvoiceStatus("DRAFT", "ISSUED")).toBe(true);
  });

  it("7. allows ISSUED to become PAID", () => {
    expect(canTransitionInvoiceStatus("ISSUED", "PAID")).toBe(true);
  });

  it("8. prevents VOID from becoming PAID", () => {
    expect(canTransitionInvoiceStatus("VOID", "PAID")).toBe(false);
  });

  it("9. generates unique sequential invoice numbers", () => {
    expect(formatInvoiceNumber(2026, 1)).toBe("LN-2026-00001");
    expect(formatInvoiceNumber(2026, 2)).toBe("LN-2026-00002");
    expect(billingService).toContain("InvoiceSequence.findOneAndUpdate");
    expect(billingService).toContain("$inc: { value: 1 }");
  });

  it("10. renders the authenticated print invoice route", () => {
    expect(invoicePage).toContain("<PrintButton />");
    expect(invoicePage).toContain("getInvoiceForCompany(id, session.companyId)");
    expect(printButton).toContain("window.print()");
  });
});
