// Reading a client's books (as imported from the Client Books apps) and
// turning them into totals and into plain text for the assistant.

export type Rec = Record<string, unknown> & { id: string };
export type Collection = "entries" | "invoices" | "materials" | "labor" | "subs" | "equity" | "reserve" | "trips" | "fuel" | "places";
export const COLLECTIONS: Collection[] = ["entries", "invoices", "materials", "labor", "subs", "equity", "reserve", "trips", "fuel", "places"];

export type ClientRow = {
  id: string; name: string; entity_type: string | null; settings: Record<string, unknown>;
  is_sample: boolean; synced_at: string | null;
};
export type Book = { client: ClientRow; data: Record<Collection, Rec[]> };

export const ENTITY_LABEL: Record<string, string> = {
  sole: "Sole proprietor", smllc: "Single-member LLC", partnership: "Partnership / multi-member LLC", scorp: "S corporation",
};

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
export const dollars = (cents: number) =>
  (cents < 0 ? "-$" : "$") + (Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function groupRecords(rows: { collection: string; id: string; record: Record<string, unknown> }[]) {
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, [] as Rec[]])) as Record<Collection, Rec[]>;
  for (const r of rows) {
    if (!(COLLECTIONS as string[]).includes(r.collection)) continue;
    if (r.record?.deleted) continue;
    data[r.collection as Collection].push({ ...r.record, id: r.id });
  }
  for (const c of COLLECTIONS) data[c].sort((a, b) => str(b.date).localeCompare(str(a.date)));
  return data;
}

export function yearsIn(book: Book): number[] {
  const ys = new Set<number>();
  for (const c of COLLECTIONS) for (const r of book.data[c]) { const y = Number(str(r.date).slice(0, 4)); if (y > 1990) ys.add(y); }
  if (!ys.size) ys.add(new Date().getFullYear());
  return [...ys].sort((a, b) => b - a);
}

export type YearSummary = {
  year: number; income: number[]; expense: number[]; // Q1..Q4, year
  byCategory: { type: "income" | "expense"; category: string; q: number[] }[];
  months: { income: number; expense: number }[]; missingReceipts: number; entryCount: number;
};

export function summarize(book: Book, year: number): YearSummary {
  const y = String(year);
  const entries = book.data.entries.filter((e) => str(e.date).startsWith(y));
  const income = [0, 0, 0, 0, 0], expense = [0, 0, 0, 0, 0];
  const months = Array.from({ length: 12 }, () => ({ income: 0, expense: 0 }));
  const cats = new Map<string, { type: "income" | "expense"; category: string; q: number[] }>();
  let missing = 0;
  for (const e of entries) {
    const t = e.type === "income" ? "income" : "expense";
    const m = Number(str(e.date).slice(5, 7)) - 1;
    const q = Math.floor(m / 3);
    const amt = num(e.amountCents);
    const tot = t === "income" ? income : expense;
    tot[q] += amt; tot[4] += amt;
    if (m >= 0 && m < 12) months[m][t] += amt;
    const key = t + "|" + (str(e.category) || "Uncategorized");
    const row = cats.get(key) ?? { type: t, category: str(e.category) || "Uncategorized", q: [0, 0, 0, 0, 0] };
    row.q[q] += amt; row.q[4] += amt; cats.set(key, row);
    if (t === "expense" && !e.receiptId && !e.imported) missing++;
  }
  const order = (book.client.settings?.categories ?? {}) as { income?: string[]; expense?: string[] };
  const rank = (r: { type: "income" | "expense"; category: string }) => {
    const i = (order[r.type] ?? []).indexOf(r.category);
    return i < 0 ? 999 : i;
  };
  const byCategory = [...cats.values()].sort((a, b) => (a.type === b.type ? rank(a) - rank(b) || a.category.localeCompare(b.category) : a.type === "income" ? -1 : 1));
  return { year, income, expense, byCategory, months, missingReceipts: missing, entryCount: entries.length };
}

