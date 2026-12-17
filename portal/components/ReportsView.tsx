"use client";
import { useMemo, useState } from "react";
import type { Book } from "@/lib/books";
import { REPORTS, availableReports, buildReport, numericCol, periodName, fmtDate, entityLabel, type ReportKind, type Period, type Report } from "@/lib/reports";
import { exportCsv, exportXlsx, saveBlob } from "@/lib/exportBook";

// The PDF's built-in font only covers basic Latin characters.
const pdfSafe = (v: unknown) => String(v ?? "").replace(/\u2212/g, "-").replace(/[\u2014\u2013]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, "...").replace(/[\u00F7]/g, "/").replace(/[^\x00-\xFF]/g, "");

async function downloadPdf(book: Book, R: Report, year: number, q: Period) {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth(), M = 48; const blue: [number, number, number] = [0, 74, 173];
  const today = new Date().toISOString().slice(0, 10);
  doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(90); doc.text(pdfSafe(book.client.name.toUpperCase()), M, 54);
  doc.setFontSize(18); doc.setTextColor(22, 32, 44); doc.text(pdfSafe(R.title), M, 76);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(90); doc.text(periodName(year, q), M, 92);
  doc.text("Prepared " + fmtDate(today), W - M, 54, { align: "right" });
  doc.setDrawColor(...blue); doc.setLineWidth(1.2); doc.line(M, 102, W - M, 102);
  let y = 118;
  if (R.summary) {
    const w = (W - 2 * M) / R.summary.length;
    R.summary.forEach(([k, v], i) => { doc.setFontSize(8); doc.setTextColor(90); doc.text(pdfSafe(k.toUpperCase()), M + i * w, y); doc.setFontSize(13); doc.setTextColor(22, 32, 44); doc.text(pdfSafe(v), M + i * w, y + 16); });
    y += 34;
  }
  if (!R.sections.length) { doc.setFontSize(11); doc.text(pdfSafe("Nothing recorded for " + periodName(year, q) + "."), M, y + 10); y += 24; }
  for (const sct of R.sections) {
    if (sct.heading) { if (y > 700) { doc.addPage(); y = 56; } doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...blue); doc.text(pdfSafe(sct.heading), M, y + 8); y += 14; doc.setFont("helvetica", "normal"); }
    const colStyles: Record<number, { halign: "right" }> = {}; sct.head.forEach((_, i) => { if (numericCol(sct.head, i)) colStyles[i] = { halign: "right" }; });
    autoTable(doc, {
      startY: y, head: [sct.head.map(pdfSafe)], body: sct.body.map((r) => r.map(pdfSafe)), foot: sct.foot ? [sct.foot.map(pdfSafe)] : undefined,
      margin: { left: M, right: M }, theme: "striped", styles: { fontSize: 8.5, cellPadding: 4, textColor: [22, 32, 44] },
      headStyles: { fillColor: blue, textColor: 255, fontStyle: "bold" },
      footStyles: { fillColor: sct.strong ? [204, 222, 246] : [230, 238, 249], textColor: [22, 32, 44], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [246, 248, 252] }, columnStyles: colStyles, showFoot: "lastPage",
      didParseCell: (d) => { if (numericCol(sct.head, d.column.index)) d.cell.styles.halign = "right"; },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y) + 18;
  }
  doc.setFontSize(8); doc.setTextColor(110);
  for (const note of R.notes) { const lines = doc.splitTextToSize(pdfSafe(note), W - 2 * M); if (y + lines.length * 11 > 760) { doc.addPage(); y = 56; } doc.text(lines, M, y); y += lines.length * 11 + 6; }
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); doc.setFontSize(8); doc.setTextColor(130); doc.text(pdfSafe(`${book.client.name} · ${R.title} · ${periodName(year, q)}`), M, 772); doc.text(`Page ${p} of ${pages}`, W - M, 772, { align: "right" }); }
  const fname = `${(book.client.name || "client").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_")}_${R.title.replace(/[^\w]+/g, "_")}_${q === "all" ? year : "Q" + q + "_" + year}.pdf`;
  saveBlob(fname, doc.output("blob"));
}

