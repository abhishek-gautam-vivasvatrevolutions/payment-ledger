import { useQuery } from "@apollo/client";
import { GET_LEDGER } from "../lib/queries";
import { formatCents } from "../lib/money";

interface LedgerData {
  ledgerTransactions: {
    id: string;
    description: string;
    createdAt: string;
    entries: {
      id: string;
      direction: "debit" | "credit";
      amountCents: number;
      account: { id: string; name: string };
    }[];
  }[];
  ledgerIsBalanced: boolean;
}

export default function Ledger() {
  const { data, loading, error } = useQuery<LedgerData>(GET_LEDGER);
  if (loading) return <p>Loading…</p>;
  if (error) return <p className="error">{error.message}</p>;

  return (
    <>
      <div className="page-head">
        <h1>Ledger</h1>
        <span className={data!.ledgerIsBalanced ? "badge badge-paid" : "badge badge-overdue"}>
          {data!.ledgerIsBalanced ? "debits = credits" : "UNBALANCED"}
        </span>
      </div>
      <p className="hint">
        Every transaction is double-entry; account balances are derived from these entries, never stored.
      </p>

      {data!.ledgerTransactions.map((t) => (
        <div className="txn" key={t.id}>
          <div className="txn-head">
            <strong>{t.description}</strong>
            <span className="hint">{new Date(t.createdAt).toLocaleString()}</span>
          </div>
          <table>
            <tbody>
              {t.entries.map((e) => (
                <tr key={e.id}>
                  <td>{e.account.name}</td>
                  <td className="num mono">{e.direction === "debit" ? formatCents(e.amountCents) : ""}</td>
                  <td className="num mono credit">{e.direction === "credit" ? formatCents(e.amountCents) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}
