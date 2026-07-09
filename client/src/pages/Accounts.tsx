import { FormEvent, useState } from "react";
import { useMutation, useQuery } from "@apollo/client";
import { CREATE_ACCOUNT, GET_ACCOUNTS, RECORD_TRANSACTION } from "../lib/queries";
import { formatCents, parseToCents } from "../lib/money";

interface Account {
  id: string;
  name: string;
  type: string;
  balanceCents: number;
}

export default function Accounts() {
  const { data, loading, error } = useQuery<{ accounts: Account[]; ledgerIsBalanced: boolean }>(
    GET_ACCOUNTS
  );
  const [createAccount] = useMutation(CREATE_ACCOUNT, { refetchQueries: [GET_ACCOUNTS] });
  const [recordTransaction, { error: transferError }] = useMutation(RECORD_TRANSACTION, {
    refetchQueries: [GET_ACCOUNTS],
  });

  const [name, setName] = useState("");
  const [type, setType] = useState("asset");
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [amount, setAmount] = useState("");
  const [transferMsg, setTransferMsg] = useState("");

  if (loading) return <p>Loading…</p>;
  if (error) return <p className="error">{error.message}</p>;
  const accounts = data!.accounts;

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await createAccount({ variables: { name, type } });
    setName("");
  }

  async function onTransfer(e: FormEvent) {
    e.preventDefault();
    setTransferMsg("");
    const cents = parseToCents(amount);
    if (cents === null || cents === 0) {
      setTransferMsg("Enter a valid positive amount like 25.00");
      return;
    }
    if (!fromId || !toId || fromId === toId) {
      setTransferMsg("Pick two different accounts");
      return;
    }
    const from = accounts.find((a) => a.id === fromId)!;
    const to = accounts.find((a) => a.id === toId)!;
    try {
      await recordTransaction({
        variables: {
          description: `Transfer ${from.name} → ${to.name}`,
          entries: [
            { accountId: toId, direction: "debit", amountCents: cents },
            { accountId: fromId, direction: "credit", amountCents: cents },
          ],
        },
      });
      setAmount("");
      setTransferMsg("Transfer recorded ✓");
    } catch {
      /* surfaced via transferError */
    }
  }

  return (
    <>
      <div className="page-head">
        <h1>Accounts</h1>
        <span className={data!.ledgerIsBalanced ? "badge badge-paid" : "badge badge-overdue"}>
          ledger {data!.ledgerIsBalanced ? "balanced" : "UNBALANCED"}
        </span>
      </div>

      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Type</th>
            <th className="num">Balance</th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.id}>
              <td>{a.name}</td>
              <td>
                <span className="badge badge-muted">{a.type}</span>
              </td>
              <td className="num mono">{formatCents(a.balanceCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="panel-row">
        <form className="panel" onSubmit={onCreate}>
          <h2>New account</h2>
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vendor Cash" />
          </label>
          <label>
            Type
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="asset">asset</option>
              <option value="liability">liability</option>
              <option value="revenue">revenue</option>
              <option value="expense">expense</option>
            </select>
          </label>
          <button type="submit">Create account</button>
        </form>

        <form className="panel" onSubmit={onTransfer}>
          <h2>Transfer (double-entry)</h2>
          <label>
            From (credit)
            <select value={fromId} onChange={(e) => setFromId(e.target.value)}>
              <option value="">— select —</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            To (debit)
            <select value={toId} onChange={(e) => setToId(e.target.value)}>
              <option value="">— select —</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Amount ($)
            <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="25.00" />
          </label>
          <button type="submit">Record transfer</button>
          {transferMsg && <p className="hint">{transferMsg}</p>}
          {transferError && <p className="error">{transferError.message}</p>}
        </form>
      </div>
    </>
  );
}
