import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@apollo/client";
import { CREATE_INVOICE, GET_ACCOUNTS, GET_INVOICES } from "../lib/queries";
import { formatCents, parseToCents } from "../lib/money";

interface InvoiceSummary {
  id: string;
  invoiceNumber: string;
  effectiveStatus: string;
  dueDate: string;
  totalCents: number;
  paidCents: number;
  remainingCents: number;
  vendorAccount: { id: string; name: string };
  customerAccount: { id: string; name: string };
}

interface LineDraft {
  description: string;
  quantity: string;
  unitPrice: string;
}

const emptyLine = (): LineDraft => ({ description: "", quantity: "1", unitPrice: "" });

export default function Invoices() {
  const { data, loading, error } = useQuery<{ invoices: InvoiceSummary[] }>(GET_INVOICES);
  const accountsQuery = useQuery<{ accounts: { id: string; name: string }[] }>(GET_ACCOUNTS);
  const [createInvoice, { error: createError }] = useMutation(CREATE_INVOICE, {
    refetchQueries: [GET_INVOICES],
  });

  const [showForm, setShowForm] = useState(false);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const [formMsg, setFormMsg] = useState("");

  if (loading) return <p>Loading…</p>;
  if (error) return <p className="error">{error.message}</p>;
  const accounts = accountsQuery.data?.accounts ?? [];

  function updateLine(i: number, patch: Partial<LineDraft>) {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setFormMsg("");
    const lineItems = [];
    for (const l of lines) {
      const unitPriceCents = parseToCents(l.unitPrice);
      const quantity = parseInt(l.quantity, 10);
      if (!l.description.trim() || unitPriceCents === null || !Number.isInteger(quantity) || quantity <= 0) {
        setFormMsg("Each line needs a description, positive quantity, and price like 120.00");
        return;
      }
      lineItems.push({ description: l.description, quantity, unitPriceCents });
    }
    if (!vendorId || !customerId || !dueDate || !invoiceNumber.trim()) {
      setFormMsg("Fill in invoice number, vendor, customer, and due date");
      return;
    }
    try {
      await createInvoice({
        variables: { invoiceNumber, vendorAccountId: vendorId, customerAccountId: customerId, dueDate, lineItems },
      });
      setShowForm(false);
      setInvoiceNumber("");
      setLines([emptyLine()]);
      setDueDate("");
    } catch {
      /* surfaced via createError */
    }
  }

  return (
    <>
      <div className="page-head">
        <h1>Invoices</h1>
        <button onClick={() => setShowForm((s) => !s)}>{showForm ? "Cancel" : "New invoice"}</button>
      </div>

      {showForm && (
        <form className="panel" onSubmit={onCreate}>
          <h2>New invoice (draft)</h2>
          <div className="grid-2">
            <label>
              Invoice #
              <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="INV-1003" />
            </label>
            <label>
              Due date
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </label>
            <label>
              Vendor (payee)
              <select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                <option value="">— select —</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Customer (payer)
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">— select —</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <h3>Line items</h3>
          {lines.map((l, i) => (
            <div className="line-row" key={i}>
              <input
                placeholder="Description"
                value={l.description}
                onChange={(e) => updateLine(i, { description: e.target.value })}
              />
              <input
                className="narrow"
                placeholder="Qty"
                value={l.quantity}
                onChange={(e) => updateLine(i, { quantity: e.target.value })}
              />
              <input
                className="narrow"
                placeholder="Unit $ e.g. 120.00"
                value={l.unitPrice}
                onChange={(e) => updateLine(i, { unitPrice: e.target.value })}
              />
              {lines.length > 1 && (
                <button type="button" className="ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  ✕
                </button>
              )}
            </div>
          ))}
          <div className="row-gap">
            <button type="button" className="ghost" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
              + Add line
            </button>
            <button type="submit">Create invoice</button>
          </div>
          {formMsg && <p className="error">{formMsg}</p>}
          {createError && <p className="error">{createError.message}</p>}
        </form>
      )}

      <table>
        <thead>
          <tr>
            <th>Invoice</th>
            <th>Vendor</th>
            <th>Status</th>
            <th>Due</th>
            <th className="num">Total</th>
            <th className="num">Paid</th>
            <th className="num">Remaining</th>
          </tr>
        </thead>
        <tbody>
          {data!.invoices.map((inv) => (
            <tr key={inv.id}>
              <td>
                <Link to={`/invoices/${inv.id}`}>{inv.invoiceNumber}</Link>
              </td>
              <td>{inv.vendorAccount.name}</td>
              <td>
                <span className={`badge badge-${inv.effectiveStatus}`}>{inv.effectiveStatus}</span>
              </td>
              <td>{inv.dueDate}</td>
              <td className="num mono">{formatCents(inv.totalCents)}</td>
              <td className="num mono">{formatCents(inv.paidCents)}</td>
              <td className="num mono">{formatCents(inv.remainingCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
