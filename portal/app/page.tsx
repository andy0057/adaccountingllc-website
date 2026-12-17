import { redirect } from "next/navigation";
import { userClient, currentViewer, audit } from "@/lib/supabase/server";
import { loadBook } from "@/lib/load";
import Header from "@/components/Header";
import BooksView from "@/components/BooksView";
import Chat from "@/components/Chat";
import ClientActivity from "@/components/ClientActivity";
import { serviceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  const sb = await userClient();
  // Row-level security: this returns only the clients this person may see.
  const { data: clients } = await sb.from("clients").select("id,name,is_sample").order("name");
  const list = clients ?? [];
  const wanted = (await searchParams).client;
  const chosen = list.find((c) => c.id === wanted) ?? list[0];
  const book = chosen ? await loadBook(sb, chosen.id) : null;
  if (book) await audit(viewer.id, book.client.id, "books.view");

  // Admin: show this business's changes and activity where clients see the assistant.
  let side: React.ReactNode = null;
  if (book && viewer.isAdmin) {
    const svc = serviceClient();
    const [{ data: changes }, { data: events }, { data: people }] = await Promise.all([
      svc.from("book_changes").select("id,at,user_email,collection,action,before,after,reviewed_at").eq("client_id", book.client.id).order("at", { ascending: false }).limit(100),
      svc.from("audit_log").select("id,at,user_id,action").eq("client_id", book.client.id).neq("action", "assistant.answer").order("at", { ascending: false }).limit(60),
      svc.from("profiles").select("user_id,email"),
    ]);
    const emailOf = new Map((people ?? []).map((p) => [p.user_id, p.email]));
    side = <ClientActivity
      changes={(changes ?? []).map((c) => ({ id: c.id, at: String(c.at), who: c.user_email ?? "—", business: book.client.name, action: c.action, before: c.before, after: c.after, reviewed: !!c.reviewed_at, collection: c.collection }))}
      events={(events ?? []).map((e) => ({ id: e.id, at: String(e.at), who: emailOf.get(e.user_id) ?? "—", action: e.action }))} />;
  }

  return (
    <>
      <Header email={viewer.email} isAdmin={viewer.isAdmin} />
      <main className="wrap stack">
        {list.length > 1 && (
          <form className="row" action="/">
            <label className="note" htmlFor="client">Business</label>
            <select id="client" name="client" defaultValue={chosen?.id}>
              {list.map((c) => <option key={c.id} value={c.id}>{c.name}{c.is_sample ? " (sample)" : ""}</option>)}
            </select>
            <button className="btn small">Open</button>
          </form>
        )}
        {!book ? (
          <div className="panel pad">
            <h2>Your books aren&apos;t in the portal yet</h2>
            <p className="muted">AD Accounting will let you know when they&apos;re ready. Questions? Call (606) 303-9091.</p>
          </div>
        ) : (
          <div className="layout">
            <BooksView book={book} canEdit={book.client.is_sample || process.env.PORTAL_ALLOW_REAL_DATA === "true"} />
            {viewer.isAdmin ? side : <Chat clientId={book.client.id} businessName={book.client.name} />}
          </div>
        )}
      </main>
    </>
  );
}
