"use client";
import { useState } from "react";

type Client = { id: string; name: string; key: string | null; sample: boolean; synced: string | null; locked?: string | null; records: number; people: { userId: string; email: string }[] };

async function call(body: unknown) {
  const res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({ error: "Something went wrong." }));
  return out as { ok?: boolean; message?: string; error?: string; needsForce?: boolean };
}

export default function AdminTools({ clients }: { clients: Client[] }) {
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [clientId, setClientId] = useState(clients[0]?.id ?? "");

  async function run(body: unknown) {
    setBusy(true); setMsg({});
    const r = await call(body);
    setBusy(false);
    if (r.error) setMsg({ error: r.error }); else { setMsg({ ok: r.message }); setTimeout(() => location.reload(), 900); }
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    try {
      const bundle = JSON.parse(await f.text());
      setBusy(true); setMsg({});
      let r = await call({ action: "import", bundle });
      if (r.needsForce && confirm(r.error + "\n\nReplace them anyway?")) r = await call({ action: "import", bundle, force: true });
      setBusy(false);
      if (r.error) setMsg({ error: r.error }); else { setMsg({ ok: r.message }); setTimeout(() => location.reload(), 900); }
    }
    catch { setMsg({ error: "That file isn't a valid books bundle (.json)." }); }
  }

  return (
    <>
      {msg.ok && <div className="banner" style={{ background: "#e3f3ea" }}>{msg.ok}</div>}
      {msg.error && <div className="banner">{msg.error}</div>}
      <section className="panel pad stack">
        <h2>Import books</h2>
        <p className="note" style={{ margin: 0 }}>Choose a synced-clients .json bundle from your Client Books app. Each book in it replaces that business&apos;s books here.</p>
        <input type="file" accept=".json,application/json" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
        <p className="note" style={{ margin: 0 }}><button className="btn small" disabled={busy} onClick={() => run({ action: "testEmail" })}>Send test email</button> Sends the daily changes email to you now, to check email works.</p>
        <p className="note" style={{ margin: 0 }}>Backup: <a href="/api/export">download every business&apos;s books</a> as one file in the same Client Books format.</p>
      </section>
      <section className="panel pad stack">
        <h2>Give someone access</h2>
        <div className="row">
          <input type="email" placeholder="their email" value={email} onChange={(e) => setEmail(e.target.value)} style={{ flex: "1 1 220px" }} />
          <select value={clientId} onChange={(e) => setClientId(e.target.value)}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <button className="btn primary" disabled={busy || !email || !clientId} onClick={() => run({ action: "invite", email, clientId })}>Send invitation</button>
        </div>
        <p className="note" style={{ margin: 0 }}>They get an email to choose a password, then set up two-step sign-in. They will only ever see the business you pick.</p>
      </section>
      <section className="panel scroll">
        <table>
          <thead><tr><th>Business</th><th className="l">Who can see it</th><th>Records</th><th className="l">Updated</th><th className="l">Closed through</th><th></th></tr></thead>
          <tbody>{clients.map((c) => <tr key={c.id}>
            <td><a href={`/?client=${c.id}`}>{c.name}</a>{c.sample && <div className="note">sample · {c.key}</div>}</td>
            <td className="l">{c.people.length ? c.people.map((p) => <div key={p.userId} className="row">{p.email}
              <button className="btn small" disabled={busy} onClick={() => run({ action: "revoke", clientId: c.id, userId: p.userId })}>Remove</button></div>) : <span className="muted">No one yet</span>}</td>
            <td className="num">{c.records}</td>
            <td className="l">{c.synced?.slice(0, 10) ?? ""}</td>
            <td className="l"><input type="date" aria-label={`Books closed through, ${c.name}`} defaultValue={c.locked ?? ""} disabled={busy}
              title="Clients can't change anything dated on or before this date" onChange={(e) => run({ action: "lock", clientId: c.id, date: e.target.value })} /></td>
            <td><div className="row" style={{ justifyContent: "flex-end" }}><a className="btn small" href={`/?client=${c.id}`}>View books</a><a className="btn small" href={`/api/export?client=${c.id}`} title="Download in Client Books format">Download</a><button className="btn small" disabled={busy} onClick={() => { if (confirm(`Delete ${c.name} and all its records from the portal? This can't be undone.`)) run({ action: "deleteClient", clientId: c.id }); }}>Delete</button></div></td>
          </tr>)}
          {!clients.length && <tr><td colSpan={6} className="muted">No businesses yet. Import a books bundle above.</td></tr>}</tbody>
        </table>
      </section>
    </>
  );
}
