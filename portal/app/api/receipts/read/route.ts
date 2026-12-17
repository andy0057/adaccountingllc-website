import Anthropic from "@anthropic-ai/sdk";
import { userClient, currentViewer, audit } from "@/lib/supabase/server";
import { realDataAllowed } from "@/lib/guard";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const json = (body: unknown, status = 200) => Response.json(body, { status });
const TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;

// Reads a receipt photo and suggests the transaction details. Nothing is saved
// here: the client checks the filled-in form and presses Save themselves.
export async function POST(req: Request) {
  const viewer = await currentViewer();
  if (!viewer) return json({ error: "Please sign in again." }, 401);
  const body = await req.json().catch(() => null) as { clientId?: string; type?: string; data?: string } | null;
  const clientId = String(body?.clientId ?? "");
  const type = TYPES.find((t) => t === body?.type);
  const data = typeof body?.data === "string" ? body.data : "";
  if (!clientId || !type || !data || data.length > 4_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data))
    return json({ error: "Please try the photo again. A PDF must be under about 3 MB to be read." }, 400);

  const sb = await userClient(); // row-level security: only their own business
  const { data: client } = await sb.from("clients").select("id,settings,is_sample").eq("id", clientId).maybeSingle();
  if (!client) return json({ error: "Not found" }, 404);
  if (!client.is_sample && !realDataAllowed()) return json({ error: "Real books are switched off until go-live is approved." }, 403);
  const cats = ((client.settings ?? {}) as { categories?: { expense?: string[] } }).categories?.expense ?? [];

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || process.env.Anthropic_API_Key });
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["is_receipt", "date", "total", "vendor", "category", "description", "paid_with"],
    properties: {
      is_receipt: { type: "boolean", description: "False if the photo isn't a receipt or bill, or can't be read." },
      date: { type: "string", description: "Purchase date as YYYY-MM-DD, or empty if not shown." },
      total: { type: "string", description: "Final total paid, digits and decimal point only, like 48.17. Empty if unreadable." },
      vendor: { type: "string", description: "Business name as printed, short." },
      category: { type: "string", description: "The best match from the allowed categories, or empty if none fits." },
      description: { type: "string", description: "A few words on what was bought, like '82.4 gal diesel' or 'brake pads'." },
      paid_with: { type: "string", enum: ["Card", "Cash", "Check", "Bank transfer", "Other", ""] },
    },
  };
  try {
    const msg = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema } },
      messages: [{
        role: "user",
        content: [
          type === "application/pdf"
            ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data } }
            : { type: "image" as const, source: { type: "base64" as const, media_type: type, data } },
          { type: "text", text: `Read this receipt for a small business's books. Allowed expense categories: ${cats.length ? cats.join(", ") : "(none listed)"}. If it's a fuel receipt, put the gallons and state (if shown) in the description. Use the final total after tax and tip. Today's date is ${new Date().toISOString().slice(0, 10)}.` },
        ],
      }],
    });
    if (msg.stop_reason === "refusal") return json({ error: "Couldn't read that photo. Please fill in the details yourself." }, 422);
    const out = msg.content.find((b) => b.type === "text");
    const r = JSON.parse(out && out.type === "text" ? out.text : "{}") as Record<string, unknown>;
    const u = msg.usage;
    const cost = ((u.input_tokens ?? 0) * 2 + (u.output_tokens ?? 0) * 10) / 1e6;
    await audit(viewer.id, clientId, "receipt.read", { model: msg.model, cost: Math.round(cost * 10000) / 10000 });
    if (!r.is_receipt) return json({ error: "That doesn't look like a receipt I can read. Try again with the whole receipt in the photo, or type the details." }, 422);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(r.date)) ? String(r.date) : "";
    const total = /^\d+(\.\d{1,2})?$/.test(String(r.total)) ? String(r.total) : "";
    return json({
      date, amount: total, party: String(r.vendor ?? "").slice(0, 120),
      category: cats.includes(String(r.category)) ? String(r.category) : "",
      description: String(r.description ?? "").slice(0, 300), method: String(r.paid_with ?? ""),
    });
  } catch (err) {
    console.error("receipt read", err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
    return json({ error: "Couldn't read the receipt right now. Please type the details." }, 502);
  }
}
