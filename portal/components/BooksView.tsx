"use client";
import { useMemo, useState } from "react";
import EntryEditor from "./EntryEditor";
import ReportsView from "./ReportsView";
import RecordEditor, { type EditableCollection } from "./RecordEditor";
import { splitOf, booksFor, entityFor } from "@/lib/entity";
import { summarize, yearsIn, dollars, ENTITY_LABEL, type Book, type Collection, type Rec } from "@/lib/books";

const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: unknown) => (typeof v === "number" ? v : 0);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (d: unknown) => { const t = s(d); return t.length >= 10 ? `${MONTHS[Number(t.slice(5, 7)) - 1]} ${Number(t.slice(8, 10))}, ${t.slice(0, 4)}` : t; };

type Col = { key: string; label: string; kind?: "money" | "date" | "num" | "yesno" };
const TABLES: { coll: Collection; label: string; cols: Col[] }[] = [
  { coll: "invoices", label: "Invoices", cols: [{ key: "date", label: "Date", kind: "date" }, { key: "number", label: "Invoice #" }, { key: "billTo", label: "Bill to" }, { key: "job", label: "Job" }, { key: "status", label: "Status" }, { key: "totalCents", label: "Total", kind: "money" }] },
  { coll: "trips", label: "Mileage", cols: [{ key: "date", label: "Date", kind: "date" }, { key: "state", label: "State" }, { key: "truck", label: "Truck" }, { key: "miles", label: "Miles", kind: "num" }] },
  { coll: "fuel", label: "Fuel", cols: [{ key: "date", label: "Date", kind: "date" }, { key: "state", label: "State" }, { key: "vendor", label: "Vendor" }, { key: "gallons", label: "Gallons", kind: "num" }, { key: "amountCents", label: "Cost", kind: "money" }] },
  { coll: "materials", label: "Materials", cols: [{ key: "date", label: "Date", kind: "date" }, { key: "job", label: "Job" }, { key: "item", label: "Item" }, { key: "amountCents", label: "Amount", kind: "money" }] },
  { coll: "labor", label: "Contract labor", cols: [{ key: "date", label: "Date", kind: "date" }, { key: "subName", label: "Subcontractor" }, { key: "job", label: "Job" }, { key: "amountCents", label: "Paid", kind: "money" }] },
  { coll: "equity", label: "Owner equity", cols: [{ key: "date", label: "Date", kind: "date" }, { key: "owner", label: "Owner" }, { key: "type", label: "Type" }, { key: "description", label: "Description" }, { key: "amountCents", label: "Amount", kind: "money" }] },
  { coll: "reserve", label: "Reserve", cols: [{ key: "date", label: "Date", kind: "date" }, { key: "type", label: "Type" }, { key: "description", label: "Description" }, { key: "amountCents", label: "Amount", kind: "money" }] },
];

function show(r: Rec, c: Col) {
  const v = r[c.key];
  if (c.kind === "money") return dollars(n(v));
  if (c.kind === "date") return fmtDate(v);
  if (c.kind === "num") return n(v).toLocaleString("en-US", { maximumFractionDigits: 3 });
  return s(v);
}

