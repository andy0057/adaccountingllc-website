import { serviceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Runs once a day (see vercel.json). Emails Andrew a short list of which
// businesses had client changes in the last 24 hours. No amounts or details go
// in the email: he opens the portal to see them.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const key = process.env.RESEND_API_KEY, to = process.env.ALERT_EMAIL, from = process.env.ALERT_FROM;
  if (!key || !to || !from) return Response.json({ skipped: "Email isn't set up (RESEND_API_KEY, ALERT_EMAIL, ALERT_FROM)." });

  const sb = serviceClient();
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data: changes, error } = await sb.from("book_changes").select("client_id,action,user_email").gt("at", since);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const { count: unreviewed } = await sb.from("book_changes").select("id", { count: "exact", head: true }).is("reviewed_at", null);
  if (!changes?.length) return Response.json({ sent: false, reason: "no changes" });

  const { data: clients } = await sb.from("clients").select("id,name").in("id", [...new Set(changes.map((c) => c.client_id))]);
  const nameOf = new Map((clients ?? []).map((c) => [c.id, c.name]));
  const by = new Map<string, { add: number; edit: number; delete: number }>();
  for (const c of changes) {
    const r = by.get(c.client_id) ?? { add: 0, edit: 0, delete: 0 };
    r[c.action as "add" | "edit" | "delete"]++; by.set(c.client_id, r);
  }
  const portal = process.env.PORTAL_URL || "https://portal.adaccountingllc.com";
  const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));
  const lines = [...by.entries()].map(([id, r]) => {
    const parts = [r.add && `${r.add} added`, r.edit && `${r.edit} changed`, r.delete && `${r.delete} deleted`].filter(Boolean).join(", ");
    return { text: `${nameOf.get(id) ?? "A business"}: ${parts}`, url: `${portal}/?client=${id}` };
  });
  const html = `<p>Clients made changes in the portal in the last 24 hours:</p><ul>${lines.map((l) => `<li><a href="${esc(l.url)}">${esc(l.text)}</a></li>`).join("")}</ul>
    <p>${unreviewed ?? 0} change${unreviewed === 1 ? "" : "s"} waiting for your review in total. <a href="${esc(portal)}/admin">Open the portal</a>.</p>`;
  const text = `Clients made changes in the portal in the last 24 hours:\n${lines.map((l) => `- ${l.text}`).join("\n")}\n\n${unreviewed ?? 0} waiting for review. ${portal}/admin`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject: `Client portal: ${changes.length} change${changes.length === 1 ? "" : "s"} today`, html, text }),
  });
  if (!r.ok) return Response.json({ error: `Email failed: ${r.status}` }, { status: 502 });
  return Response.json({ sent: true, businesses: lines.length });
}
