import { randomUUID } from "node:crypto";
import type { DB } from "./db.js";
import { LedgerError, getAccount } from "./ledger.js";

export type StoredStatus = "draft" | "sent" | "paid";

export interface LineItemInput {
  description: string;
  quantity: number;
  unitPriceCents: number;
}

export interface InvoiceRow {
  id: string;
  invoice_number: string;
  vendor_account_id: string;
  customer_account_id: string;
  status: StoredStatus;
  due_date: string;
  created_at: string;
}

export function createInvoice(
  db: DB,
  input: {
    invoiceNumber: string;
    vendorAccountId: string;
    customerAccountId: string;
    dueDate: string;
    lineItems: LineItemInput[];
  }
): InvoiceRow {
  if (!input.lineItems.length) {
    throw new LedgerError("Invoice needs at least one line item", "INVALID_INPUT");
  }
  if (input.vendorAccountId === input.customerAccountId) {
    throw new LedgerError("Vendor and customer accounts must differ", "INVALID_INPUT");
  }
  for (const li of input.lineItems) {
    if (!Number.isInteger(li.quantity) || li.quantity <= 0) {
      throw new LedgerError("Line item quantity must be a positive integer", "INVALID_INPUT");
    }
    if (!Number.isInteger(li.unitPriceCents) || li.unitPriceCents < 0) {
      throw new LedgerError("Unit price must be non-negative integer cents", "INVALID_AMOUNT");
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) {
    throw new LedgerError("Due date must be YYYY-MM-DD", "INVALID_INPUT");
  }
  for (const accountId of [input.vendorAccountId, input.customerAccountId]) {
    if (!getAccount(db, accountId)) {
      throw new LedgerError(`Account ${accountId} not found`, "NOT_FOUND");
    }
  }

  const id = randomUUID();
  const write = db.transaction(() => {
    db.prepare(
      `INSERT INTO invoices (id, invoice_number, vendor_account_id, customer_account_id, due_date)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, input.invoiceNumber, input.vendorAccountId, input.customerAccountId, input.dueDate);
    const insertItem = db.prepare(
      `INSERT INTO invoice_line_items (id, invoice_id, description, quantity, unit_price_cents)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const li of input.lineItems) {
      insertItem.run(randomUUID(), id, li.description, li.quantity, li.unitPriceCents);
    }
  });
  write.immediate();
  return getInvoice(db, id)!;
}

export function getInvoice(db: DB, id: string): InvoiceRow | undefined {
  return db.prepare("SELECT * FROM invoices WHERE id = ?").get(id) as InvoiceRow | undefined;
}

export function listInvoices(db: DB): InvoiceRow[] {
  return db
    .prepare("SELECT * FROM invoices ORDER BY created_at DESC, rowid DESC")
    .all() as InvoiceRow[];
}

export function listLineItems(db: DB, invoiceId: string) {
  return db
    .prepare("SELECT * FROM invoice_line_items WHERE invoice_id = ? ORDER BY rowid")
    .all(invoiceId) as {
    id: string;
    invoice_id: string;
    description: string;
    quantity: number;
    unit_price_cents: number;
  }[];
}

export function listPayments(db: DB, invoiceId: string) {
  return db
    .prepare("SELECT * FROM payments WHERE invoice_id = ? ORDER BY created_at, rowid")
    .all(invoiceId) as {
    id: string;
    invoice_id: string;
    amount_cents: number;
    idempotency_key: string;
    transaction_id: string;
    created_at: string;
  }[];
}

// Totals are always derived from line items / payments, never stored.
export function invoiceTotalCents(db: DB, invoiceId: string): number {
  const row = db
    .prepare(
      "SELECT COALESCE(SUM(quantity * unit_price_cents), 0) AS total FROM invoice_line_items WHERE invoice_id = ?"
    )
    .get(invoiceId) as { total: number };
  return row.total;
}

export function invoicePaidCents(db: DB, invoiceId: string): number {
  const row = db
    .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS paid FROM payments WHERE invoice_id = ?")
    .get(invoiceId) as { paid: number };
  return row.paid;
}

// 'overdue' is derived at read time rather than flipped by a background job.
export function effectiveStatus(db: DB, invoice: InvoiceRow, now = new Date()): string {
  if (invoice.status === "sent" && invoice.due_date < now.toISOString().slice(0, 10)) {
    return "overdue";
  }
  return invoice.status;
}

export function sendInvoice(db: DB, id: string): InvoiceRow {
  const write = db.transaction(() => {
    const invoice = getInvoice(db, id);
    if (!invoice) throw new LedgerError("Invoice not found", "NOT_FOUND");
    if (invoice.status !== "draft") {
      throw new LedgerError(
        `Cannot send an invoice in '${invoice.status}' status`,
        "INVALID_STATUS_TRANSITION"
      );
    }
    db.prepare("UPDATE invoices SET status = 'sent' WHERE id = ?").run(id);
  });
  write.immediate();
  return getInvoice(db, id)!;
}

export interface ApplyPaymentResult {
  payment: ReturnType<typeof listPayments>[number];
  invoice: InvoiceRow;
  duplicate: boolean;
}

/**
 * Applies a payment to an invoice. Everything happens inside a single
 * BEGIN IMMEDIATE transaction so the remaining-amount check and the writes
 * are atomic — concurrent payments cannot overshoot the invoice total.
 * The UNIQUE idempotency key makes a re-fired webhook a no-op that returns
 * the original payment.
 */
export function applyPayment(
  db: DB,
  input: { invoiceId: string; amountCents: number; idempotencyKey: string }
): ApplyPaymentResult {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new LedgerError("Payment amount must be positive integer cents", "INVALID_AMOUNT");
  }
  if (!input.idempotencyKey.trim()) {
    throw new LedgerError("Idempotency key is required", "INVALID_INPUT");
  }

  const write = db.transaction((): ApplyPaymentResult => {
    const existing = db
      .prepare("SELECT * FROM payments WHERE idempotency_key = ?")
      .get(input.idempotencyKey) as ReturnType<typeof listPayments>[number] | undefined;
    if (existing) {
      return { payment: existing, invoice: getInvoice(db, existing.invoice_id)!, duplicate: true };
    }

    const invoice = getInvoice(db, input.invoiceId);
    if (!invoice) throw new LedgerError("Invoice not found", "NOT_FOUND");
    if (invoice.status !== "sent") {
      throw new LedgerError(
        `Cannot pay an invoice in '${invoice.status}' status`,
        "INVALID_STATUS_TRANSITION"
      );
    }

    const total = invoiceTotalCents(db, invoice.id);
    const paid = invoicePaidCents(db, invoice.id);
    const remaining = total - paid;
    if (input.amountCents > remaining) {
      throw new LedgerError(
        `Payment of ${input.amountCents} exceeds remaining balance of ${remaining}`,
        "OVERPAYMENT"
      );
    }

    // Double-entry: payer's cash goes down (credit asset), payee's goes up (debit asset).
    const txnId = randomUUID();
    db.prepare("INSERT INTO ledger_transactions (id, description) VALUES (?, ?)").run(
      txnId,
      `Payment for invoice ${invoice.invoice_number}`
    );
    const insertEntry = db.prepare(
      "INSERT INTO ledger_entries (id, transaction_id, account_id, direction, amount_cents) VALUES (?, ?, ?, ?, ?)"
    );
    insertEntry.run(randomUUID(), txnId, invoice.vendor_account_id, "debit", input.amountCents);
    insertEntry.run(randomUUID(), txnId, invoice.customer_account_id, "credit", input.amountCents);

    const paymentId = randomUUID();
    db.prepare(
      `INSERT INTO payments (id, invoice_id, amount_cents, idempotency_key, transaction_id)
       VALUES (?, ?, ?, ?, ?)`
    ).run(paymentId, invoice.id, input.amountCents, input.idempotencyKey, txnId);

    if (paid + input.amountCents === total) {
      db.prepare("UPDATE invoices SET status = 'paid' WHERE id = ?").run(invoice.id);
    }

    const payment = db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId) as ReturnType<
      typeof listPayments
    >[number];
    return { payment, invoice: getInvoice(db, invoice.id)!, duplicate: false };
  });
  return write.immediate();
}
