import { currentViewer, serviceClient, audit } from "@/lib/supabase/server";
import { COLLECTIONS } from "@/lib/books";

export const runtime = "nodejs";
export const maxDuration = 60;

// Downloads books in the same format as synced-clients.json (the Client Books
// bundle), so they can go back into the master Client Books app or be
// re-imported here. Admins only: ?client=<id> for one business, or all.
export async function GET(req: Request) {
  const viewer = await currentViewer();
  if (!viewer?.isAdmin) return new Response("Admins only.", { status: 403 });
  const sb = serviceClient();
  const only = new URL(req.url).searchParams.get("client");
  let q = sb.from("clients").select("id,name,book_key,entity_type,settings,synced_at").order("name");
  if (only) q = q.eq("id", only);
  const { data: clients, error } = await q;
  if (error) return new Response("Couldn't read the books.", { status: 500 });
  if (!clients?.length) return new Response("Not found", { status: 404 });

  const books = [];
  for (const c of clients) {
    const rows: { collection: string; record: Record<string, unknown> }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error: e } = await sb.from("book_records").select("collection,record").eq("client_id", c.id)
        .order("collection").order("id").range(from, from + 999);
      if (e) return new Response("Couldn't read the books.", { status: 500 });
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const data = Object.fromEntries(COLLECTIONS.map((col) => [col,
      rows.filter((r) => r.collection === col && !r.record.deleted).map((r) => r.record)]));
    const { url, lastChange, ...settings } = (c.settings ?? {}) as Record<string, unknown>;
    books.push({
      key: c.book_key ?? c.id,
      url: typeof url === "string" ? url : "",
      lastChange: typeof lastChange === "number" ? lastChange : Date.now(),
      syncedAt: Date.now(),
      client: { ...settings, name: c.name, ...(c.entity_type ? { entityType: c.entity_type } : {}) },
      data,
    });
  }
  await audit(viewer.id, only, "admin.export", { books: books.length });
  const day = new Date().toISOString().slice(0, 10);
  const name = only ? `${books[0].key}-books-${day}.json` : `synced-clients-${day}.json`;
  return new Response(JSON.stringify({ version: 1, books }), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"`,
      "Cache-Control": "no-store",
    },
  });
}
