import { currentViewer, serviceClient, audit } from "@/lib/supabase/server";
import { COLLECTIONS } from "@/lib/books";
import { sendDailyDigest } from "@/lib/digest";
import { realDataAllowed, invitesAllowed, testEmails, isSampleKey } from "@/lib/guard";

export const runtime = "nodejs";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => Response.json(body, { status });

type BundleBook = { key: string; client: Record<string, unknown> & { name?: string }; data: Record<string, (Record<string, unknown> & { id?: string })[]>; syncedAt?: number };

export async function POST(req: Request) {
  const viewer = await currentViewer();
  if (!viewer?.isAdmin) return json({ error: "Admins only." }, 403);
  const sb = serviceClient();
  const body = await req.json().catch(() => null) as { action?: string; [k: string]: unknown } | null;
  if (!body?.action) return json({ error: "Bad request" }, 400);

  if (body.action === "import") {
    const bundle = body.bundle as { books?: BundleBook[] } | undefined;
    const books = Array.isArray(bundle?.books) ? bundle!.books : [];
    if (!books.length) return json({ error: "That file has no books in it. Pick a synced-clients .json file." }, 400);
    const blocked = books.filter((b) => !isSampleKey(String(b.key ?? "")));
    if (!realDataAllowed() && blocked.length)
      return json({ error: `Real books are switched off until you approve go-live. Only sample books (keys starting "sample-") can be imported. Blocked: ${blocked.map((b) => b.key).join(", ")}` }, 400);
    // Re-importing replaces a business's records. Stop if clients changed them
    // since the last import, unless Andrew confirms he's already brought those changes in.
    if (!body.force) {
      const keys = books.map((b) => String(b.key ?? "").trim()).filter(Boolean);
      const { data: existing } = await sb.from("clients").select("id,name,synced_at").in("book_key", keys);
      const touched: string[] = [];
      for (const c of existing ?? []) {
        const { count, error: ce } = await sb.from("book_changes").select("id", { count: "exact", head: true })
          .eq("client_id", c.id).gt("at", c.synced_at ?? "1970-01-01");
        if (!ce && (count ?? 0) > 0) touched.push(`${c.name} (${count})`);
      }
      if (touched.length)
        return json({ needsForce: true, error: `Clients have changed these books in the portal since your last import: ${touched.join(", ")}. Importing will replace their changes. Check "Client changes" below first.` }, 409);
    }
    const done: string[] = [];
    for (const b of books) {
      const key = String(b.key ?? "").trim();
      const name = String(b.client?.name ?? key).trim();
      if (!key || !name) continue;
      const c = b.client ?? {};
      const settings: Record<string, unknown> = Object.fromEntries(Object.entries(c).filter(([k]) => !["name", "entityType"].includes(k)));
      if (typeof (b as { url?: unknown }).url === "string") settings.url = (b as { url?: string }).url;
      if (typeof (b as { lastChange?: unknown }).lastChange === "number") settings.lastChange = (b as { lastChange?: number }).lastChange;
      const { data: row, error } = await sb.from("clients").upsert({
        book_key: key, name, entity_type: (c.entityType as string) || null, settings,
        is_sample: isSampleKey(key), synced_at: new Date(b.syncedAt || Date.now()).toISOString(),
      }, { onConflict: "book_key" }).select("id").single();
      if (error || !row) return json({ error: `Couldn't save ${name}: ${error?.message}` }, 500);
      // Replace this client's records with the ones in the file.
      await sb.from("book_records").delete().eq("client_id", row.id);
      const records = COLLECTIONS.flatMap((col) => (b.data?.[col] ?? [])
        .filter((r) => r && typeof r === "object" && r.id && !r.deleted)
        .map((r) => ({ client_id: row.id, collection: col, id: String(r.id), date: typeof r.date === "string" ? r.date : null, record: r })));
      for (let i = 0; i < records.length; i += 500) {
        const { error: e2 } = await sb.from("book_records").insert(records.slice(i, i + 500));
        if (e2) return json({ error: `Couldn't save records for ${name}: ${e2.message}` }, 500);
      }
      done.push(`${name} (${records.length} records)`);
      await audit(viewer.id, row.id, "admin.import", { key, records: records.length });
    }
    return json({ ok: true, message: `Imported ${done.join(", ")}.` });
  }

  if (body.action === "invite") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const clientId = String(body.clientId ?? "");
    if (!email.includes("@") || !clientId) return json({ error: "Enter an email and pick a business." }, 400);
    if (!invitesAllowed() && !testEmails().includes(email))
      return json({ error: "Inviting real clients is still switched off. Only your test email addresses can be invited for now. Ask Claude to switch invites on when you are ready." }, 400);
    const origin = new URL(req.url).origin;
    let userId: string | undefined;
    const inv = await sb.auth.admin.inviteUserByEmail(email, { redirectTo: `${origin}/auth/callback?next=/set-password` });
    if (inv.error) {
      // Already has an account: just give them access.
      const { data: p } = await sb.from("profiles").select("user_id").eq("email", email).maybeSingle();
      if (!p) return json({ error: inv.error.message }, 400);
      userId = p.user_id;
    } else userId = inv.data.user?.id;
    if (!userId) return json({ error: "Couldn't create the invitation." }, 500);
    const { error } = await sb.from("client_members").upsert({ client_id: clientId, user_id: userId, role: "viewer" });
    if (error) return json({ error: error.message }, 500);
    await audit(viewer.id, clientId, "admin.grant_access", { email });
    return json({ ok: true, message: inv.error ? `${email} already had an account; access added.` : `Invitation sent to ${email}.` });
  }

  if (body.action === "testEmail") {
    const out = await sendDailyDigest(true);
    if (out.error || out.skipped) return json({ error: String(out.error ?? out.skipped) }, 500);
    return json({ ok: true, message: "Test email sent. Check your inbox (and spam) in a minute." });
  }

  if (body.action === "lock") {
    const clientId = String(body.clientId ?? "");
    const date = String(body.date ?? "");
    if (!clientId || (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))) return json({ error: "Pick a date." }, 400);
    const { error } = await sb.from("clients").update({ locked_through: date || null }).eq("id", clientId);
    if (error) return json({ error: error.message.includes("locked_through") ? "Run 004_lock_periods.sql in Supabase first." : error.message }, 500);
    await audit(viewer.id, clientId, "admin.lock", { through: date || null });
    return json({ ok: true, message: date ? `Books closed through ${date}.` : "Books reopened." });
  }

  if (body.action === "review") {
    const ids = Array.isArray(body.ids) ? (body.ids as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 1000) : [];
    if (!ids.length) return json({ error: "Bad request" }, 400);
    const { error } = await sb.from("book_changes").update({ reviewed_at: new Date().toISOString(), reviewed_by: viewer.id }).in("id", ids).is("reviewed_at", null);
    if (error) return json({ error: error.message }, 500);
    await audit(viewer.id, null, "admin.review_changes", { count: ids.length });
    return json({ ok: true });
  }

  if (body.action === "revoke") {
    const { clientId, userId } = body as { clientId?: string; userId?: string };
    if (!clientId || !userId) return json({ error: "Bad request" }, 400);
    await sb.from("client_members").delete().eq("client_id", clientId).eq("user_id", userId);
    await audit(viewer.id, clientId, "admin.revoke_access", { userId });
    return json({ ok: true, message: "Access removed." });
  }

  if (body.action === "deleteClient") {
    const clientId = String(body.clientId ?? "");
    if (!clientId) return json({ error: "Bad request" }, 400);
    await sb.from("clients").delete().eq("id", clientId);
    await audit(viewer.id, null, "admin.delete_client", { clientId });
    return json({ ok: true, message: "Business and its records deleted." });
  }

  return json({ error: "Unknown action" }, 400);
}
