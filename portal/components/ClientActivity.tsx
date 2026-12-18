"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Diff, type Change } from "./ChangesTable";

export type Event = { id: number; at: string; who: string; action: string };

const WORDS: Record<string, string> = {
  "books.view": "Opened the books", "assistant.question": "Asked the assistant", "assistant.answer": "Assistant answered",
  "receipt.view": "Opened a receipt", "admin.import": "Books imported", "admin.export": "Books downloaded",
  "admin.grant_access": "Access given", "admin.revoke_access": "Access removed",
};
const when = (at: string) => new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Andrew's side panel: this business's changes (to review) and its recent activity. */
export default function ClientActivity({ changes, events }: { changes: Change[]; events: Event[] }) {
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
    <aside className="panel pad stack" style={{ position: "sticky", top: 12, maxHeight: "calc(100vh - 24px)", overflow: "auto" }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Changes</h2>
        {open.length > 0 && <button className="btn small" disabled={busy} onClick={() => review(open.map((c) => c.id))}>Mark all reviewed</button>}
      </div>
      <p className="note" style={{ margin: 0 }}>{open.length ? `${open.length} not reviewed yet.` : changes.length ? "All reviewed." : "No changes by the client yet."}</p>
      {changes.map((c) => <div key={c.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 8, opacity: c.reviewed ? 0.6 : 1 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <strong>{c.action === "add" ? "Added" : c.action === "edit" ? "Changed" : "Deleted"}{c.collection && c.collection !== "entries" ? ` (${c.collection})` : ""}</strong>
          {c.reviewed ? <span className="note">Reviewed</span> : <button className="btn small" disabled={busy} onClick={() => review([c.id])}>Reviewed</button>}
        </div>
        <div className="note">{c.who} · {when(c.at)}</div>
        <div style={{ fontSize: 14 }}><Diff c={c} /></div>
      </div>)}
      <h2 style={{ margin: "12px 0 0" }}>Activity</h2>
      {events.map((e) => <div key={e.id} className="row" style={{ justifyContent: "space-between", fontSize: 14 }}>
        <span>{WORDS[e.action] ?? e.action} <span className="note">· {e.who}</span></span><span className="note">{when(e.at)}</span>
      </div>)}
      {!events.length && <p className="note" style={{ margin: 0 }}>Nothing yet.</p>}
    </aside>
  );
}