export default function BooksView({ book: fullBook, canEdit = false }: { book: Book; canEdit?: boolean }) {
  // Business changed type mid-year: the "Books" picker shows one side or both.
  const split = useMemo(() => splitOf(fullBook.client), [fullBook]);
  const [view, setView] = useState("all");
  const book = useMemo(() => booksFor(fullBook, view), [fullBook, view]);
  const entryById = useMemo(() => new Map(fullBook.data.entries.map((e) => [String(e.id), e])), [fullBook]);
  const sideTag = (r: Rec) => { if (!split || view !== "all") return null; const en = entityFor(split, r, entryById); return en === split.before ? <span className="chip" title={ENTITY_LABEL[en]}>{en === "partnership" ? "Partnership" : ENTITY_LABEL[en]}</span> : null; };
  const [editing, setEditing] = useState<Rec | "new" | null>(null);
  const [photo, setPhoto] = useState<File | undefined>(undefined);
  const snap = (p?: File) => { if (!p) return; setPhoto(p); setTab("entries"); setEditing("new"); };
  const [recEdit, setRecEdit] = useState<{ coll: EditableCollection; rec?: Rec } | null>(null);
  const editableColl = (c: Collection): c is EditableCollection => canEdit && (c === "trips" || c === "fuel" || c === "invoices");
  const st = book.client.settings as { trackIfta?: boolean; trackInvoices?: boolean } | undefined;
  const offered = (c: Collection) => book.data[c].length > 0 || (canEdit && ((c === "trips" || c === "fuel") ? !!st?.trackIfta : c === "invoices" ? !!st?.trackInvoices : false));
  const years = useMemo(() => yearsIn(fullBook), [fullBook]);
  const [year, setYear] = useState(years[0]);
  const [tab, setTab] = useState("overview");
  const [filter, setFilter] = useState("");
  const sum = useMemo(() => summarize(book, year), [book, year]);
  const inYear = (list: Rec[]) => list.filter((r) => s(r.date).startsWith(String(year)) || !r.date);
  const tabs = [["overview", "Overview"], ["entries", "Entries"], ...TABLES.filter((t) => offered(t.coll)).map((t) => [t.coll, t.label]), ["reports", "Reports"]];
  const net = sum.income.map((v, i) => v - sum.expense[i]);
  const money = (v: number) => <td className={`num${v < 0 ? " neg" : ""}`}>{v ? dollars(v) : "—"}</td>;
  const entries = inYear(book.data.entries).filter((e) =>
    !filter || [e.party, e.description, e.category, e.notes].some((f) => s(f).toLowerCase().includes(filter.toLowerCase())));

  return (
    <section className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <h1>{book.client.name}</h1>
          <p className="note" style={{ margin: 0 }}>
            {split ? `${ENTITY_LABEL[split.before] ?? split.before} until ${fmtDate(split.date)}, then ${ENTITY_LABEL[split.after] ?? split.after} · ` : book.client.entity_type ? ENTITY_LABEL[book.client.entity_type] + " · " : ""}
            {book.client.synced_at ? `Updated ${fmtDate(book.client.synced_at.slice(0, 10))}` : ""}
            {book.client.is_sample ? " · Sample data" : ""}
          </p>
        </div>
        {canEdit && <label className="btn primary" style={{ marginLeft: "auto" }}>📷 Snap receipt<input type="file" accept="image/*,application/pdf" capture="environment" hidden onChange={(e) => { snap(e.target.files?.[0]); e.target.value = ""; }} /></label>}
        {split && <select aria-label="Books" value={view} onChange={(e) => setView(e.target.value)}>
          <option value="all">Both (combined)</option>
          <option value={split.before}>{ENTITY_LABEL[split.before] ?? split.before} (before {fmtDate(split.date)})</option>
          <option value={split.after}>{ENTITY_LABEL[split.after] ?? split.after} (from {fmtDate(split.date)})</option>
        </select>}
        <select aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {years.map((y) => <option key={y}>{y}</option>)}
        </select>
      </div>
      {canEdit && book.client.locked_through && <p className="note" style={{ margin: 0 }}>Books are closed through {fmtDate(book.client.locked_through)}. Ask AD Accounting to change anything on or before that date.</p>}
      <div className="tabs" role="tablist">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setRecEdit(null); setEditing(null); }}>{l}</button>)}
      </div>

      {tab === "overview" && <>
        <div className="kpis">
          <div className="kpi"><span className="l">Income</span><span className="v num pos">{dollars(sum.income[4])}</span></div>
          <div className="kpi"><span className="l">Expenses</span><span className="v num neg">{dollars(sum.expense[4])}</span></div>
          <div className="kpi"><span className="l">Net income</span><span className={`v num${net[4] < 0 ? " neg" : ""}`}>{dollars(net[4])}</span></div>
          <div className="kpi" style={sum.missingReceipts ? { background: "var(--warn-soft)" } : {}}><span className="l">Missing receipts</span><span className="v num">{sum.missingReceipts}</span></div>
        </div>
        <div className="panel scroll">
          <table>
            <thead><tr><th>Category</th><th>Q1</th><th>Q2</th><th>Q3</th><th>Q4</th><th>Year</th></tr></thead>
            <tbody>
              <tr className="group"><td colSpan={6}>Income</td></tr>
              {sum.byCategory.filter((r) => r.type === "income").map((r) => <tr key={"i" + r.category}><td>{r.category}</td>{r.q.map((v, i) => <td key={i} className="num">{v ? dollars(v) : "—"}</td>)}</tr>)}
              <tr className="total"><td>Total income</td>{sum.income.map((v, i) => <td key={i} className="num">{dollars(v)}</td>)}</tr>
              <tr className="group"><td colSpan={6}>Expenses</td></tr>
              {sum.byCategory.filter((r) => r.type === "expense").map((r) => <tr key={"e" + r.category}><td>{r.category}</td>{r.q.map((v, i) => <td key={i} className="num">{v ? dollars(v) : "—"}</td>)}</tr>)}
              <tr className="total"><td>Total expenses</td>{sum.expense.map((v, i) => <td key={i} className="num">{dollars(v)}</td>)}</tr>
              <tr className="total"><td>Net income (loss)</td>{net.map((v, i) => <td key={i} className={`num${v < 0 ? " neg" : ""}`}>{dollars(v)}</td>)}</tr>
            </tbody>
          </table>
        </div>
        {!sum.entryCount && <p className="muted">No entries for {year}.</p>}
      </>}

      {tab === "entries" && <>
        <div className="row">
          <input type="search" style={{ flex: 1 }} placeholder="Search vendor, description, category…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {canEdit && !editing && <button className="btn primary" onClick={() => { setPhoto(undefined); setEditing("new"); }}>+ Add transaction</button>}
        </div>
        {canEdit && editing && <EntryEditor key={editing === "new" ? "new" + (photo?.lastModified ?? "") : editing.id} book={fullBook} entry={editing === "new" ? undefined : editing} photo={editing === "new" ? photo : undefined} onClose={() => { setEditing(null); setPhoto(undefined); }} />}
        <div className="panel scroll">
          <table>
            <thead><tr><th>Date</th><th className="l">Vendor / customer</th><th className="l">Category</th><th className="l">Receipt</th><th>Amount</th>{canEdit && <th></th>}</tr></thead>
            <tbody>
              {entries.map((e) => <tr key={e.id}>
                <td className="num">{fmtDate(e.date)}</td>
                <td className="l">{s(e.party) || "—"}{e.description ? <div className="note">{s(e.description)}</div> : null}{e.addedBy || e.updatedBy ? <div className="note">{e.updatedBy ? `Changed by ${s(e.updatedBy)}` : `Added by ${s(e.addedBy)}`}</div> : null}</td>
                <td className="l">{s(e.category)} {sideTag(e)}</td>
                <td className="l">{e.type === "income" ? "" : e.receiptFile ? <a href={`/api/receipts?client=${book.client.id}&entry=${e.id}`} target="_blank" rel="noopener">View</a> : e.receiptId ? "Yes" : e.imported ? "Imported" : <span style={{ color: "var(--warn)" }}>Missing</span>}</td>
                {e.type === "income" ? <td className="num pos">+{dollars(n(e.amountCents))}</td> : money(n(e.amountCents))}
                {canEdit && <td>{e.fuelId ? <span className="note" title="Change it on the Fuel tab">fuel tab</span> : <button className="btn small" onClick={() => { setEditing(e); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button>}</td>}
              </tr>)}
              {!entries.length && <tr><td colSpan={canEdit ? 6 : 5} className="muted">Nothing to show.</td></tr>}
            </tbody>
          </table>
        </div>
      </>}

      {tab === "reports" && <ReportsView book={book} year={year} />}

      {TABLES.filter((t) => t.coll === tab).map((t) => {
        const rows = inYear(book.data[t.coll]);
        const ed = editableColl(t.coll);
        return <div key={t.coll} className="stack">
          {ed && !recEdit && <div className="row"><button className="btn primary" onClick={() => setRecEdit({ coll: t.coll as EditableCollection })}>+ Add</button></div>}
          {ed && recEdit?.coll === t.coll && <RecordEditor key={recEdit.rec?.id ?? "new"} book={fullBook} coll={recEdit.coll} record={recEdit.rec} onClose={() => setRecEdit(null)} />}
          <div className="panel scroll">
          <table>
            <thead><tr>{t.cols.map((c) => <th key={c.key} className={c.kind ? "" : "l"}>{c.label}</th>)}{ed && <th></th>}</tr></thead>
            <tbody>
              {rows.map((r) => <tr key={r.id}>{t.cols.map((c) => <td key={c.key} className={c.kind ? "num" : "l"}>{show(r, c)}</td>)}
                {ed && <td><button className="btn small" onClick={() => { setRecEdit({ coll: t.coll as EditableCollection, rec: r }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button></td>}</tr>)}
              {!rows.length && <tr><td colSpan={t.cols.length + (ed ? 1 : 0)} className="muted">Nothing for {year}.</td></tr>}
            </tbody>
          </table>
          </div>
        </div>;
      })}
    </section>
  );
}
