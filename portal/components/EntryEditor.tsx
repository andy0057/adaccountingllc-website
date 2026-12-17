"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Book, Rec } from "@/lib/books";

const METHODS = ["Card", "Cash", "Check", "Bank transfer", "Other"];
const s = (v: unknown) => (v == null ? "" : String(v));

/** Form to add a new transaction, or change or delete an existing one. */
export default function EntryEditor({ book, entry, onClose }: { book: Book; entry?: Rec; onClose: () => void }) {
  const router = useRouter();
  const cats = (book.client.settings?.categories ?? {}) as { income?: string[]; expense?: string[] };
  const [type, setType] = useState<"income" | "expense">(entry?.type === "income" ? "income" : "expense");
  const [f, setF] = useState({
    date: s(entry?.date) || new Date().toISOString().slice(0, 10),
    amount: entry ? (Number(entry.amountCents ?? 0) / 100).toFixed(2) : "",
    category: s(entry?.category),
    party: s(entry?.party), description: s(entry?.description),
    method: s(entry?.method) || "Card", notes: s(entry?.notes),
    hasReceipt: !!entry?.receiptId,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = cats[type] ?? [];
  const options = [...list, ...(f.category && !list.includes(f.category) ? [f.category] : []), ...(list.includes("Uncategorized") ? [] : ["Uncategorized"])];
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function send(action: "add" | "edit" | "delete") {
    setBusy(true); setError("");
    const r = await fetch("/api/books", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, clientId: book.client.id, id: entry?.id, entry: { ...f, type } }),
    });
    const out = await r.json().catch(() => ({ error: "Something went wrong." }));
    setBusy(false);
    if (!r.ok) { setError(out.error || "Something went wrong."); return; }
    onClose();
    router.refresh();
  }

  return (
    <div className="panel pad stack" style={{ border: "2px solid var(--brand)" }}>
      <h2 style={{ margin: 0 }}>{entry ? "Change this transaction" : "Add a transaction"}</h2>
      <div className="row">
        <label><input type="radio" checked={type === "expense"} onChange={() => { setType("expense"); setF({ ...f, category: "" }); }} /> Expense (money out)</label>
        <label><input type="radio" checked={type === "income"} onChange={() => { setType("income"); setF({ ...f, category: "" }); }} /> Income (money in)</label>
      </div>
      <div className="form-grid">
        <label>Date<input type="date" value={f.date} onChange={set("date")} /></label>
        <label>Amount ($)<input inputMode="decimal" placeholder="0.00" value={f.amount} onChange={set("amount")} /></label>
        <label>Category<select value={f.category} onChange={set("category")}>
          <option value="">Choose…</option>
          {options.map((c) => <option key={c}>{c}</option>)}
        </select></label>
        <label>{type === "income" ? "Customer" : "Vendor"}<input value={f.party} onChange={set("party")} maxLength={120} /></label>
        <label>Description<input value={f.description} onChange={set("description")} maxLength={300} /></label>
        <label>Paid with<select value={f.method} onChange={set("method")}>
          {[...METHODS, ...(METHODS.includes(f.method) ? [] : [f.method])].map((m) => <option key={m}>{m}</option>)}
        </select></label>
      </div>
      {type === "expense" && <label className="row"><input type="checkbox" checked={f.hasReceipt} onChange={(e) => setF({ ...f, hasReceipt: e.target.checked })} /> I have a receipt for this</label>}
      <label>Note for AD Accounting (optional)<input value={f.notes} onChange={set("notes")} maxLength={500} /></label>
      {error && <p style={{ color: "var(--warn)", margin: 0 }}>{error}</p>}
      <div className="row">
        <button className="btn primary" disabled={busy} onClick={() => send(entry ? "edit" : "add")}>{busy ? "Saving…" : "Save"}</button>
        <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
        {entry && <button className="btn" style={{ marginLeft: "auto", color: "var(--warn)" }} disabled={busy}
          onClick={() => { if (confirm("Delete this transaction? AD Accounting will see that it was deleted.")) send("delete"); }}>Delete</button>}
      </div>
      <p className="note" style={{ margin: 0 }}>AD Accounting sees every addition and change you make.</p>
    </div>
  );
}
