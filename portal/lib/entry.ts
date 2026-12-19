// Checking a transaction typed into the portal before it's saved.
import type { Rec } from "./books";
import { checkDate } from "./records";
import { entityByDate, type Split } from "./entity";

export type EntryInput = {
  date?: unknown; type?: unknown; amount?: unknown; category?: unknown; party?: unknown;
  description?: unknown; method?: unknown; hasReceipt?: unknown; notes?: unknown; entity?: unknown;
};

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, max) : "");

/** Fields a person can change; everything else on the record is kept as it was. */
export const EDITABLE = ["date", "type", "amountCents", "category", "party", "description", "method", "receiptId", "notes"] as const;

export function cleanEntry(input: EntryInput, categories: { income?: string[]; expense?: string[] } | undefined, existing?: Rec, split?: Split | null):
  { ok: true; fields: Record<string, unknown> } | { ok: false; error: string } {
  const date = checkDate(input.date);
  if (!date) return { ok: false, error: "Enter a real date." };
  const type = input.type === "income" ? "income" : input.type === "expense" ? "expense" : "";
  if (!type) return { ok: false, error: "Choose income or expense." };
  const amt = text(String(input.amount ?? ""), 20).replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(amt)) return { ok: false, error: "Enter the amount in dollars, like 125.50." };
  const amountCents = Math.round(Number(amt) * 100);
  if (amountCents <= 0 || amountCents > 1_000_000_000) return { ok: false, error: "That amount looks off." };
  const category = text(input.category, 80);
  const allowed = categories?.[type] ?? [];
  if (!category) return { ok: false, error: "Choose a category." };
  if (allowed.length && !allowed.includes(category) && category !== "Uncategorized" && category !== existing?.category)
    return { ok: false, error: "Choose one of the listed categories." };
  const hasReceipt = input.hasReceipt === true;
  const receiptId = type === "income" ? null : hasReceipt ? (existing?.receiptId || "client-says-yes") : null;
  // Business changed type mid-year: keep a by-hand choice only when it differs from the date's.
  let entity: string | null = null;
  if (split && typeof input.entity === "string" && input.entity) {
    if (input.entity !== split.before && input.entity !== split.after) return { ok: false, error: "Choose which books this belongs to." };
    entity = input.entity === entityByDate(split, date) ? null : input.entity;
  }
  return {
    ok: true,
    fields: {
      ...(split ? { entity } : {}),
      date, type, amountCents, category,
      party: text(input.party, 120), description: text(input.description, 300),
      method: text(input.method, 40), notes: text(input.notes, 500), receiptId,
    },
  };
}
