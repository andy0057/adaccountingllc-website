import "server-only";
import { serviceClient } from "@/lib/supabase/server";
import { realDataAllowed, testEmails } from "@/lib/guard";

// "Request a copy of my tax return": shared rules for the public form and Admin > Returns.

export const RETURNS_BUCKET = "returns";

/** Tax years the public form offers: the last 3 (in 2026 that's 2025, 2024, 2023). */
export function offeredYears(now = new Date()): number[] {
  const y = now.getUTCFullYear();
  return [y - 1, y - 2, y - 3];
}

export const normEmail = (s: unknown) => String(s ?? "").trim().toLowerCase().slice(0, 254);
/** Letters only, lowercase: "O'Neil-Smith" -> "oneilsmith". */
export const normName = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z]/g, "").slice(0, 80);
export const normZip = (s: unknown) => String(s ?? "").replace(/\D/g, "").slice(0, 5);
export const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/** Return copies have their own go-live switch (RETURNS_ALLOW_REAL_DATA=true in Vercel), separate from the
 *  portal's books. Until then, returns only go to your own test addresses (PORTAL_TEST_EMAILS). */
export const returnsLive = () => process.env.RETURNS_ALLOW_REAL_DATA === "true" || realDataAllowed();
export const returnEmailAllowed = (email: string) => returnsLive() || testEmails().includes(normEmail(email));

/** A real PDF that needs a password to open. Drake's locked PDFs carry an /Encrypt entry. */
export function isLockedPdf(bytes: Uint8Array): { ok: boolean; reason?: string } {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  if (!head.includes("%PDF-")) return { ok: false, reason: "That file isn't a PDF." };
  const text = Buffer.from(bytes).toString("latin1");
  if (!text.includes("/Encrypt"))
    return { ok: false, reason: "That PDF isn't password-protected. Save it from Drake with the client password turned on, then upload it again." };
  return { ok: true };
}

export async function isPageEnabled(): Promise<boolean> {
  const { data } = await serviceClient().from("return_settings").select("enabled").eq("id", 1).maybeSingle();
  return !!data?.enabled;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));

/** Emails the locked PDF to the address on file, with how to work out the password. Never the password itself. */
export async function sendReturnEmail(opts: { to: string; firstName: string; year: number; pdf: Uint8Array }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RETURNS_FROM || "AD Accounting LLC <returns@adaccountingllc.com>";
  const replyTo = process.env.RETURNS_REPLY_TO || process.env.ALERT_EMAIL;
  if (!key) return { error: "Email isn't set up (RESEND_API_KEY)." };
  const hi = opts.firstName ? `Hi ${opts.firstName},` : "Hello,";
  const text = `${hi}

You asked for a copy of your ${opts.year} tax return. It's attached as a locked PDF.

To open it, the password is:
  the first 4 letters of your last name, in lowercase,
  followed by the last 5 digits of your Social Security number.
  Example: last name Smith, SSN ending 12345 -> smit12345
  If your last name is shorter than 4 letters, use all of it (Ng -> ng12345).
  For a joint return, use the name and SSN of the person listed first on the return.

If you didn't ask for this, you can ignore this email. Nobody else received it.
Questions? Call us at (606) 303-9091.

AD Accounting LLC
2508 Dry Ridge Rd, Liberty, KY 42539`;
  const html = `<p>${esc(hi)}</p>
<p>You asked for a copy of your <b>${opts.year}</b> tax return. It's attached as a locked PDF.</p>
<p><b>To open it, the password is</b> the first 4 letters of your last name, in lowercase, followed by the last 5 digits of your Social Security number.</p>
<ul>
<li>Example: last name Smith, SSN ending 12345 &rarr; <code>smit12345</code></li>
<li>If your last name is shorter than 4 letters, use all of it (Ng &rarr; <code>ng12345</code>).</li>
<li>For a joint return, use the name and SSN of the person listed first on the return.</li>
</ul>
<p>If you didn't ask for this, you can ignore this email. Nobody else received it.<br>Questions? Call us at (606) 303-9091.</p>
<p>AD Accounting LLC<br>2508 Dry Ridge Rd, Liberty, KY 42539</p>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from, to: [opts.to], ...(replyTo ? { reply_to: replyTo } : {}),
      subject: `Your ${opts.year} tax return copy from AD Accounting LLC`, text, html,
      attachments: [{ filename: `${opts.year}-tax-return-AD-Accounting.pdf`, content: Buffer.from(opts.pdf).toString("base64") }],
    }),
  });
  if (!r.ok) return { error: `Email failed (${r.status}): ${(await r.text()).slice(0, 200)}` };
  return { sent: true };
}

/** A short note to you, e.g. when one internet address keeps guessing. */
export async function alertAndrew(subject: string, body: string) {
  const key = process.env.RESEND_API_KEY, to = process.env.ALERT_EMAIL, from = process.env.ALERT_FROM;
  if (!key || !to || !from) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, text: body }),
  }).catch(() => {});
}
