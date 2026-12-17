"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export type Change = {
  id: number; at: string; who: string; business: string; action: string;
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; reviewed: boolean; collection?: string;
};

const LABELS: [string, string][] = [
  ["date", "Date"], ["type", "Type"], ["amountCents", "Amount"], ["category", "Category"], ["party", "Vendor/customer"],
  ["description", "Description"], ["method", "Paid with"], ["receiptId", "Receipt"], ["notes", "Note"],
];
function val(k: string, v: unknown) {
  if (v == null || v === "") return "—";
  if (k === "amountCents") return "$" + (Number(v) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
  if (k === "receiptId") return "yes";
  return String(v);
}

export function Diff({ c }: { c: Change }) {
  if (c.action === "add") {
    const a = c.after ?? {};
    return <span>{LABELS.filter(([k]) => a[k] != null && a[k] !== "").map(([k, l]) => `${l}: ${val(k, a[k])}`).join(" · ")}</span>;
  }
  if (c.action === "delete") {
    const b = c.before ?? {};
    return <span className="chg-old">{[val("date", b.date), val("party", b.party), val("category", b.category), val("amountCents", b.amountCents)].join(" · ")}</span>;
  }
  const b = c.before ?? {}, a = c.after ?? {};
  const changed = LABELS.filter(([k]) => val(k, b[k]) !== val(k, a[k]));
  if (!changed.length) return <span className="note">No visible change</span>;
  return <span>{changed.map(([k, l]) => <span key={k} style={{ display: "block" }}>{l}: <span className="chg-old">{val(k, b[k])}</span> → <span className="chg-new">{val(k, a[k])}</span></span>)}</span>;
}

/** Andrew's list of what clients added, changed or deleted, with a way to tick them off. */
export default function ChangesTable({ changes }: { changes: Change[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const open = changes.filter((c) => !c.reviewed);
  async function review(ids: number[]) {
    setBusy(true);
    await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "review", ids }) });
    setBusy(false);
    router.refresh();
  }
  return (
    <section className="panel">
      <div className="pad row" style={{ justifyContent: "space-between" }}>
        <div><h2 style={{ margin: 0 }}>Client changes</h2>
          <p className="note" style={{ margin: 0 }}>Every transaction a client added, changed or deleted. {open.length ? `${open.length} not reviewed yet.` : "All reviewed."}</p></div>
        {open.length > 0 && <button className="btn" disabled={busy} onClick={() => review(open.map((c) => c.id))}>Mark all reviewed</button>}
      </div>
      <div className="scroll"><table>
        <thead><tr><th>When (UTC)</th><th className="l">Who</th><th className="l">Business</th><th className="l">What</th><th className="l">Details</th><th></th></tr></thead>
        <tbody>
          {changes.map((c) => <tr key={c.id} style={c.reviewed ? { opacity: 0.6 } : {}}>
            <td className="num">{c.at.slice(0, 16).replace("T", " ")}</td>
            <td className="l">{c.who}</td>
            <td className="l">{c.business}</td>
            <td className="l">{c.action === "add" ? "Added" : c.action === "edit" ? "Changed" : "Deleted"}</td>
            <td className="l"><Diff c={c} /></td>
            <td>{c.reviewed ? <span className="note">Reviewed</span> : <button className="btn small" disabled={busy} onClick={() => review([c.id])}>Reviewed</button>}</td>
          </tr>)}
          {!changes.length && <tr><td colSpan={6} className="muted">No client changes yet.</td></tr>}
        </tbody>
      </table></div>
    </section>
  );
}
