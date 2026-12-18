// The same reports as the Client Books app (Reports tab), built from a book.
import { ENTITY_LABEL, type Book, type Rec } from "./books";

export type Section = { heading: string; head: string[]; body: string[][]; foot?: string[]; strong?: boolean };
export type Report = { title: string; summary?: [string, string][]; sections: Section[]; notes: string[] };
export type ReportKind = "pl" | "ifta" | "detail" | "reserve" | "materials" | "equity" | "t1099" | "labor";
export type Period = "all" | 1 | 2 | 3 | 4;

export const REPORTS: Record<ReportKind, { label: string; needs?: "ifta" | "reserve" | "materials" | "equity" | "labor" }> = {
  pl: { label: "Profit & loss" },
  ifta: { label: "Mileage & gallons by state", needs: "ifta" },
  detail: { label: "Expense detail" },
  reserve: { label: "Reserve statement", needs: "reserve" },
  materials: { label: "Materials by job", needs: "materials" },
  equity: { label: "Owner contributions & draws", needs: "equity" },
  t1099: { label: "1099-NEC summary", needs: "labor" },
  labor: { label: "Contract labor detail", needs: "labor" },
};

const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : 0);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const money = (c: number) => { const x = (c || 0) / 100; return (x < 0 ? "−$" : "$") + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const m$ = (c: number) => (c || 0) < 0 ? `(${money(-c)})` : money(c);
export const fmtDate = (d: unknown) => { const t = s(d); if (t.length < 10) return t; return `${MONTHS[Number(t.slice(5, 7)) - 1]} ${Number(t.slice(8, 10))}, ${t.slice(0, 4)}`; };
const fmtNum = (x: number, d = 0) => (x || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const quarterOf = (d: string) => Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1;
export const periodName = (year: number, q: Period) => q === "all" ? `Year ${year}` : `Q${q} ${year}`;

type Settings = {
  trackIfta?: boolean; trackReserve?: boolean; trackMaterials?: boolean; trackLabor?: boolean; trackEquity?: boolean;
  categories?: { income?: string[]; expense?: string[] }; owners?: (string | { name: string; pct?: number | null })[];
};
export const settingsOf = (book: Book) => (book.client.settings ?? {}) as Settings;

export function availableReports(book: Book): ReportKind[] {
  const st = settingsOf(book);
  const on = { ifta: !!st.trackIfta || book.data.trips.length > 0, reserve: !!st.trackReserve || book.data.reserve.length > 0,
    materials: !!st.trackMaterials || book.data.materials.length > 0, equity: !!st.trackEquity || book.data.equity.length > 0,
    labor: !!st.trackLabor || book.data.labor.length > 0 };
  return (Object.keys(REPORTS) as ReportKind[]).filter((k) => { const need = REPORTS[k].needs; return !need || on[need]; });
}

export function plTotals(book: Book, year: number) {
  const st = settingsOf(book);
  const ye = book.data.entries.filter((e) => s(e.date).startsWith(String(year)));
  const byCat: Record<"income" | "expense", Record<string, number[]>> = { income: {}, expense: {} };
  for (const e of ye) {
    const t = e.type === "income" ? "income" : "expense";
    const q = quarterOf(s(e.date));
    const row = (byCat[t][s(e.category) || "Uncategorized"] ||= [0, 0, 0, 0, 0]);
    row[q - 1] += n(e.amountCents); row[4] += n(e.amountCents);
  }
  const order = (t: "income" | "expense") => { const listed = st.categories?.[t] ?? []; return [...listed, ...Object.keys(byCat[t]).filter((k) => !listed.includes(k))]; };
  const sum = (t: "income" | "expense") => [0, 1, 2, 3, 4].map((i) => Object.values(byCat[t]).reduce((a, r) => a + r[i], 0));
  return { byCat, order, inc: sum("income"), exp: sum("expense"), ye };
}

const inYear = (list: Rec[], year: number) => list.filter((r) => s(r.date).startsWith(String(year)));
const inPeriod = (list: Rec[], year: number, q: Period) => inYear(list, year).filter((r) => q === "all" || quarterOf(s(r.date)) === q);

export function stateTotals(book: Book, year: number, q: Period) {
  const trips = inPeriod(book.data.trips, year, q), fuel = inPeriod(book.data.fuel, year, q);
  const trucks = [...new Set(trips.map((t) => s(t.truck)).filter(Boolean))].sort();
  const by: Record<string, { state: string; miles: number; byTruck: Record<string, number>; gallons: number; cents: number; taxable: number; net: number }> = {};
  const row = (st: string) => (by[st] ||= { state: st, miles: 0, byTruck: {}, gallons: 0, cents: 0, taxable: 0, net: 0 });
  for (const t of trips) { const r = row(s(t.state)); r.miles += n(t.miles); if (t.truck) r.byTruck[s(t.truck)] = (r.byTruck[s(t.truck)] || 0) + n(t.miles); }
  for (const f of fuel) { const r = row(s(f.state)); r.gallons += n(f.gallons); r.cents += n(f.amountCents); }
  const list = Object.values(by).sort((a, b) => (a.state || "~").localeCompare(b.state || "~"));
  const miles = list.reduce((a, r) => a + r.miles, 0), gallons = list.reduce((a, r) => a + r.gallons, 0), cents = list.reduce((a, r) => a + r.cents, 0);
  const mpg = gallons > 0 && miles > 0 ? miles / gallons : 0;
  for (const r of list) { r.taxable = mpg ? r.miles / mpg : 0; r.net = r.taxable - r.gallons; }
  return { list, trucks, miles, gallons, cents, mpg };
}

// 1099-NEC threshold: $600 for payments before 2026, $2,000 from 2026.
export const nec1099Threshold = (year: number) => (year >= 2026 ? 2000 : 600);
// Card and payment-app payments go on the card company's 1099-K instead.
const countsFor1099 = (l: Rec) => !/card|paypal|venmo|zelle|cash ?app|square|stripe|payment app/i.test(s(l.method));
export function laborYearTotals(book: Book, year: number) {
  const subs = book.data.subs;
  const by: Record<string, { name: string; cents: number; cents1099: number; sub?: Rec }> = {};
  for (const l of inYear(book.data.labor, year)) {
    const sub = subs.find((x) => x.id === l.subId) ?? subs.find((x) => s(x.name) === s(l.subName));
    const name = s(sub?.name ?? l.subName) || "Unknown";
    const r = (by[name] ||= { name, cents: 0, cents1099: 0, sub });
    r.cents += n(l.amountCents); if (countsFor1099(l)) r.cents1099 += n(l.amountCents);
  }
  const th = nec1099Threshold(year) * 100;
  return Object.values(by).sort((a, b) => b.cents - a.cents).map((t) => ({ ...t, needs: !t.sub?.corp && t.cents1099 >= th }));
}

const resSigned = (r: Rec) => (r.type === "withdrawal" ? -1 : 1) * n(r.amountCents);

export function buildReport(book: Book, kind: ReportKind, year: number, q: Period): Report {
  const R: Report = { title: REPORTS[kind].label, sections: [], notes: [] };
  const st = settingsOf(book);
  if (kind === "pl") {
    const T = plTotals(book, year);
    const cols = q === "all" ? [0, 1, 2, 3, 4] : [q - 1];
    const head = ["", ...cols.map((i) => (i === 4 ? "Year" : "Q" + (i + 1)))];
    const rowsFor = (t: "income" | "expense") => T.order(t).map((k) => [k, T.byCat[t][k] ?? [0, 0, 0, 0, 0]] as const)
      .filter(([, r]) => cols.some((i) => r[i])).map(([k, r]) => [k, ...cols.map((i) => (r[i] ? m$(r[i]) : "—"))]);
    R.sections.push({ heading: "Income", head, body: rowsFor("income"), foot: ["Total income", ...cols.map((i) => m$(T.inc[i]))] });
    R.sections.push({ heading: "Expenses", head, body: rowsFor("expense"), foot: ["Total expenses", ...cols.map((i) => m$(T.exp[i]))] });
    R.sections.push({ heading: "", head, body: [], foot: ["Net income (loss)", ...cols.map((i) => m$(T.inc[i] - T.exp[i]))], strong: true });
  }
  if (kind === "ifta") {
    const S = stateTotals(book, year, q);
    const head = ["State", "Miles", ...S.trucks.map((t) => t + " mi"), "Gallons", "Fuel cost", "Taxable gal", "Net taxable gal"];
    R.sections.push({ heading: "By state", head,
      body: S.list.map((r) => [r.state || "(no state)", fmtNum(r.miles), ...S.trucks.map((t) => (r.byTruck[t] ? fmtNum(r.byTruck[t]) : "—")), r.gallons ? fmtNum(r.gallons, 3) : "—", r.cents ? m$(r.cents) : "—", S.mpg ? fmtNum(r.taxable, 3) : "—", S.mpg ? fmtNum(r.net, 3) : "—"]),
      foot: ["Total", fmtNum(S.miles), ...S.trucks.map((t) => fmtNum(S.list.reduce((a, r) => a + (r.byTruck[t] || 0), 0))), fmtNum(S.gallons, 3), m$(S.cents), S.mpg ? fmtNum(S.miles / S.mpg, 3) : "—", ""] });
    R.summary = [["Total miles", fmtNum(S.miles)], ["Gallons bought", fmtNum(S.gallons, 3)], ["Fleet MPG", S.mpg ? S.mpg.toFixed(2) : "—"], ["Fuel cost", m$(S.cents)]];
    R.notes.push("Taxable gallons = state miles ÷ fleet MPG. Net taxable gallons = taxable gallons − gallons bought in that state; positive usually means tax owed, negative a credit. Apply each state's IFTA rate for the quarter.");
    if (S.list.some((r) => !r.state)) R.notes.push("Some miles have no state assigned. Fix them on the Mileage tab before filing.");
  }
  if (kind === "detail") {
    const ex = inPeriod(book.data.entries, year, q).filter((e) => e.type !== "income")
      .sort((a, b) => s(a.category).localeCompare(s(b.category)) || s(a.date).localeCompare(s(b.date)));
    const groups: Record<string, Rec[]> = {}; ex.forEach((e) => (groups[s(e.category) || "Uncategorized"] ||= []).push(e));
    Object.entries(groups).forEach(([k, list]) => R.sections.push({ heading: k, head: ["Date", "Vendor", "Description", "Amount"],
      body: list.map((e) => [fmtDate(e.date), s(e.party), s(e.description), m$(n(e.amountCents))]),
      foot: [`${list.length} item${list.length === 1 ? "" : "s"}`, "", "Total", m$(list.reduce((a, e) => a + n(e.amountCents), 0))] }));
    R.summary = [["Total expenses", m$(ex.reduce((a, e) => a + n(e.amountCents), 0))], ["Items", fmtNum(ex.length)]];
  }
  if (kind === "equity") {
    const owners = (st.owners ?? []).map((o) => (typeof o === "string" ? { name: o, pct: null } : { name: o.name, pct: o.pct ?? null }));
    const by: Record<string, { name: string; pct: number | null; contrib: number; draws: number }> = {};
    owners.forEach((o) => (by[o.name] = { name: o.name, pct: o.pct, contrib: 0, draws: 0 }));
    const list = inPeriod(book.data.equity, year, q);
    list.forEach((x) => { const k = s(x.owner) || "Unassigned"; const r = (by[k] ||= { name: k, pct: null, contrib: 0, draws: 0 }); if (x.type === "draw") r.draws += n(x.amountCents); else r.contrib += n(x.amountCents); });
    const rows = Object.values(by); const contrib = rows.reduce((a, r) => a + r.contrib, 0), draws = rows.reduce((a, r) => a + r.draws, 0);
    R.sections.push({ heading: "By owner", head: ["Owner", "Ownership", "Contributions", "Draws", "Net", "Share of draws"],
      body: rows.map((r) => [r.name, r.pct != null ? r.pct + "%" : "—", m$(r.contrib), m$(r.draws), m$(r.contrib - r.draws), draws ? (r.draws / draws * 100).toFixed(1) + "%" : "—"]),
      foot: ["Total", "", m$(contrib), m$(draws), m$(contrib - draws), ""] });
    const ps = list.slice().sort((a, b) => s(a.owner).localeCompare(s(b.owner)) || s(a.date).localeCompare(s(b.date)));
    if (ps.length) R.sections.push({ heading: "Transactions", head: ["Date", "Owner", "Description", "Contribution", "Draw"],
      body: ps.map((x) => [fmtDate(x.date), s(x.owner), [s(x.description), s(x.method) + (x.checkNo ? " #" + s(x.checkNo) : "")].filter(Boolean).join(" · "), x.type === "draw" ? "" : m$(n(x.amountCents)), x.type === "draw" ? m$(n(x.amountCents)) : ""]) });
    R.summary = [["Contributions", m$(contrib)], ["Draws", m$(draws)], ["Net", m$(contrib - draws)]];
    R.notes.push("Contributions and draws are equity transactions. They are not income or expenses and don't change profit and loss.");
  }
  if (kind === "t1099") {
    const T = laborYearTotals(book, year); const th = nec1099Threshold(year);
    R.sections.push({ heading: "", head: ["Subcontractor", "Total paid", "W-9", "Entity", "1099-NEC"],
      body: T.map((t) => [t.name, m$(t.cents), t.sub?.w9 ? "On file" : "Missing", t.sub?.corp ? "Corporation" : "Individual / LLC", t.needs ? "Required" : t.sub?.corp ? "Not required (corp)" : "Under threshold"]),
      foot: ["Total", m$(T.reduce((a, t) => a + t.cents, 0)), "", "", `${T.filter((t) => t.needs).length} required`] });
    R.summary = [["Paid to subs " + year, m$(T.reduce((a, t) => a + t.cents, 0))], ["1099s required", fmtNum(T.filter((t) => t.needs).length)], ["Missing W-9", fmtNum(T.filter((t) => t.needs && !t.sub?.w9).length)], ["Threshold", money(th * 100)]];
    R.notes.push(`For ${year}, a 1099-NEC is generally required for each non-corporate subcontractor paid ${money(th * 100)} or more for services during the year (the threshold was $600 for payments before 2026). Payments made by credit card or through a payment app are reported on a 1099-K instead and are left out of these totals. Always full year: the quarter buttons don't apply to this report.`);
  }
  if (kind === "labor") {
    const ls = inPeriod(book.data.labor, year, q).sort((a, b) => s(a.subName).localeCompare(s(b.subName)) || s(a.date).localeCompare(s(b.date)));
    const groups: Record<string, Rec[]> = {}; ls.forEach((l) => (groups[s(l.subName) || "Unknown"] ||= []).push(l));
    Object.entries(groups).forEach(([k, list]) => R.sections.push({ heading: k, head: ["Date", "Description", "Paid with", "Amount"],
      body: list.map((l) => [fmtDate(l.date), [s(l.job), s(l.description)].filter(Boolean).join(" · "), s(l.method) + (l.checkNo ? " #" + s(l.checkNo) : ""), m$(n(l.amountCents))]),
      foot: [`${list.length} payment${list.length === 1 ? "" : "s"}`, "", "Total", m$(list.reduce((a, l) => a + n(l.amountCents), 0))] }));
    R.summary = [["Contract labor", m$(ls.reduce((a, l) => a + n(l.amountCents), 0))], ["Subcontractors", fmtNum(Object.keys(groups).length)], ["Payments", fmtNum(ls.length)]];
  }
  if (kind === "materials") {
    const ms = inPeriod(book.data.materials, year, q).sort((a, b) => s(a.job).localeCompare(s(b.job)) || s(a.date).localeCompare(s(b.date)));
    const groups: Record<string, Rec[]> = {}; ms.forEach((m) => (groups[s(m.job) || "No job assigned"] ||= []).push(m));
    Object.entries(groups).forEach(([k, list]) => R.sections.push({ heading: k, head: ["Date", "Vendor", "Description", "Amount"],
      body: list.map((m) => [fmtDate(m.date), s(m.vendor), s(m.item) + (m.qty ? ` (${fmtNum(n(m.qty), n(m.qty) % 1 ? 2 : 0)}${m.unit ? " " + s(m.unit) : ""})` : ""), m$(n(m.amountCents))]),
      foot: [`${list.length} purchase${list.length === 1 ? "" : "s"}`, "", "Job total", m$(list.reduce((a, m) => a + n(m.amountCents), 0))] }));
    R.summary = [["Total materials", m$(ms.reduce((a, m) => a + n(m.amountCents), 0))], ["Jobs", fmtNum(Object.keys(groups).length)], ["Purchases", fmtNum(ms.length)]];
  }
  if (kind === "reserve") {
    const asc = book.data.reserve.slice().sort((a, b) => s(a.date).localeCompare(s(b.date)));
    const start = q === "all" ? `${year}-01-01` : `${year}-${String((q - 1) * 3 + 1).padStart(2, "0")}-01`;
    const before = asc.filter((r) => s(r.date) < start).reduce((a, r) => a + resSigned(r), 0);
    const list = asc.filter((r) => s(r.date).startsWith(String(year)) && (q === "all" || quarterOf(s(r.date)) === q));
    let bal = before;
    R.sections.push({ heading: "Transactions", head: ["Date", "Description", "Deposit", "Withdrawal", "Balance"],
      body: [["", "Opening balance", "", "", m$(before)], ...list.map((r) => { bal += resSigned(r); return [fmtDate(r.date), s(r.description), r.type === "withdrawal" ? "" : m$(n(r.amountCents)), r.type === "withdrawal" ? m$(n(r.amountCents)) : "", m$(bal)]; })],
      foot: ["", "Ending balance", m$(list.filter((r) => r.type !== "withdrawal").reduce((a, r) => a + n(r.amountCents), 0)), m$(list.filter((r) => r.type === "withdrawal").reduce((a, r) => a + n(r.amountCents), 0)), m$(bal)] });
  }
  return R;
}

export const numericCol = (head: string[], i: number) => i > 0 && !/^(Vendor|Description|State|W-9|Entity|1099-NEC|Paid with|Owner)$/.test(head[i]);
export const entityLabel = (book: Book) => (book.client.entity_type ? ENTITY_LABEL[book.client.entity_type] ?? "" : "");
