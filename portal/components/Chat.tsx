"use client";
import { useRef, useState } from "react";

type Turn = { role: "user" | "assistant"; text: string };
const STARTERS = ["What were my total expenses last quarter?", "Which expenses are missing receipts?", "How much did I make this year so far?"];

export default function Chat({ clientId, businessName }: { clientId: string; businessName: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  async function ask(q: string) {
    q = q.trim();
    if (!q || busy) return;
    const next: Turn[] = [...turns, { role: "user", text: q }];
    setTurns([...next, { role: "assistant", text: "" }]); setText(""); setBusy(true);
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, messages: next }) });
      if (!res.ok || !res.body) throw new Error(await res.text());
      const reader = res.body.getReader(); const dec = new TextDecoder(); let acc = "";
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        acc += dec.decode(value, { stream: true });
        setTurns([...next, { role: "assistant", text: acc }]);
        end.current?.scrollIntoView({ block: "end" });
      }
    } catch (e) {
      setTurns([...next, { role: "assistant", text: (e instanceof Error && e.message) || "Sorry, something went wrong. Please try again." }]);
    } finally { setBusy(false); }
  }

  return (
    <section className="panel chat" aria-label="Ask about your books">
      <div className="pad" style={{ borderBottom: "1px solid var(--line)" }}>
        <h3>Ask about your books</h3>
        <p className="note" style={{ margin: 0 }}>Answers come from {businessName}&apos;s books only. For tax advice, contact AD Accounting.</p>
      </div>
      <div className="msgs">
        {!turns.length && <div className="stack" style={{ gap: 8 }}>
          {STARTERS.map((s) => <button key={s} className="btn small" style={{ justifyContent: "flex-start", textAlign: "left" }} onClick={() => ask(s)}>{s}</button>)}
        </div>}
        {turns.map((t, i) => <div key={i} className={`msg ${t.role}`}>{t.text || (busy && i === turns.length - 1 ? "Thinking…" : "")}</div>)}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <textarea rows={2} value={text} maxLength={4000} placeholder="Type a question…" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(text); } }} />
        <button className="btn primary" disabled={busy || !text.trim()}>Ask</button>
      </form>
    </section>
  );
}
