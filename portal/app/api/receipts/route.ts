import { randomBytes } from "crypto";
import { userClient, serviceClient, currentViewer, audit } from "@/lib/supabase/server";
import { realDataAllowed } from "@/lib/guard";
import type { Rec } from "@/lib/books";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) => Response.json(body, { status });
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf",
};
const BUCKET = "receipts";

// Checks the person belongs to the business and the entry is theirs.
async function access(clientId: string, entryId: string) {
  const viewer = await currentViewer();
  if (!viewer) return { error: json({ error: "Please sign in again." }, 401) };
  const sb = await userClient(); // row-level security
  const { data: client } = await sb.from("clients").select("id,is_sample").eq("id", clientId).maybeSingle();
  if (!client) return { error: json({ error: "Not found" }, 404) };
  const svc = serviceClient();
  const { data: row } = await svc.from("book_records").select("record").eq("client_id", clientId)
    .eq("collection", "entries").eq("id", entryId).maybeSingle();
  const entry = row?.record as Rec | undefined;
  if (!entry || entry.deleted) return { error: json({ error: "That transaction no longer exists." }, 404) };
  return { viewer, client, svc, entry: { ...entry, id: entryId } as Rec };
}

// Open a receipt: a link that works for 5 minutes.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const a = await access(u.searchParams.get("client") ?? "", u.searchParams.get("entry") ?? "");
  if ("error" in a) return a.error;
  const path = typeof a.entry.receiptFile === "string" ? a.entry.receiptFile : "";
  if (!path.startsWith(`${a.client.id}/`)) return json({ error: "No receipt file for this transaction." }, 404);
  const { data, error } = await a.svc.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data) return json({ error: "Couldn't open the receipt." }, 500);
  await audit(a.viewer.id, a.client.id, "receipt.view", { entry: a.entry.id });
  return Response.redirect(data.signedUrl, 302);
}

// step "start": get a one-time upload link. step "done": attach the uploaded file to the transaction.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { step?: string; clientId?: string; entryId?: string; type?: string; size?: number; path?: string } | null;
  const a = await access(String(body?.clientId ?? ""), String(body?.entryId ?? ""));
  if ("error" in a) return a.error;
  if (!a.client.is_sample && !realDataAllowed()) return json({ error: "Real books are switched off until go-live is approved." }, 403);
  if (a.entry.type === "income") return json({ error: "Receipts go on expenses." }, 400);

  if (body?.step === "start") {
    const ext = TYPES[String(body.type)];
    if (!ext) return json({ error: "Use a photo (JPG, PNG, HEIC) or a PDF." }, 400);
    if (!(Number(body.size) > 0 && Number(body.size) <= 10 * 1024 * 1024)) return json({ error: "That file is over 10 MB." }, 400);
    const path = `${a.client.id}/${a.entry.id}/${randomBytes(8).toString("hex")}.${ext}`;
    const { data, error } = await a.svc.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) {
      console.error("receipt upload url", error?.message);
      return json({ error: "Receipt uploads aren't switched on yet." }, 500);
    }
    return json({ path, token: data.token });
  }

  if (body?.step === "done") {
    const path = String(body.path ?? "");
    if (!path.startsWith(`${a.client.id}/${a.entry.id}/`) || path.includes("..")) return json({ error: "Bad request" }, 400);
    const folder = path.slice(0, path.lastIndexOf("/"));
    const { data: files } = await a.svc.storage.from(BUCKET).list(folder);
    if (!files?.some((f) => `${folder}/${f.name}` === path)) return json({ error: "The upload didn't finish. Please try again." }, 400);
    const now = new Date().toISOString();
    const record = { ...a.entry, receiptId: "portal:" + path, receiptFile: path, updatedBy: a.viewer.email, updatedAt: now };
    const { error } = await a.svc.rpc("apply_book_change", {
      p_client: a.client.id, p_user: a.viewer.id, p_email: a.viewer.email, p_collection: "entries",
      p_id: a.entry.id, p_action: "edit", p_record: record,
    });
    if (error) return json({ error: "Couldn't save that. Please try again." }, 500);
    return json({ ok: true });
  }
  return json({ error: "Bad request" }, 400);
}
