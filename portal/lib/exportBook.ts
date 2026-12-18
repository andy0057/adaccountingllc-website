"use client";
// Excel and CSV downloads, laid out like the Client Books app's "Export to Excel" / "Export CSV".
import type { Book, Rec } from "./books";
import { plTotals, quarterOf, stateTotals, laborYearTotals, settingsOf } from "./reports";

const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : 0);
const inYear = (list: Rec[], year: number) => list.filter((r) => s(r.date).startsWith(String(year)));
const byDate = (a: Rec, b: Rec) => s(a.date).localeCompare(s(b.date));
const fileBase = (book: Book, year: number) => `${(book.client.name || "client").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_")}_${year}`;

export function saveBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function entryRows(book: Book, year: number) {
  return inYear(book.data.entries, year).sort(byDate).map((e) => ({
    Date: s(e.date), Quarter: "Q" + quarterOf(s(e.date)), Type: e.type === "income" ? "Income" : "Expense",
    Category: s(e.category), "Vendor / Payer": s(e.party), Description: s(e.description),
    "Paid with": s(e.method), Amount: n(e.amountCents) / 100, Receipt: e.type === "income" ? "" : e.receiptId ? "Yes" : "No", Notes: s(e.notes),
  }));
}

export function exportCsv(book: Book, year: number): string | null {
  const rows = entryRows(book, year);
  if (!rows.length) return `No entries to export for ${year}.`;
  const head = Object.keys(rows[0]) as (keyof (typeof rows)[0])[];
  const q = (v: unknown) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const text = [head.join(","), ...rows.map((r) => head.map((h) => q(r[h])).join(","))].join("\r\n");
  saveBlob(fileBase(book, year) + ".csv", new Blob([text], { type: "text/csv" }));
  return null;
}

