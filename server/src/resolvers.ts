import { GraphQLError } from "graphql";
import type { DB } from "./db.js";
import * as ledger from "./ledger.js";
import * as invoices from "./invoices.js";
import { LedgerError } from "./ledger.js";

function wrap<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof LedgerError) {
      throw new GraphQLError(err.message, { extensions: { code: err.code } });
    }
    throw err;
  }
}

type AccountRow = ReturnType<typeof ledger.listAccounts>[number];
type TxnRow = ReturnType<typeof ledger.listTransactions>[number];
type EntryRow = ReturnType<typeof ledger.listEntries>[number];
type PaymentRow = ReturnType<typeof invoices.listPayments>[number];
type LineItemRow = ReturnType<typeof invoices.listLineItems>[number];

export function buildResolvers(db: DB) {
  return {
    Query: {
      accounts: () => ledger.listAccounts(db),
      account: (_: unknown, { id }: { id: string }) => ledger.getAccount(db, id) ?? null,
      invoices: () => invoices.listInvoices(db),
      invoice: (_: unknown, { id }: { id: string }) => invoices.getInvoice(db, id) ?? null,
      ledgerTransactions: () => ledger.listTransactions(db),
      ledgerIsBalanced: () => ledger.ledgerIsBalanced(db),
    },
    Mutation: {
      createAccount: (_: unknown, args: { name: string; type: ledger.AccountType }) =>
        wrap(() => ledger.createAccount(db, args.name, args.type)),
      recordTransaction: (
        _: unknown,
        args: { description: string; entries: ledger.EntryInput[] }
      ) => wrap(() => ledger.recordTransaction(db, args.description, args.entries)),
      createInvoice: (
        _: unknown,
        args: {
          invoiceNumber: string;
          vendorAccountId: string;
          customerAccountId: string;
          dueDate: string;
          lineItems: invoices.LineItemInput[];
        }
      ) => wrap(() => invoices.createInvoice(db, args)),
      sendInvoice: (_: unknown, { id }: { id: string }) => wrap(() => invoices.sendInvoice(db, id)),
      applyPayment: (
        _: unknown,
        args: { invoiceId: string; amountCents: number; idempotencyKey: string }
      ) => wrap(() => invoices.applyPayment(db, args)),
    },
    Account: {
      balanceCents: (a: AccountRow) => ledger.getBalance(db, a.id),
      createdAt: (a: AccountRow) => a.created_at,
    },
    LedgerTransaction: {
      createdAt: (t: TxnRow) => t.created_at,
      entries: (t: TxnRow) => ledger.listEntries(db, t.id),
    },
    LedgerEntry: {
      account: (e: EntryRow) => ledger.getAccount(db, e.account_id),
      amountCents: (e: EntryRow) => e.amount_cents,
    },
    Invoice: {
      invoiceNumber: (i: invoices.InvoiceRow) => i.invoice_number,
      vendorAccount: (i: invoices.InvoiceRow) => ledger.getAccount(db, i.vendor_account_id),
      customerAccount: (i: invoices.InvoiceRow) => ledger.getAccount(db, i.customer_account_id),
      effectiveStatus: (i: invoices.InvoiceRow) => invoices.effectiveStatus(db, i),
      dueDate: (i: invoices.InvoiceRow) => i.due_date,
      createdAt: (i: invoices.InvoiceRow) => i.created_at,
      lineItems: (i: invoices.InvoiceRow) => invoices.listLineItems(db, i.id),
      payments: (i: invoices.InvoiceRow) => invoices.listPayments(db, i.id),
      totalCents: (i: invoices.InvoiceRow) => invoices.invoiceTotalCents(db, i.id),
      paidCents: (i: invoices.InvoiceRow) => invoices.invoicePaidCents(db, i.id),
      remainingCents: (i: invoices.InvoiceRow) =>
        invoices.invoiceTotalCents(db, i.id) - invoices.invoicePaidCents(db, i.id),
    },
    LineItem: {
      unitPriceCents: (li: LineItemRow) => li.unit_price_cents,
      totalCents: (li: LineItemRow) => li.quantity * li.unit_price_cents,
    },
    Payment: {
      amountCents: (p: PaymentRow) => p.amount_cents,
      idempotencyKey: (p: PaymentRow) => p.idempotency_key,
      transactionId: (p: PaymentRow) => p.transaction_id,
      createdAt: (p: PaymentRow) => p.created_at,
    },
  };
}
