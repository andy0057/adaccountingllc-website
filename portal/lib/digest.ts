import "server-only";
import { serviceClient } from "@/lib/supabase/server";

// Emails Andrew a short list of which businesses had client changes in the
// last 24 hours. No amounts or details go in the email: he opens the portal.
// test=true sends even when nothing changed, to check email works.
export async function sendDailyDigest(test = false): Promise<Record<string, unknown>> {
  const key = process.env.RESEND_API_KEY, to = process.env.ALERT_EMAIL, from = process.env.ALERT_FROM;
  if (!key || !to || !from) return ({ skipped: "Email isn't set up (RESEND_API_KEY, ALERT_EMAIL, ALERT_FROM)." });

  const sb = serviceClient();
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data: changes, error } = await sb.from("book_changes").select("client_id,action,user_email").gt("at", since);
  if (error) return { error: error.message };
  const { count: unreviewed } = await sb.from("book_changes").select("id", { count: "exact", head: true }).is("reviewed_at", null);
  // Tax return copy requests from the website (table exists once 005_tax_returns.sql has run).
  const { data: reqs } = await sb.from("return_requests").select("result").gt("at", since);
  const reqCount = new Map<string, number>();
  for (const r of reqs ?? []) reqCount.set(r.result, (reqCount.get(r.result) ?? 0) + 1);
  if (!changes?.length && !reqs?.length && !test) return { sent: false, reason: "no changes" };

  const list = changes ?? [];
  const { data: clients } = await sb.from("clients").select("id,name").in("id", [...new Set(list.map((c) => c.client_id))]);
  const nameOf = new Map((clients ?? []).map((c) => [c.id, c.name]));
  const by = new Map<string, { add: number; edit: number; delete: number }>();
  for (const c of list) {
    const r = by.get(c.client_id) ?? { add: 0, edit: 0, delete: 0 };
    r[c.action as "add" | "edit" | "delete"]++; by.set(c.client_id, r);
  }
  const portal = process.env.PORTAL_URL || "https://portal.adaccountingllc.com";
  const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));
  const lines = [...by.entries()].map(([id, r]) => {
    const parts = [r.add && `${r.add} added`, r.edit && `${r.edit} changed`, r.delete && `${r.delete} deleted`].filter(Boolean).join(", ");
    return { text: `${nameOf.get(id) ?? "A business"}: ${parts}`, url: `${portal}/?client=${id}` };
  });
  const reqText = reqs?.length
    ? `Tax return copy requests from the website: ${reqs.length} (${[...reqCount.entries()].map(([k, n]) => `${n} ${k.replace("_", " ")}`).join(", ")}).`
    : "";
  const html = `${test ? "<p><b>This is a test of the portal's daily email.</b></p>" : ""}${lines.length ? `<p>Clients made changes in the portal in the last 24 hours:</p><ul>${lines.map((l) => `<li><a href="${esc(l.url)}">${esc(l.text)}</a></li>`).join("")}</ul>` : "<p>No client changes in the portal in the last 24 hours.</p>"}
    <p>${unreviewed ?? 0} change${unreviewed === 1 ? "" : "s"} waiting for your review in total. <a href="${esc(portal)}/admin">Open the portal</a>.</p>${reqText ? `<p>${esc(reqText)} <a href="${esc(portal)}/admin/returns">See the request log</a>.</p>` : ""}`;
  const text = `${lines.length ? `Clients made changes in the portal in the last 24 hours:\n${lines.map((l) => `- ${l.text}`).join("\n")}` : "No client changes in the portal in the last 24 hours."}\n\n${unreviewed ?? 0} waiting for review. ${portal}/admin${reqText ? `\n\n${reqText} ${portal}/admin/returns` : ""}`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject: (test ? "[Test] " : "") + `Client portal: ${list.length} change${list.length === 1 ? "" : "s"} today` + (reqs?.length ? `, ${reqs.length} return request${reqs.length === 1 ? "" : "s"}` : ""), html, text }),
  });
  if (!r.ok) return { error: `Email failed (${r.status}): ${(await r.text()).slice(0, 200)}` };
  return { sent: true, businesses: lines.length };
}
