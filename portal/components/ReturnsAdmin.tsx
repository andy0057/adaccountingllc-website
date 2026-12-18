"use client";
import { useMemo, useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

export type ReturnClient = { id: string; firstName: string; lastName: string; spouseLastName: string; zip: string; email: string; notes: string; years: number[] };
export type RequestRow = { id: number; at: string; ip: string; typed: string; year: number | null; result: string; ok: boolean; client: string; sentTo: string };
type Out = { ok?: boolean; message?: string; error?: string; path?: string; token?: string; url?: string; id?: string };

async function call(body: Record<string, unknown>): Promise<Out> {
  const res = await fetch("/api/admin/returns", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return res.json().catch(() => ({ error: "Something went wrong." }));
}

/** Upload one locked PDF for a client and year. Returns "" when it worked, otherwise what went wrong. */
async function uploadPdf(clientId: string, year: number, file: File): Promise<string> {
  if (file.type && file.type !== "application/pdf") return "That file isn't a PDF.";
  const start = await call({ action: "uploadStart", clientId, year, size: file.size });
  if (!start.ok || !start.path || !start.token) return start.error || "Upload couldn't start.";
  const { error } = await browserClient().storage.from("returns").uploadToSignedUrl(start.path, start.token, file, { contentType: "application/pdf" });
  if (error) return error.message;
  const done = await call({ action: "uploadDone", clientId, year, path: start.path });
  return done.ok ? "" : done.error || "Couldn't save it.";
}

const blank = { id: "", firstName: "", lastName: "", spouseLastName: "", zip: "", email: "", notes: "" };
const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export default function ReturnsAdmin({ enabled, years, clients, requests }: { enabled: boolean; years: number[]; clients: ReturnClient[]; requests: RequestRow[] }) {
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(blank);
  const [find, setFind] = useState("");
  const [uploadYear, setUploadYear] = useState(years[0]);
  const [bulk, setBulk] = useState<string[]>([]);
  const allYears = [...years, years[years.length - 1] - 1, years[years.length - 1] - 2];

  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    return q ? clients.filter((c) => `${c.firstName} ${c.lastName} ${c.spouseLastName} ${c.email} ${c.zip}`.toLowerCase().includes(q)) : clients;
  }, [clients, find]);

  async function run(body: Record<string, unknown>, reload = true) {
    setBusy(true); setMsg({});
    const r = await call(body);
    setBusy(false);
    if (r.error) setMsg({ error: r.error });
    else { setMsg({ ok: r.message }); if (reload) setTimeout(() => location.reload(), 800); }
    return r;
  }

  async function uploadOne(c: ReturnClient, file: File | undefined) {
    if (!file) return;
    if (c.years.includes(uploadYear) && !confirm(`${c.firstName} ${c.lastName} already has a ${uploadYear} copy. Replace it?`)) return;
    setBusy(true); setMsg({});
    const err = await uploadPdf(c.id, uploadYear, file);
    setBusy(false);
    if (err) setMsg({ error: err }); else { setMsg({ ok: `Saved the ${uploadYear} copy for ${c.firstName} ${c.lastName}.` }); setTimeout(() => location.reload(), 800); }
  }

  // Matches files to clients by name. Understands Drake's own names,
  // "2025 Tax Return Documents (John Smith - Client Copy).pdf" (and "John Smith and Jane - Client Copy"),
  // plus Last_First_YEAR.pdf.
  function parseName(name: string): { year: number; hits: ReturnClient[] } | null {
    const base = name.replace(/\.pdf$/i, "").trim();
    const drake = base.match(/^(\d{4})\b.*\((.+?)\s*-\s*Client Copy\)/i);
    if (drake) {
      const primary = drake[2].split(/\s+and\s+/i)[0].trim().split(/\s+/);
      // Try every split of the words into first name / last name ("Mary Ann Van Buren").
      const hits = new Set<ReturnClient>();
      for (let i = 1; i < primary.length; i++) {
        const first = key(primary.slice(0, i).join("")), last = key(primary.slice(i).join(""));
        clients.filter((c) => key(c.lastName) === last && key(c.firstName) === first).forEach((c) => hits.add(c));
      }
      return { year: Number(drake[1]), hits: [...hits] };
    }
    const m = base.match(/^(.+?)[_ -]+(.+?)[_ -]+(\d{4})$/);
    if (!m) return null;
    return { year: Number(m[3]), hits: clients.filter((c) => key(c.lastName) === key(m[1]) && key(c.firstName) === key(m[2])) };
  }

  async function uploadMany(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setMsg({}); const lines: string[] = [];
    for (const f of Array.from(files)) {
      const parsed = parseName(f.name);
      if (!parsed) { lines.push(`${f.name}: couldn't read a name and year from this file name; upload it on the client's row instead`); continue; }
      const { year: y, hits } = parsed;
      if (hits.length !== 1) { lines.push(`${f.name}: ${hits.length ? "more than one client with that name, upload it on their row" : "no client with that name; add them first"}`); continue; }
      const err = await uploadPdf(hits[0].id, Number(y), f);
      lines.push(`${f.name}: ${err || `saved for ${hits[0].firstName} ${hits[0].lastName}, ${y}`}`);
    }
    setBusy(false); setBulk(lines);
  }

  async function view(c: ReturnClient, y: number) {
    const r = await call({ action: "view", clientId: c.id, year: y });
    if (r.url) window.open(r.url, "_blank", "noopener"); else setMsg({ error: r.error });
  }

  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      {msg.ok && <div className="banner" style={{ background: "#e3f3ea" }}>{msg.ok}</div>}
      {msg.error && <div className="banner">{msg.error}</div>}

      <section className="panel pad stack">
        <h2>Request page on the website</h2>
        <div className="row">
          <strong className={enabled ? "pos" : "neg"}>{enabled ? "ON: clients can request copies" : "OFF: the page tells clients to call"}</strong>
          <button className="btn small" disabled={busy} onClick={() => run({ action: "toggle", enabled: !enabled })}>{enabled ? "Turn off" : "Turn on"}</button>
        </div>
        <p className="note" style={{ margin: 0 }}>Clients type their email, last name, ZIP code and a tax year ({years.join(", ")}). A copy is only ever sent to the email saved here, and the page shows the same message whether or not anything matched.</p>
      </section>

      <section className="panel pad stack">
        <h2>{form.id ? "Edit client" : "Add a client"}</h2>
        <div className="form-grid">
          <label>First name<input value={form.firstName} onChange={set("firstName")} /></label>
          <label>Last name<input value={form.lastName} onChange={set("lastName")} /></label>
          <label>Spouse&apos;s last name, if different<input value={form.spouseLastName} onChange={set("spouseLastName")} /></label>
          <label>ZIP code<input inputMode="numeric" maxLength={10} value={form.zip} onChange={set("zip")} /></label>
          <label>Email on file<input type="email" value={form.email} onChange={set("email")} /></label>
          <label>Notes (only you see these)<input value={form.notes} onChange={set("notes")} /></label>
        </div>
        <div className="row">
          <button className="btn primary" disabled={busy || !form.lastName || !form.zip || !form.email} onClick={() => run({ action: "saveClient", ...form })}>{form.id ? "Save changes" : "Add client"}</button>
          {form.id && <button className="btn" onClick={() => setForm(blank)}>Cancel</button>}
        </div>
      </section>

      <section className="panel pad stack">
        <h2>Upload many at once</h2>
        <p className="note" style={{ margin: 0 }}>Pick the locked PDFs just as Drake saved them, for example <code>2025 Tax Return Documents (John Smith - Client Copy).pdf</code>. Each is matched to the client with that first and last name, and the year comes from the file name. PDFs that open without a password are refused.</p>
        <input type="file" accept="application/pdf,.pdf" multiple disabled={busy} onChange={(e) => uploadMany(e.target.files)} />
        {bulk.length > 0 && <div className="stack" style={{ gap: 2 }}>{bulk.map((l, i) => <div key={i} className="note">{l}</div>)}<button className="btn small" style={{ justifySelf: "start" }} onClick={() => location.reload()}>Refresh list</button></div>}
      </section>

      <section className="panel">
        <div className="pad row">
          <h2 style={{ flex: 1 }}>Clients ({clients.length})</h2>
          <input placeholder="Search name, email or ZIP" value={find} onChange={(e) => setFind(e.target.value)} />
          <label className="note">Upload as tax year <select value={uploadYear} onChange={(e) => setUploadYear(Number(e.target.value))}>{allYears.map((y) => <option key={y}>{y}</option>)}</select></label>
        </div>
        <div className="scroll"><table>
          <thead><tr><th>Client</th><th className="l">Email on file</th><th className="l">ZIP</th><th className="l">Copies on file</th><th className="l">Upload {uploadYear}</th><th></th></tr></thead>
          <tbody>{shown.map((c) => <tr key={c.id}>
            <td>{c.firstName} {c.lastName}{c.spouseLastName && <div className="note">spouse: {c.spouseLastName}</div>}{c.notes && <div className="note">{c.notes}</div>}</td>
            <td className="l">{c.email}</td>
            <td className="l num">{c.zip}</td>
            <td className="l">{c.years.length ? c.years.map((y) => <div key={y} className="row">
              <button className="btn small" disabled={busy} onClick={() => view(c, y)} title="Open the locked PDF">{y}</button>
              <button className="btn small" disabled={busy} onClick={() => { if (confirm(`Delete the ${y} copy for ${c.firstName} ${c.lastName}?`)) run({ action: "deleteReturn", clientId: c.id, year: y }); }}>Delete</button>
            </div>) : <span className="muted">None yet</span>}</td>
            <td className="l"><input type="file" accept="application/pdf,.pdf" disabled={busy} aria-label={`Upload ${uploadYear} return for ${c.firstName} ${c.lastName}`} onChange={(e) => uploadOne(c, e.target.files?.[0])} /></td>
            <td><div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn small" disabled={busy} onClick={() => { setForm({ id: c.id, firstName: c.firstName, lastName: c.lastName, spouseLastName: c.spouseLastName, zip: c.zip, email: c.email, notes: c.notes }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button>
              <button className="btn small" disabled={busy} onClick={() => { if (confirm(`Delete ${c.firstName} ${c.lastName} and all their return copies? This can't be undone.`)) run({ action: "deleteClient", id: c.id }); }}>Delete</button>
            </div></td>
          </tr>)}
          {!shown.length && <tr><td colSpan={6} className="muted">{clients.length ? "No one matches that search." : "No clients yet. Add one above."}</td></tr>}</tbody>
        </table></div>
      </section>

      <section className="panel">
        <div className="pad"><h2>Request log</h2><p className="note" style={{ margin: 0 }}>Last 200 requests from the website, newest first (times in UTC).</p></div>
        <div className="scroll"><table>
          <thead><tr><th>When</th><th className="l">What they typed</th><th>Year</th><th className="l">Result</th><th className="l">Client</th><th className="l">Sent to</th><th className="l">Internet address</th></tr></thead>
          <tbody>{requests.map((r) => <tr key={r.id}>
            <td className="num">{r.at}</td><td className="l">{r.typed}</td><td className="num">{r.year ?? ""}</td>
            <td className={`l ${r.ok ? "pos" : ""}`}>{r.result}</td><td className="l">{r.client}</td><td className="l">{r.sentTo}</td><td className="l note">{r.ip}</td>
          </tr>)}
          {!requests.length && <tr><td colSpan={7} className="muted">No requests yet.</td></tr>}</tbody>
        </table></div>
      </section>
    </>
  );
}