export async function exportXlsx(book: Book, year: number): Promise<string | null> {
  const X = await import("xlsx");
  const rows = entryRows(book, year);
  const d = book.data, st = settingsOf(book);
  if (!rows.length && !inYear(d.trips, year).length && !inYear(d.fuel, year).length && !inYear(d.reserve, year).length) return `Nothing to export for ${year}.`;
  const T = plTotals(book, year); const $ = (v: number) => v / 100;
  const sum: (string | number)[][] = [[`${book.client.name} — ${year}`, "Q1", "Q2", "Q3", "Q4", "Year"], ["INCOME"]];
  T.order("income").forEach((k) => { const r = T.byCat.income[k]; if (r && r[4]) sum.push([k, ...r.map($)]); });
  sum.push(["Total income", ...T.inc.map($)], [], ["EXPENSES"]);
  T.order("expense").forEach((k) => { const r = T.byCat.expense[k]; if (r && r[4]) sum.push([k, ...r.map($)]); });
  sum.push(["Total expenses", ...T.exp.map($)], [], ["Net income (loss)", ...T.inc.map((v, i) => $(v - T.exp[i]))]);
  const wb = X.utils.book_new();
  type WS = ReturnType<typeof X.utils.aoa_to_sheet>;
  const fmt = (ws: WS, cols: number[]) => {
    const r = X.utils.decode_range(ws["!ref"] ?? "A1");
    for (let R = 1; R <= r.e.r; R++) cols.forEach((C) => { const a = X.utils.encode_cell({ r: R, c: C }); const cell = ws[a]; if (cell && typeof cell.v === "number") cell.z = "$#,##0.00"; });
  };
  const widths = (w: number[]) => w.map((wch) => ({ wch }));
  const ws1 = X.utils.aoa_to_sheet(sum); ws1["!cols"] = widths([28, 12, 12, 12, 12, 14]); fmt(ws1, [1, 2, 3, 4, 5]);
  X.utils.book_append_sheet(wb, ws1, "Summary");
  const mk = (name: string, list: Record<string, unknown>[]) => { if (!list.length) return; const ws = X.utils.json_to_sheet(list); ws["!cols"] = widths([11, 8, 9, 22, 24, 34, 13, 12, 8, 24]); fmt(ws, [7]); X.utils.book_append_sheet(wb, ws, name); };
  mk("Income", rows.filter((r) => r.Type === "Income"));
  mk("Expenses", rows.filter((r) => r.Type === "Expense"));
  const today = new Date().toISOString().slice(0, 10);
  const iv = inYear(d.invoices, year).sort((x, y) => byDate(x, y) || s(x.number).localeCompare(s(y.number)));
  if (iv.length) {
    const ws = X.utils.json_to_sheet(iv.map((i) => ({ "Invoice #": s(i.number), Date: s(i.date), "Due date": s(i.dueDate), Customer: s(i.billTo), Amount: n(i.totalCents) / 100,
      Status: i.status === "paid" ? "Paid" : i.dueDate && s(i.dueDate) < today ? "Overdue" : "Open", "Paid on": s(i.paidDate), Category: s(i.category) })));
    ws["!cols"] = widths([10, 11, 11, 26, 12, 9, 11, 22]); fmt(ws, [4]); X.utils.book_append_sheet(wb, ws, "Invoices");
  }
  const eq = inYear(d.equity, year).sort(byDate);
  if (eq.length) {
    const ws = X.utils.json_to_sheet(eq.map((q) => ({ Date: s(q.date), Quarter: "Q" + quarterOf(s(q.date)), Owner: s(q.owner), Type: q.type === "draw" ? "Draw" : "Contribution", Description: s(q.description),
      "Paid with": s(q.method), "Check #": s(q.checkNo), Contribution: q.type === "draw" ? "" : n(q.amountCents) / 100, Draw: q.type === "draw" ? n(q.amountCents) / 100 : "", Notes: s(q.notes) })));
    ws["!cols"] = widths([11, 8, 20, 13, 30, 13, 9, 13, 12, 24]); fmt(ws, [7, 8]); X.utils.book_append_sheet(wb, ws, "Owner equity");
  }
  const lb = inYear(d.labor, year).sort(byDate);
  if (lb.length) {
    const ws = X.utils.json_to_sheet(lb.map((l) => ({ Date: s(l.date), Quarter: "Q" + quarterOf(s(l.date)), Subcontractor: s(l.subName), Job: s(l.job), Description: s(l.description),
      "Paid with": s(l.method), "Check #": s(l.checkNo), Amount: n(l.amountCents) / 100 })));
    ws["!cols"] = widths([11, 8, 24, 22, 30, 13, 9, 12]); fmt(ws, [7]); X.utils.book_append_sheet(wb, ws, "Contract labor");
    const LT = laborYearTotals(book, year);
    const ws2 = X.utils.json_to_sheet(LT.map((t) => ({ Subcontractor: t.name, "Total paid": t.cents / 100, "Counts for 1099": t.cents1099 / 100, "W-9": t.sub?.w9 ? "On file" : "Missing", Corporation: t.sub?.corp ? "Yes" : "No", "1099-NEC": t.needs ? "Required" : "No" })));
    ws2["!cols"] = widths([26, 12, 15, 9, 12, 10]); fmt(ws2, [1, 2]); X.utils.book_append_sheet(wb, ws2, "1099 summary");
  }
  const mt = inYear(d.materials, year).sort(byDate);
  if (mt.length) {
    const ws = X.utils.json_to_sheet(mt.map((m) => ({ Date: s(m.date), Quarter: "Q" + quarterOf(s(m.date)), Job: s(m.job), Vendor: s(m.vendor), Description: s(m.item), Qty: m.qty ?? "", Unit: s(m.unit),
      Amount: n(m.amountCents) / 100, Receipt: m.receiptId ? "Yes" : "No", Notes: s(m.notes) })));
    ws["!cols"] = widths([11, 8, 24, 22, 32, 8, 8, 12, 8, 24]); fmt(ws, [7]); X.utils.book_append_sheet(wb, ws, "Materials");
  }
  const res = d.reserve.slice().sort(byDate);
  if (inYear(res, year).length) {
    const signed = (r: Rec) => (r.type === "withdrawal" ? -1 : 1) * n(r.amountCents);
    let bal = res.filter((r) => s(r.date) < `${year}-01-01`).reduce((a, r) => a + signed(r), 0);
    const opening = bal;
    const rr = inYear(res, year).map((r) => { bal += signed(r); return { Date: s(r.date), Quarter: "Q" + quarterOf(s(r.date)), Description: s(r.description), Deposit: r.type === "withdrawal" ? "" : n(r.amountCents) / 100, Withdrawal: r.type === "withdrawal" ? n(r.amountCents) / 100 : "", Balance: bal / 100, Notes: s(r.notes) }; });
    const ws = X.utils.json_to_sheet([{ Date: "", Quarter: "", Description: "Balance Jan 1", Deposit: "", Withdrawal: "", Balance: opening / 100, Notes: "" }, ...rr]);
    ws["!cols"] = widths([11, 8, 32, 12, 12, 12, 24]); fmt(ws, [3, 4, 5]); X.utils.book_append_sheet(wb, ws, "Reserve");
  }
  if (st.trackIfta || d.trips.length || d.fuel.length) {
    const tr = inYear(d.trips, year).sort((x, y) => byDate(x, y) || n(x.startOdo) - n(y.startOdo)).map((t) => ({ Date: s(t.date), Quarter: "Q" + quarterOf(s(t.date)), State: s(t.state), Truck: s(t.truck), "Start odometer": t.startOdo ?? "", "End odometer": t.endOdo ?? "", Miles: n(t.miles), Notes: s(t.notes) }));
    if (tr.length) { const ws = X.utils.json_to_sheet(tr); ws["!cols"] = widths([11, 8, 7, 16, 15, 15, 9, 24]); X.utils.book_append_sheet(wb, ws, "Mileage"); }
    const fu = inYear(d.fuel, year).sort(byDate).map((f) => ({ Date: s(f.date), Quarter: "Q" + quarterOf(s(f.date)), State: s(f.state), Truck: s(f.truck), Vendor: s(f.vendor), Gallons: n(f.gallons), Amount: n(f.amountCents) / 100, Receipt: f.receiptId ? "Yes" : "No" }));
    if (fu.length) { const ws = X.utils.json_to_sheet(fu); ws["!cols"] = widths([11, 8, 7, 16, 22, 10, 12, 8]); fmt(ws, [6]); X.utils.book_append_sheet(wb, ws, "Fuel"); }
    if (tr.length || fu.length) {
      const allTrucks = [...new Set(inYear(d.trips, year).map((t) => s(t.truck)).filter(Boolean))];
      const aoa: (string | number)[][] = [["Period", "State", "Miles", ...allTrucks.map((t) => t + " miles"), "Gallons bought", "Fuel $", "Taxable gallons", "Net taxable gallons"]];
      ([1, 2, 3, 4, "all"] as const).forEach((q) => {
        const S = stateTotals(book, year, q); if (!S.list.length) return;
        const lab = q === "all" ? "Year " + year : "Q" + q;
        S.list.forEach((r) => aoa.push([lab, r.state || "(no state)", r.miles, ...allTrucks.map((t) => r.byTruck[t] || 0), r.gallons, r.cents / 100, S.mpg ? +r.taxable.toFixed(3) : "", S.mpg ? +r.net.toFixed(3) : ""]));
        aoa.push([lab + " total", "", S.miles, ...allTrucks.map((t) => S.list.reduce((a, r) => a + (r.byTruck[t] || 0), 0)), S.gallons, S.cents / 100, S.mpg ? "Fleet MPG " + S.mpg.toFixed(2) : "", ""], []);
      });
      const ws = X.utils.aoa_to_sheet(aoa); ws["!cols"] = aoa[0].map((_, i) => ({ wch: i < 2 ? 14 : 15 })); fmt(ws, [4 + allTrucks.length]);
      X.utils.book_append_sheet(wb, ws, "State totals");
    }
  }
  const out = X.write(wb, { bookType: "xlsx", type: "array" });
  saveBlob(fileBase(book, year) + ".xlsx", new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  return null;
}
