import { describe, it, expect } from "vitest";
import { createDb } from "../src/db.js";
import { createAccount, getBalance, ledgerIsBalanced } from "../src/ledger.js";
import {
  createInvoice,
  sendInvoice,
  applyPayment,
  invoicePaidCents,
  getInvoice,
  listPayments,
} from "../src/invoices.js";

// Part 3 edge case: concurrent payments against the same invoice.
// applyPayment does its remaining-balance check and its writes inside one
// BEGIN IMMEDIATE transaction, so no interleaving of concurrent attempts can
// push paid past the invoice total, and the UNIQUE idempotency key collapses
// duplicate webhook deliveries racing each other.
describe("concurrent payments on one invoice", () => {
  it("never overpays and keeps the ledger balanced under a burst of racing payments", async () => {
    const db = createDb(":memory:");
    const vendor = createAccount(db, "Vendor", "asset");
    const customer = createAccount(db, "Customer", "asset");
    const invoice = createInvoice(db, {
      invoiceNumber: "INV-RACE",
      vendorAccountId: vendor.id,
      customerAccountId: customer.id,
      dueDate: "2099-01-01",
      lineItems: [{ description: "Freight", quantity: 1, unitPriceCents: 10_000 }],
    });
    sendInvoice(db, invoice.id);

    // 20 attempts of 3,000 each (60,000 total) race against a 10,000 invoice;
    // attempts 10-13 reuse earlier idempotency keys, like re-fired webhooks.
    const attempts = Array.from({ length: 20 }, (_, i) => ({
      amountCents: 3_000,
      idempotencyKey: `race-${i < 14 ? i % 10 : i}`,
    }));

    const results = await Promise.all(
      attempts.map(
        (a) =>
          new Promise<{ ok: boolean; duplicate?: boolean }>((resolve) => {
            // Random scheduling jitter so attempts interleave in arbitrary order.
            setTimeout(() => {
              try {
                const r = applyPayment(db, { invoiceId: invoice.id, ...a });
                resolve({ ok: true, duplicate: r.duplicate });
              } catch {
                resolve({ ok: false });
              }
            }, Math.random() * 20);
          })
      )
    );

    const succeeded = results.filter((r) => r.ok && !r.duplicate);
    const duplicates = results.filter((r) => r.ok && r.duplicate);
    const rejected = results.filter((r) => !r.ok);

    // Exactly 3 distinct payments of 3,000 fit into 10,000; the 4th and later
    // are overpayment-rejected, and duplicate keys return the original payment.
    expect(succeeded).toHaveLength(3);
    expect(invoicePaidCents(db, invoice.id)).toBe(9_000);
    expect(listPayments(db, invoice.id)).toHaveLength(3);
    expect(duplicates.length + rejected.length).toBe(17);

    // Ledger invariants hold no matter the interleaving.
    expect(getBalance(db, vendor.id)).toBe(9_000);
    expect(getBalance(db, customer.id)).toBe(-9_000);
    expect(ledgerIsBalanced(db)).toBe(true);
    expect(getInvoice(db, invoice.id)!.status).toBe("sent"); // 1,000 still owing
  });

  it("exactly fills the invoice when racing payments can sum to the total", async () => {
    const db = createDb(":memory:");
    const vendor = createAccount(db, "Vendor", "asset");
    const customer = createAccount(db, "Customer", "asset");
    const invoice = createInvoice(db, {
      invoiceNumber: "INV-FILL",
      vendorAccountId: vendor.id,
      customerAccountId: customer.id,
      dueDate: "2099-01-01",
      lineItems: [{ description: "Freight", quantity: 1, unitPriceCents: 10_000 }],
    });
    sendInvoice(db, invoice.id);

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => i).map(
        (i) =>
          new Promise<boolean>((resolve) => {
            setTimeout(() => {
              try {
                applyPayment(db, {
                  invoiceId: invoice.id,
                  amountCents: 2_500,
                  idempotencyKey: `fill-${i}`,
                });
                resolve(true);
              } catch {
                resolve(false);
              }
            }, Math.random() * 20);
          })
      )
    );

    expect(results.filter(Boolean)).toHaveLength(4); // 4 x 2,500 = 10,000
    expect(invoicePaidCents(db, invoice.id)).toBe(10_000);
    expect(getInvoice(db, invoice.id)!.status).toBe("paid");
    expect(ledgerIsBalanced(db)).toBe(true);
  });
});