// ---- Text for the assistant ------------------------------------------------
// Compact, tab-separated tables so the assistant can add things up exactly.

const COLUMNS: Record<Collection, [string, string][]> = {
  entries: [["date", "date"], ["type", "type"], ["amountCents", "amount"], ["category", "category"], ["party", "vendor/customer"], ["description", "description"], ["method", "paid with"], ["receiptId", "receipt"], ["notes", "notes"]],
  invoices: [["date", "date"], ["number", "invoice #"], ["billTo", "bill to"], ["totalCents", "total"], ["status", "status"], ["dueDate", "due"], ["paidDate", "paid on"]],
  materials: [["date", "date"], ["job", "job"], ["item", "item"], ["vendor", "vendor"], ["amountCents", "amount"]],
  labor: [["date", "date"], ["subName", "subcontractor"], ["job", "job"], ["amountCents", "amount"], ["method", "paid with"]],
  subs: [["name", "name"], ["w9", "W-9 on file"], ["tin", "has TIN"], ["address", "address"]],
  equity: [["date", "date"], ["owner", "owner"], ["type", "type"], ["amountCents", "amount"], ["description", "description"]],
  reserve: [["date", "date"], ["type", "type"], ["amountCents", "amount"], ["description", "description"]],
  trips: [["date", "date"], ["state", "state"], ["truck", "truck"], ["miles", "miles"], ["startOdo", "start odometer"], ["endOdo", "end odometer"]],
  fuel: [["date", "date"], ["state", "state"], ["truck", "truck"], ["gallons", "gallons"], ["amountCents", "amount"], ["vendor", "vendor"]],
  places: [["code", "code"]],
};
const TITLES: Record<Collection, string> = {
  entries: "Income and expense entries", invoices: "Invoices", materials: "Materials by job", labor: "Contract labor payments",
  subs: "Subcontractors", equity: "Owner contributions and draws", reserve: "Reserve account", trips: "Miles by state (IFTA)",
  fuel: "Fuel purchases by state (IFTA)", places: "Extra states/regions",
};

function cell(key: string, v: unknown): string {
  if (key === "receiptId") return v ? "yes" : "no";
  if (key.endsWith("Cents")) return v == null ? "" : (num(v) / 100).toFixed(2);
  if (typeof v === "boolean") return v ? "yes" : "no";
  return str(v).replace(/[\t\n\r]+/g, " ").slice(0, 200);
}

export function bookAsText(book: Book): string {
  const c = book.client;
  const s = (c.settings ?? {}) as Record<string, unknown>;
  const lines: string[] = [];
  lines.push(`# Books for ${c.name}`);
  if (c.entity_type) lines.push(`Business type: ${ENTITY_LABEL[c.entity_type] ?? c.entity_type}`);
  if (c.synced_at) lines.push(`Books last updated in the portal: ${c.synced_at.slice(0, 10)}`);
  const cats = s.categories as { income?: string[]; expense?: string[] } | undefined;
  if (cats) lines.push(`Income categories: ${(cats.income ?? []).join(", ")}`, `Expense categories: ${(cats.expense ?? []).join(", ")}`);
  if (Array.isArray(s.trucks) && s.trucks.length) lines.push(`Trucks: ${s.trucks.join(", ")}`);
  lines.push("Amounts are in US dollars. Dates are YYYY-MM-DD.");
  for (const col of COLLECTIONS) {
    const rows = book.data[col];
    if (!rows.length) continue;
    const cols = COLUMNS[col];
    lines.push("", `## ${TITLES[col]} (${rows.length} rows)`, cols.map(([, h]) => h).join("\t"));
    for (const r of rows) lines.push(cols.map(([k]) => (k === "receiptId" && r.type === "income" ? "" : cell(k, r[k]))).join("\t"));
  }
  return lines.join("\n");
}
