import { randomBytes } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { userClient, serviceClient, currentViewer } from "@/lib/supabase/server";
import { realDataAllowed } from "@/lib/guard";
import { cleanEntry, type EntryInput } from "@/lib/entry";
import { splitOf } from "@/lib/entity";
import { cleanTrip, cleanFuel, cleanInvoice } from "@/lib/records";
import type { Rec } from "@/lib/books";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) => Response.json(body, { status });
const newId = () => "p" + randomBytes(8).toString("hex");
const EDITABLE = ["entries", "trips", "fuel", "invoices"] as const;
type Editable = (typeof EDITABLE)[number];

async function getRecord(svc: SupabaseClient, clientId: string, collection: string, id: string): Promise<Rec | undefined> {
  const { data } = await svc.from("book_records").select("record").eq("client_id", clientId).eq("collection", collection).eq("id", id).maybeSingle();
  const r = data?.record as Rec | undefined;
  return r && !r.deleted ? { ...r, id } : undefined;
}

// Clients add, change and delete their own records here. Every change is saved
// together with a change-log row (before and after) by the database function
// apply_book_change, so nothing changes without being logged.
export async function POST(req: Request) {
  const viewer = await currentViewer();
  if (!viewer) return json({ error: "Please sign in again." }, 401);
  const body = await req.json().catch(() => null) as
    { action?: string; clientId?: string; collection?: string; id?: string; entry?: EntryInput; fields?: Record<string, unknown> } | null;
  const action = body?.action as "add" | "edit" | "delete" | undefined;
  const clientId = typeof body?.clientId === "string" ? body.clientId : "";
  const collection = (body?.collection ?? "entries") as Editable;
  if (!clientId || !action || !["add", "edit", "delete"].includes(action) || !EDITABLE.includes(collection))
    return json({ error: "Bad request" }, 400);

  // Row-level security: this finds the business only if the person belongs to it.
  const sb = await userClient();
  const { data: client } = await sb.from("clients").select("*").eq("id", clientId).maybeSingle();
  if (!client) return json({ error: "Not found" }, 404);
  if (!client.is_sample && !realDataAllowed())
    return json({ error: "Editing real books is switched off until go-live is approved." }, 403);
  const settings = (client.settings ?? {}) as { categories?: { income?: string[]; expense?: string[] } };

  const svc = serviceClient();
  const now = new Date().toISOString();
  const stamp = action === "add" ? { source: "portal", addedBy: viewer.email, addedAt: now } : { updatedBy: viewer.email, updatedAt: now };
  const apply = async (coll: string, id: string, act: string, record: Record<string, unknown>) => {
    const { error } = await svc.rpc("apply_book_change", {
      p_client: clientId, p_user: viewer.id, p_email: viewer.email, p_collection: coll, p_id: id, p_action: act, p_record: record,
    });
    if (error) console.error("apply_book_change", error.message);
    return !error;
  };
  const failed = () => json({ error: "Couldn't save that. Please try again." }, 500);

  const id = action === "add" ? newId() : String(body?.id ?? "");
  const existing = action === "add" ? undefined : await getRecord(svc, clientId, collection, id);
  if (action !== "add" && !existing) return json({ error: "That record no longer exists. Reload the page." }, 404);
  const deletion = { deletedBy: viewer.email, deletedAt: now };

  // Closed periods: clients can't touch anything dated on or before the lock date. Andrew can.
  const locked = typeof client.locked_through === "string" ? client.locked_through : "";
  if (locked && !viewer.isAdmin) {
    const newDate = String((body?.entry ?? body?.fields ?? {} as Record<string, unknown>).date ?? "");
    const closed = (d: unknown) => typeof d === "string" && d.length >= 10 && d.slice(0, 10) <= locked;
    if (closed(existing?.date) || (action !== "delete" && closed(newDate)))
      return json({ error: `The books are closed through ${locked}. Please ask AD Accounting to make changes before then.` }, 400);
  }

  if (collection === "entries") {
    if (existing) {
      if (existing.fuelId) return json({ error: "This entry comes from a fuel purchase. Change it on the Fuel tab." }, 400);
      const { count } = await svc.from("book_records").select("id", { count: "exact", head: true })
        .eq("client_id", clientId).eq("record->>entryId", id);
      if ((count ?? 0) > 0) return json({ error: "This entry is linked to a materials or labor record. Please ask AD Accounting to change it." }, 400);
    }
    if (action === "delete") return (await apply("entries", id, "delete", deletion)) ? json({ ok: true }) : failed();
    const checked = cleanEntry(body?.entry ?? body?.fields ?? {}, settings.categories, existing, splitOf(client));
    if (!checked.ok) return json({ error: checked.error }, 400);
    const record = { ...(existing ?? {}), id, ...checked.fields, ...stamp };
    return (await apply("entries", id, action, record)) ? json({ ok: true, id }) : failed();
  }

  if (collection === "trips" || collection === "invoices") {
    if (action === "delete") return (await apply(collection, id, "delete", deletion)) ? json({ ok: true }) : failed();
    const checked = collection === "trips" ? cleanTrip(body?.fields ?? {}) : cleanInvoice(body?.fields ?? {}, existing);
    if (!checked.ok) return json({ error: checked.error }, 400);
    const record = { ...(existing ?? {}), id, ...checked.fields, ...stamp };
    return (await apply(collection, id, action, record)) ? json({ ok: true, id }) : failed();
  }

  // Fuel: each purchase also has a matching expense entry (category Fuel),
  // as in the Client Books app. Both are changed and both are logged.
  const entryId = existing ? String(existing.entryId ?? "") : newId();
  const linked = entryId && action !== "add" ? await getRecord(svc, clientId, "entries", entryId) : undefined;
  if (action === "delete") {
    if (!(await apply("fuel", id, "delete", deletion))) return failed();
    if (linked && !(await apply("entries", entryId, "delete", deletion))) return failed();
    return json({ ok: true });
  }
  const checked = cleanFuel(body?.fields ?? {});
  if (!checked.ok) return json({ error: checked.error }, 400);
  const f = checked.fields as { date: string; state: string; gallons: number; amountCents: number; vendor: string };
  const fuelRecord = { ...(existing ?? {}), id, ...f, entryId: entryId || undefined, ...stamp };
  if (!(await apply("fuel", id, action, fuelRecord))) return failed();
  const expenseCats = settings.categories?.expense ?? [];
  const entryFields = {
    type: "expense", date: f.date, amountCents: f.amountCents,
    party: f.vendor || "Fuel stop", description: `${f.gallons} gal · ${f.state}`, fuelId: id,
  };
  if (linked) {
    if (!(await apply("entries", entryId, "edit", { ...linked, ...entryFields, updatedBy: viewer.email, updatedAt: now }))) return failed();
  } else if (action === "add") {
    const category = expenseCats.includes("Fuel") ? "Fuel" : expenseCats.find((c) => /fuel/i.test(c)) ?? "Fuel";
    if (!(await apply("entries", entryId, "add", { id: entryId, ...entryFields, category, method: "Card", receiptId: null, ...stamp }))) return failed();
  }
  return json({ ok: true, id });
}
