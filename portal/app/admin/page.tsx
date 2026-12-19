import { redirect } from "next/navigation";
import { currentViewer, serviceClient } from "@/lib/supabase/server";
import { realDataAllowed, invitesAllowed } from "@/lib/guard";
import Header from "@/components/Header";
import AdminTools from "@/components/AdminTools";
import ChangesTable, { type Change } from "@/components/ChangesTable";

export const dynamic = "force-dynamic";

export default async function Admin() {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  if (!viewer.isAdmin) redirect("/");
  const sb = serviceClient();
  const [{ data: clients }, { data: members }, { data: profiles }, { data: log }, { data: changes, error: changesError }] = await Promise.all([
    sb.from("clients").select("*").order("name"),
    sb.from("client_members").select("client_id,user_id"),
    sb.from("profiles").select("user_id,email,is_admin"),
    sb.from("audit_log").select("id,at,user_id,client_id,action,detail").order("at", { ascending: false }).limit(100),
    sb.from("book_changes").select("id,at,user_id,user_email,client_id,collection,action,before,after,reviewed_at").order("at", { ascending: false }).limit(200),
  ]);
  const emailOf = new Map((profiles ?? []).map((p) => [p.user_id, p.email]));
  const nameOf = new Map((clients ?? []).map((c) => [c.id, c.name]));
  const counts = new Map<string, number>();
  for (const c of clients ?? []) {
    const { count } = await sb.from("book_records").select("*", { count: "exact", head: true }).eq("client_id", c.id);
    counts.set(c.id, count ?? 0);
  }

  return (
    <>
      <Header email={viewer.email} isAdmin />
      <main className="wrap stack">
        <h1>Admin</h1>
        {realDataAllowed() && !invitesAllowed() && <div className="banner">Real books are on. Client invites are still off, so only your test email addresses can be invited.</div>}
        {!realDataAllowed() && <div className="banner">Test mode: only sample books and your test email addresses are allowed. Real clients stay off until you approve go-live.</div>}
        <AdminTools
          clients={(clients ?? []).map((c) => ({
            id: c.id, name: c.name, key: c.book_key, sample: c.is_sample, synced: c.synced_at, locked: c.locked_through ?? null, records: counts.get(c.id) ?? 0,
            people: (members ?? []).filter((m) => m.client_id === c.id).map((m) => ({ userId: m.user_id, email: emailOf.get(m.user_id) ?? "?" })),
          }))}
        />
        {changesError
          ? <div className="banner">Client editing isn&apos;t switched on in the database yet (run 002_client_edits.sql in Supabase).</div>
          : <ChangesTable changes={(changes ?? []).map((c): Change => ({
              id: c.id, at: String(c.at), who: c.user_email ?? emailOf.get(c.user_id) ?? "—", business: nameOf.get(c.client_id) ?? "—",
              action: c.action, before: c.before, after: c.after, reviewed: !!c.reviewed_at, collection: c.collection,
            }))} />}
        <section className="panel">
          <div className="pad"><h2>Activity log</h2><p className="note" style={{ margin: 0 }}>Last 100 events: sign-ins to books, assistant questions, imports and access changes.</p></div>
          <div className="scroll"><table>
            <thead><tr><th>When (UTC)</th><th className="l">Who</th><th className="l">Business</th><th className="l">What</th></tr></thead>
            <tbody>{(log ?? []).map((r) => <tr key={r.id}>
              <td className="num">{String(r.at).slice(0, 16).replace("T", " ")}</td>
              <td className="l">{emailOf.get(r.user_id) ?? "—"}</td>
              <td className="l">{nameOf.get(r.client_id) ?? "—"}</td>
              <td className="l">{r.action}{r.action === "assistant.answer" && r.detail ? <span className="note"> · {String(r.detail.model ?? "").replace("claude-", "")} · ${Number(r.detail.cost ?? 0).toFixed(3)} · {r.detail.cacheRead ? `cached ${r.detail.cacheRead}` : `cache saved ${r.detail.cacheWrite ?? 0}`}</span> : null}</td>
            </tr>)}</tbody>
          </table></div>
        </section>
      </main>
    </>
  );
}
