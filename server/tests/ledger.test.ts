import { describe, it, expect, beforeEach } from "vitest";
import { createDb, type DB } from "../src/db.js";
import {
  createAccount,
  getBalance,
  recordTransaction,
  listEntries,
  ledgerIsBalanced,
  LedgerError,
} from "../src/ledger.js";

let db: DB;
beforeEach(() => {
  db = createDb(":memory:");
});

describe("core ledger", () => {
  it("posts a balanced transaction and derives balances from the entry log", () => {
    const cash = createAccount(db, "Cash", "asset");
    const revenue = createAccount(db, "Revenue", "revenue");

    const txn = recordTransaction(db, "Sale", [
      { accountId: cash.id, direction: "debit", amountCents: 12_345 },
      { accountId: revenue.id, direction: "credit", amountCents: 12_345 },
    ]);

    expect(listEntries(db, txn.id)).toHaveLength(2);
    expect(getBalance(db, cash.id)).toBe(12_345);
    expect(getBalance(db, revenue.id)).toBe(12_345); // credit-normal account
    expect(ledgerIsBalanced(db)).toBe(true);
  });

  it("accumulates balances across multiple transactions", () => {
    const cash = createAccount(db, "Cash", "asset");
    const expense = createAccount(db, "Expense", "expense");
    const revenue = createAccount(db, "Revenue", "revenue");

    recordTransaction(db, "Sale", [
      { accountId: cash.id, direction: "debit", amountCents: 10_000 },
      { accountId: revenue.id, direction: "credit", amountCents: 10_000 },
    ]);
    recordTransaction(db, "Fuel", [
      { accountId: expense.id, direction: "debit", amountCents: 3_000 },
      { accountId: cash.id, direction: "credit", amountCents: 3_000 },
    ]);

    expect(getBalance(db, cash.id)).toBe(7_000);
    expect(getBalance(db, expense.id)).toBe(3_000);
    expect(ledgerIsBalanced(db)).toBe(true);
  });

  it("rejects unbalanced transactions and writes nothing", () => {
    const a = createAccount(db, "A", "asset");
    const b = createAccount(db, "B", "asset");

    expect(() =>
      recordTransaction(db, "Bad", [
        { accountId: a.id, direction: "debit", amountCents: 100 },
        { accountId: b.id, direction: "credit", amountCents: 99 },
      ])
    ).toThrowError(LedgerError);
    expect(getBalance(db, a.id)).toBe(0);
    expect(getBalance(db, b.id)).toBe(0);
  });

  it("rejects single-entry, zero, negative, and fractional amounts", () => {
    const a = createAccount(db, "A", "asset");
    const b = createAccount(db, "B", "asset");
    const cases = [
      [{ accountId: a.id, direction: "debit" as const, amountCents: 100 }],
      [
        { accountId: a.id, direction: "debit" as const, amountCents: 0 },
        { accountId: b.id, direction: "credit" as const, amountCents: 0 },
      ],
      [
        { accountId: a.id, direction: "debit" as const, amountCents: -5 },
        { accountId: b.id, direction: "credit" as const, amountCents: -5 },
      ],
      [
        { accountId: a.id, direction: "debit" as const, amountCents: 10.5 },
        { accountId: b.id, direction: "credit" as const, amountCents: 10.5 },
      ],
    ];
    for (const entries of cases) {
      expect(() => recordTransaction(db, "Bad", entries)).toThrowError(LedgerError);
    }
  });

  it("rejects transactions referencing unknown accounts atomically", () => {
    const a = createAccount(db, "A", "asset");
    expect(() =>
      recordTransaction(db, "Ghost", [
        { accountId: a.id, direction: "debit", amountCents: 100 },
        { accountId: "nope", direction: "credit", amountCents: 100 },
      ])
    ).toThrowError(LedgerError);
    expect(getBalance(db, a.id)).toBe(0);
    expect(ledgerIsBalanced(db)).toBe(true);
  });
});
