"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Book, Rec } from "@/lib/books";

type Field = { name: string; label: string; from?: string; kind?: "date" | "money" | "number" | "select"; options?: string[]; hint?: string };
export type EditableCollection = "trips" | "fuel" | "invoices";

const s = (v: unknown) => (v == null ? "" : String(v));
const today = () => new Date().toISOString().slice(0, 10);

export function fieldsFor(coll: EditableCollection, book: Book): Field[] {
  const trucks = (book.client.settings?.trucks as string[] | undefined) ?? [];
  const truck: Field = trucks.length ? { name: "truck", label: "Truck", kind: "select", options: trucks } : { name: "truck", label: "Truck" };
  if (coll === "trips") return [
    { name: "date", label: "Date", kind: "date" }, { name: "state", label: "State", hint: "KY" }, truck,
    { name: "startOdo", label: "Start odometer", kind: "number" }, { name: "endOdo", label: "End odometer", kind: "number" },
    { name: "miles", label: "Miles (if no odometer)", kind: "number" },
  ];
  if (coll === "fuel") return [
    { name: "date", label: "Date", kind: "date" }, { name: "state", label: "State", hint: "KY" }, truck,
    { name: "gallons", label: "Gallons", kind: "number" }, { name: "amount", label: "Cost ($)", from: "amountCents", kind: "money" },
    { name: "vendor", label: "Fuel stop", hint: "Pilot" },
  ];
  return [
    { name: "date", label: "Invoice date", kind: "date" }, { name: "number", label: "Invoice #" },
    { name: "billTo", label: "Bill to" }, { name: "job", label: "Job" },
    { name: "total", label: "Total ($)", from: "totalCents", kind: "money" },
    { name: "status", label: "Status", kind: "select", options: ["open", "paid", "void"] },
    { name: "dueDate", label: "Due date", kind: "date" }, { name: "paidDate", label: "Paid on", kind: "date" },
    { name: "notes", label: "Note" },
  ];
}

const TITLE: Record<EditableCollection, [string, string]> = {
  trips: ["Add miles", "Change these miles"], fuel: ["Add a fuel purchase", "Change this fuel purchase"], invoices: ["Add an invoice", "Change this invoice"],
};

/** Form to add, change or delete a mileage, fuel or invoice record. */
export default function RecordEditor({ book, coll, record, onClose }: { book: Book; coll: EditableCollection; record?: Rec; onClose: () => void }) {
  const router = useRouter();
  const fields = fieldsFor(coll, book);
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((x) => {
    const v = record?.[x.from ?? x.name];
    if (x.kind === "money") return [x.name, v == null ? "" : (Number(v) / 100).toFixed(2)];
    if (x.kind === "date" && x.name === "date") return [x.name, s(v) || today()];
    if (x.kind === "select") return [x.name, s(v) || (x.options?.[0] ?? "")];
    return [x.name, s(v)];
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = coll === "invoices" && Array.isArray(record?.items) && (record!.items as unknown[]).length > 0;

  async function send(action: "add" | "edit" | "delete") {
    setBusy(true); setError("");
    const r = await fetch("/api/books", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, clientId: book.client.id, collection: coll, id: record?.id, fields: f }),
    });
    const out = await r.json().catch(() => ({ error: "Something went wrong." }));
    setBusy(false);
    if (!r.ok) { setError(out.error || "Something went wrong."); return; }
    onClose();
    router.refresh();
  }

  return (
    <div className="panel pad stack" style={{ border: "2px solid var(--brand)" }}>
      <h2 style={{ margin: 0 }}>{TITLE[coll][record ? 1 : 0]}</h2>
      {coll === "fuel" && <p className="note" style={{ margin: 0 }}>This also adds or updates the matching Fuel expense in your transactions.</p>}
      <div className="form-grid">
        {fields.map((x) => {
          if (coll === "invoices" && x.name === "paidDate" && f.status !== "paid") return null;
          const common = { value: f[x.name] ?? "", onChange: (e: { target: { value: string } }) => setF({ ...f, [x.name]: e.target.value }) };
          return <label key={x.name}>{x.label}
            {x.kind === "select"
              ? <select {...common}>{[...(x.options ?? []), ...(f[x.name] && !(x.options ?? []).includes(f[x.name]) ? [f[x.name]] : [])].map((o) => <option key={o}>{o}</option>)}</select>
              : <input {...common} type={x.kind === "date" ? "date" : "text"} inputMode={x.kind === "money" || x.kind === "number" ? "decimal" : undefined}
                  placeholder={x.hint ?? (x.kind === "money" ? "0.00" : "")} disabled={locked && x.name === "total"} />}
          </label>;
        })}
      </div>
      {locked && <p className="note" style={{ margin: 0 }}>This invoice&apos;s total comes from its line items, so AD Accounting changes it.</p>}
      {error && <p style={{ color: "var(--warn)", margin: 0 }}>{error}</p>}
      <div className="row">
        <button className="btn primary" disabled={busy} onClick={() => send(record ? "edit" : "add")}>{busy ? "Saving…" : "Save"}</button>
        <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
        {record && <button className="btn" style={{ marginLeft: "auto", color: "var(--warn)" }} disabled={busy}
          onClick={() => { if (confirm("Delete this? AD Accounting will see that it was deleted.")) send("delete"); }}>Delete</button>}
      </div>
      <p className="note" style={{ margin: 0 }}>AD Accounting sees every addition and change you make.</p>
    </div>
  );
}
