// Reading a client's books (as imported from the Client Books apps) and
// turning them into totals and into plain text for the assistant.

import { splitOf, entityFor, booksFor } from "./entity";
export type Rec = Record<string, unknown> & { id: string };
export type Collection = "entries" | "invoices" | "materials" | "labor" | "subs" | "equity" | "reserve" | "trips" | "fuel" | "places";
export const COLLECTIONS: Collection[] = ["entries", "invoices", "materials", "labor", "subs", "equity", "reserve", "trips", "fuel", "places"];

export type ClientRow = {
  id: string; name: string; entity_type: string | null; settings: Record<string, unknown>;
  is_sample: boolean; synced_at: string | null; locked_through?: string | null;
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
  invoices: [["date", "date"], ["number", "invoice #"], ["billTo", "bill to"], ["job", "job"], ["totalCents", "total"], ["status", "status"], ["dueDate", "due"], ["paidDate", "paid on"], ["notes", "notes"]],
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

// Exact totals worked out here, so the assistant reads sums instead of adding
// long columns itself (models can slip when adding dozens of numbers).
function totalsAsText(book: Book): string[] {
  type Acc = { cents: number; n: number };
  const add = (m: Map<string, Acc>, k: string, cents: number) => {
    const a = m.get(k) ?? { cents: 0, n: 0 }; a.cents += cents; a.n++; m.set(k, a);
  };
  const fmt = (a: Acc) => `${(a.cents / 100).toFixed(2)}\t${a.n}`;
  const byPeriod = new Map<string, Acc>(); // "2026-07|expense|Fuel", "2026-Q3|expense|*", ...
  const missing = new Map<string, Acc>();
  for (const e of book.data.entries) {
    const d = str(e.date); if (d.length < 7) continue;
    const t = e.type === "income" ? "income" : "expense";
    const cat = str(e.category) || "Uncategorized";
    const cents = num(e.amountCents);
    const y = d.slice(0, 4), m = d.slice(0, 7), q = `${y}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
    for (const p of [m, q, y]) { add(byPeriod, `${p}|${t}|${cat}`, cents); add(byPeriod, `${p}|${t}|ALL`, cents); }
    if (t === "expense" && !e.receiptId && !e.imported) for (const p of [m, q, y]) add(missing, p, cents);
  }
  const order = (k: string) => {
    const [p, t, c] = k.split("|");
    const rank = p.length === 4 ? `${p}-Z` : p.includes("Q") ? `${p.slice(0, 4)}-${String((Number(p.slice(6)) * 3)).padStart(2, "0")}Z` : p;
    return `${rank}|${t}|${c === "ALL" ? "~" : c}`;
  };
  const out: string[] = [
    "", "## Totals worked out by the portal (exact)",
    "These are added up from the entries above by the portal itself. Use them for any total by month, quarter or year, by type or category, instead of adding the entries yourself. 'ALL' is the total of every category. Quarters: Q1 = Jan-Mar, Q2 = Apr-Jun, Q3 = Jul-Sep, Q4 = Oct-Dec.",
    "period\ttype\tcategory\ttotal\tentries",
  ];
  for (const k of [...byPeriod.keys()].sort((a, b) => order(a).localeCompare(order(b)))) {
    const [p, t, c] = k.split("|");
    out.push(`${p}\t${t}\t${c}\t${fmt(byPeriod.get(k)!)}`);
  }
  if (missing.size) {
    out.push("", "### Expenses missing receipts, totals", "period\ttotal\tentries");
    for (const k of [...missing.keys()].sort((a, b) => order(`${a}||`).localeCompare(order(`${b}||`)))) out.push(`${k}\t${fmt(missing.get(k)!)}`);
  }
  if (book.data.invoices.length) {
    const inv = new Map<string, Acc>();
    for (const i of book.data.invoices) {
      const y = str(i.date).slice(0, 4); const cents = num(i.totalCents);
      add(inv, `${y}|status|${str(i.status) || "unknown"}`, cents);
      add(inv, `${y}|job|${str(i.job) || "no job listed"}`, cents);
      add(inv, `${y}|ALL|ALL`, cents);
    }
    out.push("", "### Invoice totals by year (by invoice date)", "year\tgrouped by\tname\ttotal\tinvoices");
    for (const k of [...inv.keys()].sort()) { const [y, g, n] = k.split("|"); out.push(`${y}\t${g}\t${n}\t${fmt(inv.get(k)!)}`); }
  }
  return out;
}

export function bookAsText(book: Book): string {
  const c = book.client;
  const s = (c.settings ?? {}) as Record<string, unknown>;
  const lines: string[] = [];
  const byId = new Map(book.data.entries.map((e) => [String(e.id), e]));
  lines.push(`# Books for ${c.name}`);
  const sp = splitOf(c);
  if (sp) lines.push(`Business type: ${ENTITY_LABEL[sp.before] ?? sp.before} until ${sp.date}, then ${ENTITY_LABEL[sp.after] ?? sp.after}. These are two separate sets of books for tax purposes (separate returns). The "books" column says which one each record belongs to. Never mix them unless asked for a combined figure.`);
  else if (c.entity_type) lines.push(`Business type: ${ENTITY_LABEL[c.entity_type] ?? c.entity_type}`);
  if (c.synced_at) lines.push(`Books last updated in the portal: ${c.synced_at.slice(0, 10)}`);
  const cats = s.categories as { income?: string[]; expense?: string[] } | undefined;
  if (cats) lines.push(`Income categories: ${(cats.income ?? []).join(", ")}`, `Expense categories: ${(cats.expense ?? []).join(", ")}`);
  if (Array.isArray(s.trucks) && s.trucks.length) lines.push(`Trucks: ${s.trucks.join(", ")}`);
  lines.push("Amounts are in US dollars. Dates are YYYY-MM-DD.");
  for (const col of COLLECTIONS) {
    const rows = book.data[col];
    if (!rows.length) continue;
    const cols = COLUMNS[col];
    const side = sp && col !== "subs" && col !== "places";
    lines.push("", `## ${TITLES[col]} (${rows.length} rows)`, [...cols.map(([, h]) => h), ...(side ? ["books"] : [])].join("\t"));
    for (const r of rows) lines.push([...cols.map(([k]) => (k === "receiptId" && r.type === "income" ? "" : cell(k, r[k]))),
      ...(side ? [ENTITY_LABEL[entityFor(sp, r, byId)] ?? entityFor(sp, r, byId)] : [])].join("\t"));
  }
  if (!sp) lines.push(...totalsAsText(book));
  else for (const v of [sp.before, sp.after]) {
    const t = totalsAsText(booksFor(book, v));
    t[1] = `${t[1]}: ${ENTITY_LABEL[v] ?? v} books only`;
    lines.push(...t);
  }
  return lines.join("\n");
}
