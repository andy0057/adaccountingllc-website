// Checking mileage, fuel and invoice records typed into the portal.
import type { Rec } from "./books";

type Out = { ok: true; fields: Record<string, unknown> } | { ok: false; error: string };
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, max) : "");

export function checkDate(v: unknown, label = "date"): string | null {
  const d = text(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const t = new Date(d + "T00:00:00Z");
  if (isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) return null; // rejects Feb 30 etc.
  const y = Number(d.slice(0, 4));
  return y >= 2000 && y <= new Date().getFullYear() + 1 ? d : (void label, null);
}
export function dollarsToCents(v: unknown): number | null {
  const a = text(String(v ?? ""), 20).replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(a)) return null;
  const c = Math.round(Number(a) * 100);
  return c > 0 && c <= 1_000_000_000 ? c : null;
}
const number = (v: unknown, max: number, places = 0): number | null => {
  const a = text(String(v ?? ""), 20).replace(/[,\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(a)) return null;
  const n = Number(Number(a).toFixed(places));
  return n >= 0 && n <= max ? n : null;
};
const state = (v: unknown) => text(v, 6).toUpperCase();

export function cleanTrip(i: Record<string, unknown>): Out {
  const date = checkDate(i.date); if (!date) return { ok: false, error: "Enter a real date." };
  const st = state(i.state); if (!/^[A-Z]{2,4}$/.test(st)) return { ok: false, error: "Enter the state, like KY." };
  const startOdo = text(String(i.startOdo ?? ""), 12) ? number(i.startOdo, 10_000_000) : null;
  const endOdo = text(String(i.endOdo ?? ""), 12) ? number(i.endOdo, 10_000_000) : null;
  let miles = number(i.miles, 100_000, 1);
  if (startOdo != null && endOdo != null) {
    if (endOdo < startOdo) return { ok: false, error: "The ending odometer is lower than the starting one." };
    miles = endOdo - startOdo;
  }
  if (miles == null || miles <= 0) return { ok: false, error: "Enter the miles, or both odometer readings." };
  return { ok: true, fields: { date, state: st, truck: text(i.truck, 60), startOdo, endOdo, miles } };
}

export function cleanFuel(i: Record<string, unknown>): Out {
  const date = checkDate(i.date); if (!date) return { ok: false, error: "Enter a real date." };
  const st = state(i.state); if (!/^[A-Z]{2,4}$/.test(st)) return { ok: false, error: "Enter the state, like KY." };
  const gallons = number(i.gallons, 10_000, 3); if (!gallons) return { ok: false, error: "Enter the gallons." };
  const amountCents = dollarsToCents(i.amount); if (!amountCents) return { ok: false, error: "Enter the cost in dollars, like 425.10." };
  return { ok: true, fields: { date, state: st, gallons, amountCents, vendor: text(i.vendor, 80), truck: text(i.truck, 60) } };
}

export const INVOICE_STATUSES = ["open", "paid", "void"];
export function cleanInvoice(i: Record<string, unknown>, existing?: Rec): Out {
  const date = checkDate(i.date); if (!date) return { ok: false, error: "Enter the invoice date." };
  const status = INVOICE_STATUSES.includes(String(i.status)) ? String(i.status) : "";
  if (!status) return { ok: false, error: "Choose a status." };
  // An invoice with line items keeps its total from those items (changed by AD Accounting).
  const locked = Array.isArray(existing?.items) && (existing!.items as unknown[]).length > 0;
  const totalCents = locked ? existing!.totalCents : dollarsToCents(i.total);
  if (!totalCents) return { ok: false, error: "Enter the invoice total in dollars." };
  const dueDate = text(i.dueDate, 10) ? checkDate(i.dueDate) : null;
  const paidDate = status === "paid" && text(i.paidDate, 10) ? checkDate(i.paidDate) : null;
  if (text(i.dueDate, 10) && !dueDate) return { ok: false, error: "The due date isn't a real date." };
  return {
    ok: true,
    fields: {
      date, number: text(i.number, 30), billTo: text(i.billTo, 120), job: text(i.job, 120),
      totalCents, status, dueDate, paidDate, notes: text(i.notes, 500),
    },
  };
}
