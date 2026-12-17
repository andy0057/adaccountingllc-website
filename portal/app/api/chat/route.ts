import Anthropic from "@anthropic-ai/sdk";
import { userClient, currentViewer, audit } from "@/lib/supabase/server";
import { loadBook } from "@/lib/load";
import { bookAsText } from "@/lib/books";
import { ASSISTANT_INSTRUCTIONS } from "@/lib/assistant";

export const runtime = "nodejs";
export const maxDuration = 300;

const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

// Dollars per million tokens: [input, cache write (5 min), cache read, output].
const PRICES: Record<string, [number, number, number, number]> = {
  "claude-sonnet-5-5": [2, 2.5, 0.1, 10],
  "claude-opus-5-5": [4, 5, 0.2, 20],
};
const MAX_TURNS = 30;
const MAX_CHARS = 4000;

type Turn = { role: "user" | "assistant"; text: string };

export async function POST(req: Request) {
  const viewer = await currentViewer();
  if (!viewer) return new Response("Please sign in again.", { status: 401 });

  let body: { clientId?: unknown; messages?: unknown };
  try { body = await req.json(); } catch { return new Response("Bad request", { status: 400 }); }
  const clientId = typeof body.clientId === "string" ? body.clientId : "";
  const turns = Array.isArray(body.messages) ? (body.messages as Turn[]) : [];
  const clean = turns.slice(-MAX_TURNS).filter((t) =>
    t && (t.role === "user" || t.role === "assistant") && typeof t.text === "string" && t.text.trim());
  if (!clientId || !clean.length || clean[clean.length - 1].role !== "user")
    return new Response("Bad request", { status: 400 });
  if (clean.some((t) => t.text.length > MAX_CHARS))
    return new Response("That message is too long. Please shorten it.", { status: 400 });

  // Loaded as the signed-in user: row-level security returns nothing for a
  // client they aren't a member of, so the assistant can only see their books.
  const sb = await userClient();
  const book = await loadBook(sb, clientId);
  if (!book) return new Response("Not found", { status: 404 });

  await audit(viewer.id, clientId, "assistant.question", { chars: clean[clean.length - 1].text.length });

  // Server only. Accepts the name as typed in Vercel ("Anthropic_API_Key") or the usual ANTHROPIC_API_KEY.
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || process.env.Anthropic_API_Key });
  const today = new Date().toISOString().slice(0, 10);

  const stream = anthropic.beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium" },
    system: [
      { type: "text", text: ASSISTANT_INSTRUCTIONS },
      // The books are the big, unchanging part: cached so follow-up questions cost less.
      { type: "text", text: bookAsText(book), cache_control: { type: "ephemeral" } },
    ],
    messages: [
      ...clean.map((t) => ({ role: t.role, content: t.text })),
      { role: "system" as const, content: `Today's date is ${today}.` },
    ],
  });

  const encoder = new TextEncoder();
  const out = new ReadableStream({
    async start(controller) {
      try {
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta")
            controller.enqueue(encoder.encode(event.delta.text));
        }
        const final = await stream.finalMessage();
        // Record what each answer used and cost, so it shows on the Admin activity log.
        const u = final.usage;
        const used = final.model || MODEL;
        const p = PRICES[used] ?? PRICES[MODEL];
        const tokens = {
          input: u.input_tokens ?? 0,
          cacheWrite: u.cache_creation_input_tokens ?? 0,
          cacheRead: u.cache_read_input_tokens ?? 0,
          output: u.output_tokens ?? 0,
        };
        const dollars = p ? (tokens.input * p[0] + tokens.cacheWrite * p[1] + tokens.cacheRead * p[2] + tokens.output * p[3]) / 1e6 : null;
        await audit(viewer.id, clientId, "assistant.answer", {
          model: used, ...tokens, cost: dollars === null ? null : Math.round(dollars * 10000) / 10000,
        }).catch(() => {});
        if (final.stop_reason === "refusal")
          controller.enqueue(encoder.encode("\n\nI can't help with that one. Please contact AD Accounting directly."));
        else if (final.stop_reason === "max_tokens")
          controller.enqueue(encoder.encode("\n\n(Answer cut short. Try asking a narrower question.)"));
      } catch (err) {
        console.error("assistant error", err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
        controller.enqueue(encoder.encode("\n\nSorry, the assistant isn't available right now. Please try again in a few minutes."));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(out, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
