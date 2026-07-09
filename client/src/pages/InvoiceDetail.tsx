import { FormEvent, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery } from "@apollo/client";
import { APPLY_PAYMENT, GET_ACCOUNTS, GET_INVOICE, GET_LEDGER, SEND_INVOICE } from "../lib/queries";
import { formatCents, parseToCents } from "../lib/money";

interface InvoiceDetailData {
  invoice: {
    id: string;
    invoiceNumber: string;
    status: string;
    effectiveStatus: string;
    dueDate: string;
    totalCents: number;
    paidCents: number;
    remainingCents: number;
    vendorAccount: { name: string };
    customerAccount: { name: string };
    lineItems: { id: string; description: string; quantity: number; unitPriceCents: number; totalCents: number }[];
    payments: { id: string; amountCents: number; idempotencyKey: string; createdAt: string }[];
  } | null;
}

export default function InvoiceDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useQuery<InvoiceDetailData>(GET_INVOICE, { variables: { id } });
  const refetch = { refetchQueries: [GET_INVOICE, GET_ACCOUNTS, GET_LEDGER] };
  const [sendInvoice, { error: sendError }] = useMutation(SEND_INVOICE, refetch);
  const [applyPayment, { error: payError }] = useMutation(APPLY_PAYMENT, refetch);

  const [amount, setAmount] = useState("");
  const [payMsg, setPayMsg] = useState("");
  const [lastKey, setLastKey] = useState<{ key: string; amountCents: number } | null>(null);

  if (loading) return <p>Loading…</p>;
  if (error) return <p className="error">{error.message}</p>;
  const inv = data?.invoice;
  if (!inv) return <p className="error">Invoice not found.</p>;

  async function pay(amountCents: number, idempotencyKey: string) {
    setPayMsg("");
    try {
      const res = await applyPayment({ variables: { invoiceId: inv!.id, amountCents, idempotencyKey } });
      const dup = res.data.applyPayment.duplicate;
      setPayMsg(
        dup
          ? "Duplicate idempotency key — server returned the original payment, no new ledger entries."
          : `Payment of ${formatCents(amountCents)} applied ✓`
      );
      if (!dup) setLastKey({ key: idempotencyKey, amountCents });
    } catch {
      /* surfaced via payError */
    }
  }

  async function onPay(e: FormEvent) {
    e.preventDefault();
    const cents = parseToCents(amount);
    if (cents === null || cents === 0) {
      setPayMsg("Enter a valid positive amount like 100.00");
      return;
    }
    await pay(cents, crypto.randomUUID());
    setAmount("");
  }

  return (
    <>
      <p>
        <Link to="/">← Invoices</Link>
      </p>
      <div className="page-head">
        <h1>{inv.invoiceNumber}</h1>
        <span className={`badge badge-${inv.effectiveStatus}`}>{inv.effectiveStatus}</span>
      </div>
      <p className="hint">
        {inv.customerAccount.name} pays {inv.vendorAccount.name} · due {inv.dueDate}
      </p>

      <div className="stat-row">
        <div className="stat">
          <span>Total</span>
          <strong className="mono">{formatCents(inv.totalCents)}</strong>
        </div>
        <div className="stat">
          <span>Paid</span>
          <strong className="mono">{formatCents(inv.paidCents)}</strong>
        </div>
        <div className="stat">
          <span>Remaining</span>
          <strong className="mono">{formatCents(inv.remainingCents)}</strong>
        </div>
      </div>

      <h2>Line items</h2>
      <table>
        <thead>
          <tr>
            <th>Description</th>
            <th className="num">Qty</th>
            <th className="num">Unit price</th>
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {inv.lineItems.map((li) => (
            <tr key={li.id}>
              <td>{li.description}</td>
              <td className="num">{li.quantity}</td>
              <td className="num mono">{formatCents(li.unitPriceCents)}</td>
              <td className="num mono">{formatCents(li.totalCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {inv.status === "draft" && (
        <div className="panel">
          <p>This invoice is a draft. Send it to allow payments.</p>
          <button onClick={() => sendInvoice({ variables: { id: inv.id } })}>Send invoice</button>
          {sendError && <p className="error">{sendError.message}</p>}
        </div>
      )}

      {inv.status === "sent" && (
        <form className="panel" onSubmit={onPay}>
          <h2>Apply payment</h2>
          <label>
            Amount ($) — remaining {formatCents(inv.remainingCents)}
            <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="100.00" />
          </label>
          <div className="row-gap">
            <button type="submit">Pay</button>
            {lastKey && (
              <button
                type="button"
                className="ghost"
                title="Re-sends the previous payment with the same idempotency key, like a webhook retry"
                onClick={() => pay(lastKey.amountCents, lastKey.key)}
              >
                Simulate duplicate webhook
              </button>
            )}
          </div>
          {payMsg && <p className="hint">{payMsg}</p>}
          {payError && <p className="error">{payError.message}</p>}
        </form>
      )}

      <h2>Payments</h2>
      {inv.payments.length === 0 ? (
        <p className="hint">No payments yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th className="num">Amount</th>
              <th>Idempotency key</th>
            </tr>
          </thead>
          <tbody>
            {inv.payments.map((p) => (
              <tr key={p.id}>
                <td>{new Date(p.createdAt).toLocaleString()}</td>
                <td className="num mono">{formatCents(p.amountCents)}</td>
                <td className="mono small">{p.idempotencyKey}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
