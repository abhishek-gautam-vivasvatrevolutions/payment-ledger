import { randomUUID } from "node:crypto";
import type { DB } from "./db.js";

export type AccountType = "asset" | "liability" | "revenue" | "expense";
export type Direction = "debit" | "credit";

export interface EntryInput {
  accountId: string;
  direction: Direction;
  amountCents: number;
}

export class LedgerError extends Error {
  constructor(
    message: string,
    public code: string
  ) {
    super(message);
    this.name = "LedgerError";
  }
}

export function createAccount(db: DB, name: string, type: AccountType) {
  if (!name.trim()) throw new LedgerError("Account name is required", "INVALID_INPUT");
  const id = randomUUID();
  db.prepare("INSERT INTO accounts (id, name, type) VALUES (?, ?, ?)").run(id, name.trim(), type);
  return getAccount(db, id)!;
}

export function getAccount(db: DB, id: string) {
  return db.prepare("SELECT * FROM accounts WHERE id = ?").get(id) as
    | { id: string; name: string; type: AccountType; created_at: string }
    | undefined;
}

export function listAccounts(db: DB) {
  return db.prepare("SELECT * FROM accounts ORDER BY created_at").all() as {
    id: string;
    name: string;
    type: AccountType;
    created_at: string;
  }[];
}

// Balance is always derived from the entry log, never stored.
// Asset/expense accounts have a debit normal balance; liability/revenue a credit one.
export function getBalance(db: DB, accountId: string): number {
  const account = getAccount(db, accountId);
  if (!account) throw new LedgerError("Account not found", "NOT_FOUND");
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(CASE direction WHEN 'debit' THEN amount_cents ELSE -amount_cents END), 0) AS net
       FROM ledger_entries WHERE account_id = ?`
    )
    .get(accountId) as { net: number };
  const debitNormal = account.type === "asset" || account.type === "expense";
  return debitNormal ? row.net : -row.net;
}

function validateEntries(entries: EntryInput[]) {
  if (entries.length < 2) {
    throw new LedgerError("A transaction needs at least two entries", "UNBALANCED");
  }
  let debits = 0;
  let credits = 0;
  for (const e of entries) {
    if (!Number.isInteger(e.amountCents) || e.amountCents <= 0) {
      throw new LedgerError("Entry amounts must be positive integer cents", "INVALID_AMOUNT");
    }
    if (e.direction === "debit") debits += e.amountCents;
    else credits += e.amountCents;
  }
  if (debits !== credits) {
    throw new LedgerError(
      `Transaction is unbalanced: debits ${debits} != credits ${credits}`,
      "UNBALANCED"
    );
  }
}

export function recordTransaction(db: DB, description: string, entries: EntryInput[]) {
  validateEntries(entries);
  const write = db.transaction(() => {
    for (const e of entries) {
      if (!getAccount(db, e.accountId)) {
        throw new LedgerError(`Account ${e.accountId} not found`, "NOT_FOUND");
      }
    }
    const txnId = randomUUID();
    db.prepare("INSERT INTO ledger_transactions (id, description) VALUES (?, ?)").run(
      txnId,
      description
    );
    const insertEntry = db.prepare(
      "INSERT INTO ledger_entries (id, transaction_id, account_id, direction, amount_cents) VALUES (?, ?, ?, ?, ?)"
    );
    for (const e of entries) {
      insertEntry.run(randomUUID(), txnId, e.accountId, e.direction, e.amountCents);
    }
    return txnId;
  });
  const txnId = write.immediate();
  return getTransaction(db, txnId)!;
}

export function getTransaction(db: DB, id: string) {
  return db.prepare("SELECT * FROM ledger_transactions WHERE id = ?").get(id) as
    | { id: string; description: string; created_at: string }
    | undefined;
}

export function listTransactions(db: DB) {
  return db
    .prepare("SELECT * FROM ledger_transactions ORDER BY created_at DESC, rowid DESC")
    .all() as { id: string; description: string; created_at: string }[];
}

export function listEntries(db: DB, transactionId: string) {
  return db
    .prepare("SELECT * FROM ledger_entries WHERE transaction_id = ? ORDER BY direction")
    .all(transactionId) as {
    id: string;
    transaction_id: string;
    account_id: string;
    direction: Direction;
    amount_cents: number;
  }[];
}

// Sanity invariant: across the whole ledger, total debits must equal total credits.
export function ledgerIsBalanced(db: DB): boolean {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(CASE direction WHEN 'debit' THEN amount_cents ELSE -amount_cents END), 0) AS net
       FROM ledger_entries`
    )
    .get() as { net: number };
  return row.net === 0;
}
