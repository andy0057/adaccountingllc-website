import { randomBytes } from "crypto";
import { userClient, serviceClient, currentViewer } from "@/lib/supabase/server";
import { realDataAllowed } from "@/lib/guard";
import { cleanEntry, type EntryInput } from "@/lib/entry";
import type { Rec } from "@/lib/books";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) => Response.json(body, { status });

// Clients add, change and delete their own income and expense entries here.
// Every change is saved together with a change-log row (before and after) by
// the database function apply_book_change, so nothing changes unlogged.
export async function POST(req: Request) {
  const viewer = await currentViewer();
  if (!viewer) return json({ error: "Please sign in again." }, 401);
  const body = await req.json().catch(() => null) as
    { action?: string; clientId?: string; id?: string; entry?: EntryInput } | null;
  const action = body?.action;
  const clientId = typeof body?.clientId === "string" ? body.clientId : "";
  if (!clientId || !["add", "edit", "delete"].includes(action ?? "")) return json({ error: "Bad request" }, 400);

  // Row-level security: this finds the business only if the person belongs to it.
  const sb = await userClient();
  const { data: client } = await sb.from("clients").select("id,settings,is_sample").eq("id", clientId).maybeSingle();
  if (!client) return json({ error: "Not found" }, 404);
  if (!client.is_sample && !realDataAllowed())
    return json({ error: "Editing real books is switched off until go-live is approved." }, 403);

  const svc = serviceClient();
  let existing: Rec | undefined;
  const id = action === "add" ? "p" + randomBytes(8).toString("hex") : String(body?.id ?? "");
  if (action !== "add") {
    const { data: row } = await svc.from("book_records").select("record").eq("client_id", clientId)
      .eq("collection", "entries").eq("id", id).maybeSingle();
    if (!row || (row.record as Rec).deleted) return json({ error: "That entry no longer exists. Reload the page." }, 404);
    existing = { ...(row.record as Rec), id };
    // Entries tied to fuel, materials or labor records are changed by AD Accounting, so the two stay matched.
    const { count } = await svc.from("book_records").select("id", { count: "exact", head: true })
      .eq("client_id", clientId).eq("record->>entryId", id);
    if (existing.fuelId || (count ?? 0) > 0)
      return json({ error: "This entry is linked to a fuel, materials or labor record. Please ask AD Accounting to change it." }, 400);
  }

  const now = new Date().toISOString();
  let record: Record<string, unknown> | null = null;
  if (action === "delete") {
    record = { deletedBy: viewer.email, deletedAt: now };
  } else {
    const cats = (client.settings as { categories?: { income?: string[]; expense?: string[] } })?.categories;
    const checked = cleanEntry(body?.entry ?? {}, cats, existing);
    if (!checked.ok) return json({ error: checked.error }, 400);
    record = action === "add"
      ? { id, ...checked.fields, source: "portal", addedBy: viewer.email, addedAt: now }
      : { ...existing, ...checked.fields, id, updatedBy: viewer.email, updatedAt: now };
  }

  const { error } = await svc.rpc("apply_book_change", {
    p_client: clientId, p_user: viewer.id, p_email: viewer.email, p_collection: "entries",
    p_id: id, p_action: action, p_record: record,
  });
  if (error) {
    console.error("apply_book_change", error.message);
    return json({ error: "Couldn't save that. Please try again." }, 500);
  }
  return json({ ok: true, id });
}
