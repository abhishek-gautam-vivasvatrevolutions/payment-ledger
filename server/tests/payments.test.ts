import { describe, it, expect, beforeEach } from "vitest";
import { createDb, type DB } from "../src/db.js";
import { createAccount, getBalance, ledgerIsBalanced, LedgerError } from "../src/ledger.js";
import {
  createInvoice,
  sendInvoice,
  applyPayment,
  invoiceTotalCents,
  invoicePaidCents,
  getInvoice,
  effectiveStatus,
  listPayments,
} from "../src/invoices.js";

let db: DB;
let vendor: { id: string };
let customer: { id: string };

beforeEach(() => {
  db = createDb(":memory:");
  vendor = createAccount(db, "Vendor Cash", "asset");
  customer = createAccount(db, "Customer Cash", "asset");
});

function makeSentInvoice(totalCents = 10_000, dueDate = "2099-01-01") {
  const invoice = createInvoice(db, {
    invoiceNumber: "INV-1",
    vendorAccountId: vendor.id,
    customerAccountId: customer.id,
    dueDate,
    lineItems: [{ description: "Freight", quantity: 1, unitPriceCents: totalCents }],
  });
  return sendInvoice(db, invoice.id);
}

describe("invoice flow", () => {
  it("derives invoice total from line items", () => {
    const invoice = createInvoice(db, {
      invoiceNumber: "INV-2",
      vendorAccountId: vendor.id,
      customerAccountId: customer.id,
      dueDate: "2099-01-01",
      lineItems: [
        { description: "A", quantity: 3, unitPriceCents: 2_500 },
        { description: "B", quantity: 1, unitPriceCents: 1_000 },
      ],
    });
    expect(invoiceTotalCents(db, invoice.id)).toBe(8_500);
    expect(invoice.status).toBe("draft");
  });

  it("supports partial payments and flips to paid at exactly zero remaining", () => {
    const invoice = makeSentInvoice(10_000);

    applyPayment(db, { invoiceId: invoice.id, amountCents: 4_000, idempotencyKey: "p1" });
    expect(getInvoice(db, invoice.id)!.status).toBe("sent");
    expect(invoicePaidCents(db, invoice.id)).toBe(4_000);

    applyPayment(db, { invoiceId: invoice.id, amountCents: 6_000, idempotencyKey: "p2" });
    expect(getInvoice(db, invoice.id)!.status).toBe("paid");

    // Payments hit the ledger double-entry.
    expect(getBalance(db, vendor.id)).toBe(10_000);
    expect(getBalance(db, customer.id)).toBe(-10_000);
    expect(ledgerIsBalanced(db)).toBe(true);
  });

  it("rejects overpayment, including on the remaining balance", () => {
    const invoice = makeSentInvoice(10_000);
    expect(() =>
      applyPayment(db, { invoiceId: invoice.id, amountCents: 10_001, idempotencyKey: "p1" })
    ).toThrowError(/exceeds remaining/);

    applyPayment(db, { invoiceId: invoice.id, amountCents: 9_000, idempotencyKey: "p2" });
    expect(() =>
      applyPayment(db, { invoiceId: invoice.id, amountCents: 1_001, idempotencyKey: "p3" })
    ).toThrowError(/exceeds remaining/);
    expect(invoicePaidCents(db, invoice.id)).toBe(9_000);
  });

  it("is idempotent: a webhook firing twice creates exactly one payment", () => {
    const invoice = makeSentInvoice(10_000);
    const first = applyPayment(db, {
      invoiceId: invoice.id,
      amountCents: 5_000,
      idempotencyKey: "webhook-abc",
    });
    const second = applyPayment(db, {
      invoiceId: invoice.id,
      amountCents: 5_000,
      idempotencyKey: "webhook-abc",
    });

    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.payment.id).toBe(first.payment.id);
    expect(listPayments(db, invoice.id)).toHaveLength(1);
    expect(invoicePaidCents(db, invoice.id)).toBe(5_000);
    expect(getBalance(db, vendor.id)).toBe(5_000);
  });

  it("rejects payments on draft or already-paid invoices", () => {
    const draft = createInvoice(db, {
      invoiceNumber: "INV-3",
      vendorAccountId: vendor.id,
      customerAccountId: customer.id,
      dueDate: "2099-01-01",
      lineItems: [{ description: "X", quantity: 1, unitPriceCents: 1_000 }],
    });
    expect(() =>
      applyPayment(db, { invoiceId: draft.id, amountCents: 500, idempotencyKey: "d1" })
    ).toThrowError(/'draft'/);

    const invoice = makeSentInvoice(1_000);
    applyPayment(db, { invoiceId: invoice.id, amountCents: 1_000, idempotencyKey: "d2" });
    expect(() =>
      applyPayment(db, { invoiceId: invoice.id, amountCents: 1, idempotencyKey: "d3" })
    ).toThrowError(/'paid'/);
  });

  it("only allows draft -> sent transitions", () => {
    const invoice = makeSentInvoice(1_000);
    expect(() => sendInvoice(db, invoice.id)).toThrowError(LedgerError);
  });

  it("derives overdue status from the due date at read time", () => {
    const overdue = makeSentInvoice(1_000, "2020-01-01");
    expect(getInvoice(db, overdue.id)!.status).toBe("sent");
    expect(effectiveStatus(db, getInvoice(db, overdue.id)!)).toBe("overdue");

    const current = makeSentInvoice(1_000, "2099-01-01");
    expect(effectiveStatus(db, getInvoice(db, current.id)!)).toBe("sent");
  });
});
