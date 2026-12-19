"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Book, Rec } from "@/lib/books";
import { browserClient } from "@/lib/supabase/browser";
import { splitOf, entityByDate } from "@/lib/entity";
import { ENTITY_LABEL } from "@/lib/books";

const METHODS = ["Card", "Cash", "Check", "Bank transfer", "Other"];
const s = (v: unknown) => (v == null ? "" : String(v));

/** Form to add a new transaction, or change or delete an existing one. */
export default function EntryEditor({ book, entry, photo, onClose }: { book: Book; entry?: Rec; photo?: File; onClose: () => void }) {
  const router = useRouter();
  const cats = (book.client.settings?.categories ?? {}) as { income?: string[]; expense?: string[] };
  const [type, setType] = useState<"income" | "expense">(entry?.type === "income" ? "income" : "expense");
  const [f, setF] = useState({
    date: s(entry?.date) || new Date().toISOString().slice(0, 10),
    amount: entry ? (Number(entry.amountCents ?? 0) / 100).toFixed(2) : "",
    category: s(entry?.category),
    party: s(entry?.party), description: s(entry?.description),
    method: s(entry?.method) || "Card", notes: s(entry?.notes),
    hasReceipt: !!entry?.receiptId, entity: s(entry?.entity),
  });
  const split = splitOf(book.client);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState("");
  const started = useRef(false);

  // Snap a receipt: shrink the photo, have the assistant read it, and fill in the form to check.
  async function readPhoto(p: File) {
    setError(""); setReading("Reading the receipt…");
    let jpeg: File;
    if (p.type === "application/pdf" || /\.pdf$/i.test(p.name)) {
      setFile(p);
      if (p.size > 3_000_000) { setReading(""); setError("That PDF is too big to read automatically. It will still be attached when you press Save. Please type the details."); return; }
      return askToRead(new File([p], p.name, { type: "application/pdf" }));
    }
    try {
      jpeg = await shrink(p);
    } catch {
      // The browser can't open this kind of picture (for example an iPhone HEIC photo on a PC). Keep it to attach anyway.
      setFile(p); setReading("");
      setError("This browser can't open that kind of photo, so I couldn't read it. It will still be attached when you press Save. Please type the details.");
      return;
    }
    setFile(jpeg);
    return askToRead(jpeg);
  }
  async function askToRead(doc: File) {
    try {
      const data = await toBase64(doc);
      const r = await fetch("/api/receipts/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: book.client.id, type: doc.type, data }) });
      const out = await r.json().catch(() => ({ error: `Couldn't read the receipt (error ${r.status}).` }));
      if (!r.ok) { setReading(""); setError((out.error || "Couldn't read the receipt.") + " The photo will still be attached when you press Save."); return; }
      setType("expense");
      setF((cur) => ({
        ...cur, date: out.date || cur.date, amount: out.amount || cur.amount, category: out.category || cur.category,
        party: out.party || cur.party, description: out.description || cur.description, method: out.method || cur.method,
      }));
      setReading("Filled in from the photo. Please check everything, then press Save.");
    } catch {
      setReading("");
      setError("Couldn't reach the portal to read the photo. Check your connection and try again, or type the details. The photo will still be attached when you press Save.");
    }
  }
  useEffect(() => { if (photo && !started.current) { started.current = true; readPhoto(photo); } }); // eslint-disable-line react-hooks/exhaustive-deps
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
    if (!r.ok) { setBusy(false); setError(out.error || "Something went wrong."); return; }
    if (file && action !== "delete" && type === "expense") {
      const problem = await uploadReceipt(book.client.id, out.id ?? entry?.id, file);
      if (problem) { setBusy(false); setError(`The transaction was saved, but the receipt wasn't: ${problem}`); router.refresh(); return; }
    }
    setBusy(false);
    onClose();
    router.refresh();
  }

  return (
    <div className="panel pad stack" style={{ border: "2px solid var(--brand)" }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>{entry ? "Change this transaction" : "Add a transaction"}</h2>
        {!entry && <label className="btn">📷 Snap a receipt<input type="file" accept="image/*,application/pdf" capture="environment" hidden onChange={(e) => { const p = e.target.files?.[0]; if (p) readPhoto(p); }} /></label>}
      </div>
      {reading && <p className="note" style={{ margin: 0, color: "var(--brand)" }}>{reading}</p>}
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
        {split && <label>Books<select value={f.entity} onChange={set("entity")}>
          <option value="">By date ({ENTITY_LABEL[entityByDate(split, f.date)] ?? entityByDate(split, f.date)})</option>
          {[split.before, split.after].map((k) => <option key={k} value={k}>{ENTITY_LABEL[k] ?? k}</option>)}
        </select></label>}
        <label>Paid with<select value={f.method} onChange={set("method")}>
          {[...METHODS, ...(METHODS.includes(f.method) ? [] : [f.method])].map((m) => <option key={m}>{m}</option>)}
        </select></label>
      </div>
      {type === "expense" && <div className="stack" style={{ gap: 6 }}>
        <label>Receipt photo or PDF (optional, up to 10 MB)
          <input type="file" accept="image/*,application/pdf" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        {entry?.receiptFile ? <a href={`/api/receipts?client=${book.client.id}&entry=${entry.id}`} target="_blank" rel="noopener">View the receipt on file</a> : null}
        {!file && !entry?.receiptFile && <label className="row"><input type="checkbox" checked={f.hasReceipt} onChange={(e) => setF({ ...f, hasReceipt: e.target.checked })} /> I have a paper receipt for this</label>}
      </div>}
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

/** Sends a receipt straight to private storage with a one-time link, then attaches it. Returns a problem, or "". */
async function uploadReceipt(clientId: string, entryId: string, file: File): Promise<string> {
  const post = (body: unknown) => fetch("/api/receipts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) }) as { ok: boolean; error?: string; path?: string; token?: string });
  const start = await post({ step: "start", clientId, entryId, type: file.type, size: file.size });
  if (!start.ok || !start.path || !start.token) return start.error || "upload couldn't start";
  const { error } = await browserClient().storage.from("receipts").uploadToSignedUrl(start.path, start.token, file, { contentType: file.type });
  if (error) return error.message;
  const done = await post({ step: "done", clientId, entryId, path: start.path });
  return done.ok ? "" : done.error || "couldn't attach it";
}

/** Turns a phone photo into a JPEG no bigger than 1600 pixels, so it uploads fast and any browser can show it. */
async function shrink(file: File): Promise<File> {
  const img = await decode(file);
  const w = img.width, h = img.height;
  if (!w || !h) throw new Error("empty");
  const scale = Math.min(1, 1600 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); // see-through PNGs turn white, not black
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob: Blob = await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/jpeg", 0.85));
  return new File([blob], "receipt.jpg", { type: "image/jpeg" });
}
/** Opens a picture two ways, since some browsers refuse one or the other. */
async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* try the other way */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
function toBase64(file: File): Promise<string> {
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => no(r.error);
    r.readAsDataURL(file);
  });
}
