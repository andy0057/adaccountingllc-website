import { randomBytes } from "crypto";
import { currentViewer, serviceClient, audit } from "@/lib/supabase/server";
import { RETURNS_BUCKET, normEmail, normZip, validEmail, returnEmailAllowed, isLockedPdf } from "@/lib/returns";

export const runtime = "nodejs";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => Response.json(body, { status });
const TEST_MODE_MSG = "Test mode: real clients are switched off until you approve go-live. Only your test email addresses can be used for now.";

// Admin > Returns: clients' emails on file, locked return PDFs, the on/off switch.
export async function POST(req: Request) {
  const viewer = await currentViewer();
  if (!viewer?.isAdmin) return json({ error: "Admins only." }, 403);
  const sb = serviceClient();
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const action = String(body?.action ?? "");

  if (action === "toggle") {
    const enabled = !!body?.enabled;
    const { error } = await sb.from("return_settings").upsert({ id: 1, enabled, updated_at: new Date().toISOString() });
    if (error) return json({ error: error.message.includes("return_settings") ? "Run 005_tax_returns.sql in Supabase first." : error.message }, 500);
    await audit(viewer.id, null, "returns.page_" + (enabled ? "on" : "off"));
    return json({ ok: true, message: enabled ? "The request page is ON." : "The request page is OFF." });
  }

  if (action === "saveClient") {
    const id = String(body?.id ?? "");
    const row = {
      first_name: String(body?.firstName ?? "").trim().slice(0, 80),
      last_name: String(body?.lastName ?? "").trim().slice(0, 80),
      spouse_last_name: String(body?.spouseLastName ?? "").trim().slice(0, 80) || null,
      zip: normZip(body?.zip),
      email: normEmail(body?.email),
      notes: String(body?.notes ?? "").trim().slice(0, 500) || null,
      updated_at: new Date().toISOString(),
    };
    if (!row.last_name || row.zip.length !== 5 || !validEmail(row.email)) return json({ error: "Enter a last name, a 5-digit ZIP code and a valid email." }, 400);
    if (!returnEmailAllowed(row.email)) return json({ error: TEST_MODE_MSG }, 400);
    if (id) {
      const { data: old } = await sb.from("return_clients").select("email,zip,last_name,spouse_last_name").eq("id", id).maybeSingle();
      if (!old) return json({ error: "That client no longer exists." }, 404);
      const { error } = await sb.from("return_clients").update(row).eq("id", id);
      if (error) return json({ error: error.message }, 500);
      const changed: Record<string, unknown> = {};
      for (const k of ["email", "zip", "last_name", "spouse_last_name"] as const) if ((old[k] ?? null) !== (row[k] ?? null)) changed[k] = { from: old[k], to: row[k] };
      await audit(viewer.id, null, "returns.client_edit", { returnClient: id, ...changed });
      return json({ ok: true, message: "Saved." });
    }
    const { data, error } = await sb.from("return_clients").insert(row).select("id").single();
    if (error) return json({ error: error.message.includes("return_clients") ? "Run 005_tax_returns.sql in Supabase first." : error.message }, 500);
    await audit(viewer.id, null, "returns.client_add", { returnClient: data.id, email: row.email });
    return json({ ok: true, id: data.id, message: `Added ${row.first_name} ${row.last_name}.` });
  }

  if (action === "deleteClient") {
    const id = String(body?.id ?? "");
    const { data: files } = await sb.from("tax_returns").select("path").eq("client_id", id);
    if (files?.length) await sb.storage.from(RETURNS_BUCKET).remove(files.map((f) => f.path));
    const { error } = await sb.from("return_clients").delete().eq("id", id);
    if (error) return json({ error: error.message }, 500);
    await audit(viewer.id, null, "returns.client_delete", { returnClient: id, files: files?.length ?? 0 });
    return json({ ok: true, message: "Client and their return copies deleted." });
  }

  const clientId = String(body?.clientId ?? "");
  const year = Number(body?.year);
  const loadClient = async () => {
    const { data } = await sb.from("return_clients").select("id,email").eq("id", clientId).maybeSingle();
    return data;
  };

  if (action === "uploadStart") {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return json({ error: "Pick a tax year." }, 400);
    if (!(Number(body?.size) > 0 && Number(body?.size) <= 20 * 1024 * 1024)) return json({ error: "That file is over 20 MB." }, 400);
    const client = await loadClient();
    if (!client) return json({ error: "That client no longer exists." }, 404);
    if (!returnEmailAllowed(client.email)) return json({ error: TEST_MODE_MSG }, 400);
    const path = `${clientId}/${year}/${randomBytes(8).toString("hex")}.pdf`;
    const { data, error } = await sb.storage.from(RETURNS_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return json({ error: "Uploads aren't switched on yet (run 005_tax_returns.sql in Supabase)." }, 500);
    return json({ ok: true, path, token: data.token });
  }

  if (action === "uploadDone") {
    const path = String(body?.path ?? "");
    if (!path.startsWith(`${clientId}/${year}/`) || path.includes("..")) return json({ error: "Bad request" }, 400);
    const client = await loadClient();
    if (!client) return json({ error: "That client no longer exists." }, 404);
    const { data: file, error: dlErr } = await sb.storage.from(RETURNS_BUCKET).download(path);
    if (dlErr || !file) return json({ error: "The upload didn't finish. Please try again." }, 400);
    const check = isLockedPdf(new Uint8Array(await file.arrayBuffer()));
    if (!check.ok) { await sb.storage.from(RETURNS_BUCKET).remove([path]); return json({ error: check.reason }, 400); }
    const { data: old } = await sb.from("tax_returns").select("path").eq("client_id", clientId).eq("tax_year", year).maybeSingle();
    const { error } = await sb.from("tax_returns").upsert({ client_id: clientId, tax_year: year, path, size_bytes: file.size, uploaded_at: new Date().toISOString() });
    if (error) return json({ error: error.message }, 500);
    if (old?.path && old.path !== path) await sb.storage.from(RETURNS_BUCKET).remove([old.path]);
    await audit(viewer.id, null, "returns.upload", { returnClient: clientId, year, replaced: !!old });
    return json({ ok: true, message: old ? `Replaced the ${year} copy.` : `Saved the ${year} copy.` });
  }

  if (action === "view") {
    const { data: ret } = await sb.from("tax_returns").select("path").eq("client_id", clientId).eq("tax_year", year).maybeSingle();
    if (!ret) return json({ error: "No copy for that year." }, 404);
    const { data, error } = await sb.storage.from(RETURNS_BUCKET).createSignedUrl(ret.path, 120);
    if (error || !data) return json({ error: "Couldn't open it." }, 500);
    await audit(viewer.id, null, "returns.view", { returnClient: clientId, year });
    return json({ ok: true, url: data.signedUrl });
  }

  if (action === "deleteReturn") {
    const { data: ret } = await sb.from("tax_returns").select("path").eq("client_id", clientId).eq("tax_year", year).maybeSingle();
    if (!ret) return json({ error: "No copy for that year." }, 404);
    await sb.storage.from(RETURNS_BUCKET).remove([ret.path]);
    await sb.from("tax_returns").delete().eq("client_id", clientId).eq("tax_year", year);
    await audit(viewer.id, null, "returns.delete", { returnClient: clientId, year });
    return json({ ok: true, message: `Deleted the ${year} copy.` });
  }

  return json({ error: "Unknown action" }, 400);
}
