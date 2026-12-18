import { serviceClient } from "@/lib/supabase/server";
import {
  RETURNS_BUCKET, offeredYears, normEmail, normName, normZip, validEmail,
  returnEmailAllowed, isPageEnabled, sendReturnEmail, alertAndrew,
} from "@/lib/returns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Public: the "Request a copy of my tax return" form on adaccountingllc.com posts here.
// Whatever happens, a real request gets the same answer after the same wait,
// so the form can't be used to find out who is a client.

const ORIGINS = [
  "https://adaccountingllc.com", "https://www.adaccountingllc.com", "https://adaccountingllc-website.vercel.app",
  ...(process.env.RETURNS_EXTRA_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
];
// Website preview deployments on Vercel (team adac3), for testing before a change goes live.
const PREVIEW = /^https:\/\/adaccountingllc-website-[a-z0-9-]+-adac3\.vercel\.app$/;
const SAME_ANSWER = "Thanks. If we have a return on file that matches what you entered, it's on its way to the email address we have on record for you. It can take a few minutes; check your spam folder too. If nothing arrives, call us at (606) 303-9091.";
const MIN_WAIT_MS = 2500;
const IP_PER_HOUR = 5;
const CLIENT_PER_WEEK = 3;

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  return ORIGINS.includes(origin) || PREVIEW.test(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" }
    : { Vary: "Origin" };
}

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

export async function POST(req: Request) {
  const started = Date.now();
  const headers = cors(req);
  const reply = async (body: Record<string, unknown>, status = 200, wait = true) => {
    if (wait) { const left = MIN_WAIT_MS - (Date.now() - started); if (left > 0) await new Promise((r) => setTimeout(r, left)); }
    return Response.json(body, { status, headers });
  };

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const email = normEmail(body?.email), last = normName(body?.lastName), zip = normZip(body?.zip);
  const year = Number(body?.year), token = String(body?.token ?? "");
  if (!validEmail(email) || !last || zip.length !== 5 || !offeredYears().includes(year))
    return reply({ error: "Please fill in your email, last name, 5-digit ZIP code and the tax year." }, 400, false);

  const sb = serviceClient();
  const ip = (req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown").trim().slice(0, 64);
  const log = (result: string, extra: Record<string, unknown> = {}) => sb.from("return_requests").insert({
    ip, email_typed: email, last_name_typed: String(body?.lastName ?? "").slice(0, 80), zip_typed: zip, tax_year: year, result, ...extra,
  });

  try {
    // Too many tries from one internet address in the last hour.
    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const { count: ipCount } = await sb.from("return_requests").select("id", { count: "exact", head: true }).eq("ip", ip).gt("at", hourAgo);
    if ((ipCount ?? 0) >= IP_PER_HOUR) {
      await log("limited_ip");
      if (ipCount === IP_PER_HOUR)
        await alertAndrew("Tax return request page: too many tries", `One internet address (${ip}) has made ${IP_PER_HOUR + 1} requests in the last hour on the "Request a copy of my tax return" page. Further tries from it are being ignored for now. If this keeps happening you can switch the page off in Admin > Returns.`);
      return reply({ ok: true, message: SAME_ANSWER });
    }

    if (!(await isPageEnabled())) {
      await log("paused");
      return reply({ error: "Online return requests are paused right now. Please call us at (606) 303-9091." }, 503);
    }

    // Robot check (Cloudflare Turnstile). Required once its secret key is set in Vercel.
    const secret = process.env.TURNSTILE_SECRET_KEY;
    if (secret) {
      const form = new URLSearchParams({ secret, response: token, remoteip: ip });
      const v = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form })
        .then((r) => r.json()).catch(() => ({ success: false })) as { success?: boolean };
      if (!v.success) {
        await log("robot_check");
        return reply({ error: "The \"I'm not a robot\" check didn't go through. Please tick it and try again." }, 400);
      }
    }

    // Email, last name and ZIP must all match one client.
    const { data: candidates } = await sb.from("return_clients").select("id,first_name,last_name,spouse_last_name,zip,email").eq("email", email);
    const client = (candidates ?? []).find((c) => normEmail(c.email) === email && normZip(c.zip) === zip
      && (normName(c.last_name) === last || (c.spouse_last_name && normName(c.spouse_last_name) === last)));
    if (!client) { await log("no_match"); return reply({ ok: true, message: SAME_ANSWER }); }

    const { data: ret } = await sb.from("tax_returns").select("path").eq("client_id", client.id).eq("tax_year", year).maybeSingle();
    if (!ret) { await log("no_return", { client_id: client.id }); return reply({ ok: true, message: SAME_ANSWER }); }

    // At most 1 email per client per year per day, and 3 per client per week.
    const dayAgo = new Date(Date.now() - 86400_000).toISOString(), weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
    const [{ count: sameDay }, { count: week }] = await Promise.all([
      sb.from("return_requests").select("id", { count: "exact", head: true }).eq("client_id", client.id).eq("tax_year", year).eq("result", "sent").gt("at", dayAgo),
      sb.from("return_requests").select("id", { count: "exact", head: true }).eq("client_id", client.id).eq("result", "sent").gt("at", weekAgo),
    ]);
    if ((sameDay ?? 0) >= 1 || (week ?? 0) >= CLIENT_PER_WEEK) { await log("limited_client", { client_id: client.id }); return reply({ ok: true, message: SAME_ANSWER }); }

    if (!returnEmailAllowed(client.email)) { await log("test_mode", { client_id: client.id }); return reply({ ok: true, message: SAME_ANSWER }); }

    const { data: file, error: dlErr } = await sb.storage.from(RETURNS_BUCKET).download(ret.path);
    if (dlErr || !file) throw new Error(`download: ${dlErr?.message}`);
    const out = await sendReturnEmail({ to: client.email, firstName: client.first_name, year, pdf: new Uint8Array(await file.arrayBuffer()) });
    if ("error" in out) throw new Error(String(out.error));
    await log("sent", { client_id: client.id, sent_to: client.email });
    return reply({ ok: true, message: SAME_ANSWER });
  } catch (e) {
    console.error("return-request", e instanceof Error ? e.message : e);
    await log("error").then(() => {}, () => {});
    return reply({ ok: true, message: SAME_ANSWER });
  }
}
