import type { DB } from "./db.js";
import { createAccount, recordTransaction, listAccounts } from "./ledger.js";
import { createInvoice, sendInvoice, applyPayment } from "./invoices.js";

// Seeds demo data on an empty database so the hosted demo isn't blank.
export function seedIfEmpty(db: DB) {
  if (listAccounts(db).length > 0) return;

  const operatingCash = createAccount(db, "Acme Logistics — Operating Cash", "asset");
  const roadwayCash = createAccount(db, "Roadway Freight Co — Cash", "asset");
  const fuelExpense = createAccount(db, "Fuel & Maintenance Expense", "expense");

  // Opening balances funded from an equity-like liability account.
  const openingEquity = createAccount(db, "Opening Balances (Equity)", "liability");
  recordTransaction(db, "Opening balance — Acme Logistics", [
    { accountId: operatingCash.id, direction: "debit", amountCents: 2_500_000 },
    { accountId: openingEquity.id, direction: "credit", amountCents: 2_500_000 },
  ]);
  recordTransaction(db, "Fuel purchase — week 27", [
    { accountId: fuelExpense.id, direction: "debit", amountCents: 84_250 },
    { accountId: operatingCash.id, direction: "credit", amountCents: 84_250 },
  ]);

  const inv1 = createInvoice(db, {
    invoiceNumber: "INV-1001",
    vendorAccountId: roadwayCash.id,
    customerAccountId: operatingCash.id,
    dueDate: "2026-08-01",
    lineItems: [
      { description: "FTL freight — Chicago to Dallas", quantity: 2, unitPriceCents: 145_000 },
      { description: "Fuel surcharge", quantity: 1, unitPriceCents: 21_500 },
    ],
  });
  sendInvoice(db, inv1.id);
  applyPayment(db, {
    invoiceId: inv1.id,
    amountCents: 100_000,
    idempotencyKey: "seed-payment-inv-1001-1",
  });

  createInvoice(db, {
    invoiceNumber: "INV-1002",
    vendorAccountId: roadwayCash.id,
    customerAccountId: operatingCash.id,
    dueDate: "2026-07-25",
    lineItems: [{ description: "LTL freight — Atlanta to Miami", quantity: 3, unitPriceCents: 42_000 }],
  });

  const inv3 = createInvoice(db, {
    invoiceNumber: "INV-0993",
    vendorAccountId: roadwayCash.id,
    customerAccountId: operatingCash.id,
    dueDate: "2026-06-15",
    lineItems: [{ description: "Drayage — Port of Savannah", quantity: 1, unitPriceCents: 68_000 }],
  });
  sendInvoice(db, inv3.id); // past due date → shows as 'overdue'
}