/** Reports tab: same reports as the Client Books app, on screen and as a PDF, plus Excel and CSV exports. */
export default function ReportsView({ book, year }: { book: Book; year: number }) {
  const avail = useMemo(() => availableReports(book), [book]);
  const [kind, setKind] = useState<ReportKind>("pl");
  const [q, setQ] = useState<Period>("all");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const k = avail.includes(kind) ? kind : "pl";
  const R = useMemo(() => buildReport(book, k, year, q), [book, k, year, q]);
  const run = async (label: string, fn: () => Promise<string | null | void> | string | null | void) => {
    setBusy(label); setMsg("");
    try { const r = await fn(); if (r) setMsg(r); } catch (e) { setMsg("Couldn't build that file: " + (e instanceof Error ? e.message : "try again")); }
    setBusy("");
  };
  const ent = entityLabel(book);
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Reports</h2>
        <div className="row">
          <button className="btn primary small" disabled={!!busy} onClick={() => run("pdf", () => downloadPdf(book, R, year, q))}>{busy === "pdf" ? "Building PDF…" : "Download PDF"}</button>
          <button className="btn small" disabled={!!busy} onClick={() => run("xlsx", () => exportXlsx(book, year))}>{busy === "xlsx" ? "Building…" : "Export to Excel"}</button>
          <button className="btn small" disabled={!!busy} onClick={() => run("csv", () => exportCsv(book, year))}>Export CSV</button>
        </div>
      </div>
      {msg && <div className="banner">{msg}</div>}
      <div className="row">
        <select aria-label="Report" value={k} onChange={(e) => setKind(e.target.value as ReportKind)}>
          {avail.map((r) => <option key={r} value={r}>{REPORTS[r].label}</option>)}
        </select>
        <div className="tabs" role="group" aria-label="Period" style={{ border: 0 }}>
          {(["all", 1, 2, 3, 4] as Period[]).map((p) => <button key={String(p)} aria-selected={q === p} onClick={() => setQ(p)}>{p === "all" ? `Year ${year}` : `Q${p}`}</button>)}
        </div>
      </div>
      <div className="panel pad stack">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
          <div><div className="note">{book.client.name}{ent ? " · " + ent : ""}</div><h2 style={{ margin: "2px 0" }}>{R.title}</h2><div className="muted">{periodName(year, q)}</div></div>
          <div className="note">Prepared {fmtDate(new Date().toISOString().slice(0, 10))}</div>
        </div>
        {R.summary && <div className="kpis">{R.summary.map(([a, b]) => <div key={a} className="kpi"><span className="l">{a}</span><span className="v num">{b}</span></div>)}</div>}
        {R.sections.length ? R.sections.map((sct, si) => <div key={si} className="stack" style={{ gap: 6 }}>
          {sct.heading && <h3 style={{ margin: "8px 0 0" }}>{sct.heading}</h3>}
          <div className="scroll"><table>
            <thead><tr>{sct.head.map((h, i) => <th key={i} className={numericCol(sct.head, i) ? "" : "l"}>{h}</th>)}</tr></thead>
            <tbody>
              {sct.body.map((r, ri) => <tr key={ri}>{r.map((v, i) => <td key={i} className={numericCol(sct.head, i) ? "num" : "l"}>{v}</td>)}</tr>)}
              {sct.foot && <tr className="total">{sct.foot.map((v, i) => <td key={i} className={numericCol(sct.head, i) ? "num" : "l"}>{v}</td>)}</tr>}
            </tbody>
          </table></div>
        </div>) : <p className="muted">Nothing recorded for {periodName(year, q)}.</p>}
        {R.notes.map((x, i) => <p key={i} className="note" style={{ margin: 0 }}>{x}</p>)}
      </div>
      <p className="note">The PDF is letter size and ready to print or email. Use the year menu at the top to report on another year.</p>
    </div>
  );
}
