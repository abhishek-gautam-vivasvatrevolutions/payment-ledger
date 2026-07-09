# Mini Payment Ledger & Invoice Service

A small accounts-payable module: a double-entry ledger, an invoice flow with partial payments and idempotent payment webhooks, and race-safe concurrent payment handling.

**Stack:** Node.js 20 + TypeScript + Apollo GraphQL + SQLite (better-sqlite3) · React + Vite + Apollo Client · Vitest

## How to run

```bash
# Backend (http://localhost:4000/graphql)
cd server
npm install
npm run dev

# Frontend (http://localhost:5173, proxies /graphql to :4000)
cd client
npm install
npm run dev

# Tests (14 tests: ledger, payments, concurrency)
cd server
npm test
```

Production mode (what Render runs): `npm run build && npm start` at the repo root — the server then also serves the built React app on one port.

The database seeds itself with demo accounts and invoices on first boot.

## Design decisions

**Part 1 — Ledger**
- Money is **integer cents everywhere** — SQLite `INTEGER` columns, `Int` in GraphQL, string-math parsing at the UI edge. No floats touch a currency amount.
- Every transaction writes ≥2 entries inside one SQLite transaction and is rejected unless **Σdebits = Σcredits** (`server/src/ledger.ts`).
- **Balances are never stored.** `balanceCents` is a `SUM` over `ledger_entries` at read time, signed by the account's normal balance (debit-normal for asset/expense, credit-normal for liability/revenue). Same for invoice totals (sum of line items) and paid amounts (sum of payments).
- A `ledgerIsBalanced` query asserts the global invariant (total debits = total credits) and the UI surfaces it as a badge.

**Part 2 — Invoices**
- Status machine `draft → sent → paid` enforced in `server/src/invoices.ts`; invalid transitions return typed GraphQL errors (`INVALID_STATUS_TRANSITION`).
- `overdue` is **derived at read time** (`sent` + past due date) as `effectiveStatus`, not flipped by a background job — no cron to break, nothing to keep consistent.
- Partial payments accumulate; the invoice flips to `paid` exactly when remaining hits zero. Overpayment is rejected against the *remaining* balance (`OVERPAYMENT`).
- **Double-payment protection:** every payment carries an idempotency key with a `UNIQUE` constraint. A webhook that fires twice gets the original payment back (`duplicate: true`) and writes nothing. The invoice-detail page has a "Simulate duplicate webhook" button to demo this.

**Part 3 — Edge case: concurrent payments on one invoice**
- `applyPayment` does the idempotency lookup, the remaining-balance check, the ledger writes, and the status flip inside a **single `BEGIN IMMEDIATE` transaction**, so no interleaving of concurrent attempts can overshoot the invoice total, and duplicate keys racing each other collapse to one payment.
- `server/tests/concurrency.test.ts` fires 20 racing payments (with re-fired webhook duplicates mixed in) whose sum is 6× the invoice total and asserts: paid never exceeds total, exactly the right number succeed, and the ledger stays balanced.
- Honest caveat: better-sqlite3 is synchronous, so a single Node process serializes statements anyway; `BEGIN IMMEDIATE` is what makes the check-then-write atomic against *any* other writer (multiple processes, or a future Postgres port where the same transaction shape applies — there I'd add `SELECT … FOR UPDATE` on the invoice row).

## Shortcuts taken

- SQLite instead of Postgres — zero infra, real transactions; the service layer is plain functions over a DB handle, so swapping the driver is contained.
- Payments post directly between the two cash accounts (debit payee / credit payer). A real AP module would accrue `expense → accounts payable` when the invoice is approved, then `AP → cash` on payment.
- No auth, no pagination, no currency field (single implicit USD).
- Render's free tier has an ephemeral disk, so the hosted demo's data resets on redeploy (it re-seeds on boot).
- UI-side validation is minimal; the server is the source of truth for all invariants.

## What I'd do differently with more time

- Postgres + a migration tool (the schema is already written as DDL), `SELECT … FOR UPDATE` locking, and a proper repository layer.
- Refund flow as reversing ledger entries (never deleting), keeping the log append-only end to end.
- Multi-currency amounts (`amount_cents` + `currency` + fixed-rate conversion table).
- GraphQL codegen for end-to-end types shared by client and server; integration tests against the HTTP layer.
- Structured audit logging and OpenTelemetry around the payment path.

## API sketch

Queries: `accounts`, `invoices`, `invoice(id)`, `ledgerTransactions`, `ledgerIsBalanced`
Mutations: `createAccount`, `recordTransaction`, `createInvoice`, `sendInvoice`, `applyPayment(invoiceId, amountCents, idempotencyKey)`

GraphQL endpoint: `/graphql` (Apollo Sandbox served in dev).
