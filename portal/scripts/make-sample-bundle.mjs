// Makes a made-up books bundle (same format as synced-clients.json from the
// Client Books app) for testing the portal. No real client data.
// Run: npm run sample   ->  samples/sample-books.json
import { writeFileSync, mkdirSync } from "node:fs";

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rand() * a.length)];
const cents = (lo, hi) => Math.round((lo + rand() * (hi - lo)) * 100);
const pad = (n) => String(n).padStart(2, "0");
const day = (y, m, d) => `${y}-${pad(m)}-${pad(Math.min(d, 28))}`;
let nextId = 1;
const id = () => "s" + (nextId++).toString(36).padStart(6, "0");
const YEARS = [2025, 2026];
const LAST = { 2025: 12, 2026: 11 };

function trucking() {
  const key = "sample-trucking";
  const client = { name: "Sample Hauling LLC (TEST)", entityType: "smllc", trackIfta: true, trucks: ["Unit 1 Peterbilt"], trackReserve: true, trackEquity: true,
    categories: { income: ["Load / freight income", "Fuel surcharge", "Other income"], expense: ["Fuel", "Repairs", "Insurance", "Factoring / load fees", "Tolls", "IFTA", "Excise 2290", "Cell phone", "Meals", "Supplies"] } };
  const entries = [], trips = [], fuel = [], reserve = [], equity = [];
  let odo = 412000;
  for (const y of YEARS) for (let m = 1; m <= LAST[y]; m++) {
    for (let i = 0; i < 4; i++) {
      const d = day(y, m, 3 + i * 7);
      entries.push({ id: id(), type: "income", date: d, amountCents: cents(2400, 4200), category: "Load / freight income", party: pick(["Bluegrass Freight Brokers", "Cumberland Logistics", "Ohio Valley Shippers"]), description: `Load #${1000 + Math.floor(rand() * 9000)}`, method: "Bank transfer" });
      const st = pick(["KY", "TN", "OH", "IN", "WV"]);
      const miles = Math.round(300 + rand() * 500);
      trips.push({ id: id(), date: d, state: st, truck: "Unit 1 Peterbilt", startOdo: odo, endOdo: odo + miles, miles });
      odo += miles;
      const gal = Math.round((60 + rand() * 80) * 1000) / 1000, amt = Math.round(gal * (3.6 + rand() * 0.6) * 100);
      const fid = id(), eid = id();
      fuel.push({ id: fid, date: d, state: st, gallons: gal, amountCents: amt, vendor: pick(["Pilot", "Love's", "TA"]), truck: "Unit 1 Peterbilt", entryId: eid });
      entries.push({ id: eid, type: "expense", date: d, amountCents: amt, category: "Fuel", party: "Fuel stop", description: `${gal} gal · ${st}`, method: "Card", receiptId: rand() > 0.15 ? "r" + eid : null, fuelId: fid });
    }
    entries.push({ id: id(), type: "expense", date: day(y, m, 15), amountCents: 89000, category: "Insurance", party: "Sample Mutual Insurance", method: "Bank transfer", receiptId: "r" });
    entries.push({ id: id(), type: "expense", date: day(y, m, 20), amountCents: cents(60, 120), category: "Cell phone", party: "Sample Wireless", method: "Card", receiptId: rand() > 0.3 ? "r" : null });
    if (rand() > 0.5) entries.push({ id: id(), type: "expense", date: day(y, m, 11), amountCents: cents(150, 2200), category: "Repairs", party: pick(["Sample Truck Repair", "Tire Barn"]), description: pick(["Brakes", "Tires", "Oil change", "DEF system"]), method: "Card", receiptId: rand() > 0.2 ? "r" : null });
    entries.push({ id: id(), type: "expense", date: day(y, m, 25), amountCents: cents(30, 140), category: "Tolls", party: "E-ZPass", method: "Card", receiptId: null });
    reserve.push({ id: id(), date: day(y, m, 28), type: "deposit", amountCents: 50000, description: "Monthly set-aside" });
    equity.push({ id: id(), date: day(y, m, 27), owner: "Sam Sample", type: "draw", amountCents: 300000, description: "Owner draw" });
  }
  entries.push({ id: id(), type: "expense", date: "2025-07-31", amountCents: 55000, category: "Excise 2290", party: "IRS", method: "Bank transfer", receiptId: "r" });
  reserve.push({ id: id(), date: "2026-03-02", type: "withdrawal", amountCents: 240000, description: "Engine repair" });
  return { key, client, data: { entries, trips, fuel, reserve, equity } };
}

function construction() {
  const key = "sample-construction";
  const client = { name: "Sample Builders LLC (TEST)", entityType: "partnership", trackMaterials: true, trackLabor: true, trackEquity: true,
    categories: { income: ["Sales / Services", "Other income"], expense: ["Materials", "Contract labor", "Insurance", "Car & truck", "Supplies", "Phone & internet", "Legal & professional", "Bank fees"] } };
  const jobs = ["Smith kitchen remodel", "Oak St roof", "Lakeview deck", "Main St storefront"];
  const subsList = [{ id: id(), name: "Joe Example Drywall", w9: true }, { id: id(), name: "Example Electric LLC", w9: true }, { id: id(), name: "Pat Placeholder Painting", w9: false }];
  const entries = [], invoices = [], materials = [], labor = [], equity = [];
  let inv = 1001;
  for (const y of YEARS) for (let m = 1; m <= LAST[y]; m++) {
    const job = pick(jobs);
    const total = cents(6000, 22000);
    const paid = !(y === 2026 && m >= 10);
    invoices.push({ id: id(), date: day(y, m, 5), number: String(inv++), billTo: pick(["A. Customer", "B. Homeowner", "C. Property Mgmt"]), totalCents: total, status: paid ? "paid" : "open", job });
    if (paid) entries.push({ id: id(), type: "income", date: day(y, m, 19), amountCents: total, category: "Sales / Services", party: "Customer payment", description: job, method: "Check" });
    for (let i = 0; i < 3; i++) {
      const amt = cents(200, 2500); const d = day(y, m, 6 + i * 6); const eid = id();
      materials.push({ id: id(), date: d, job, item: pick(["Lumber", "Drywall", "Shingles", "Fasteners", "Paint", "Concrete"]), vendor: pick(["Sample Lumber Co", "Big Box Home"]), amountCents: amt, entryId: eid });
      entries.push({ id: eid, type: "expense", date: d, amountCents: amt, category: "Materials", party: pick(["Sample Lumber Co", "Big Box Home"]), description: job, method: "Card", receiptId: rand() > 0.2 ? "r" : null });
    }
    const sub = pick(subsList); const lamt = cents(800, 3500); const ld = day(y, m, 22); const leid = id();
    labor.push({ id: id(), date: ld, subId: sub.id, subName: sub.name, job, amountCents: lamt, method: "Check", entryId: leid });
    entries.push({ id: leid, type: "expense", date: ld, amountCents: lamt, category: "Contract labor", party: sub.name, description: job, method: "Check", receiptId: "r" });
    entries.push({ id: id(), type: "expense", date: day(y, m, 2), amountCents: 41000, category: "Insurance", party: "Sample Contractors Insurance", method: "Bank transfer", receiptId: "r" });
    entries.push({ id: id(), type: "expense", date: day(y, m, 9), amountCents: cents(120, 400), category: "Car & truck", party: "Gas station", method: "Card", receiptId: rand() > 0.4 ? "r" : null });
    entries.push({ id: id(), type: "expense", date: day(y, m, 26), amountCents: 12500, category: "Phone & internet", party: "Sample Telecom", method: "Card", receiptId: "r" });
    if (m % 3 === 0) for (const owner of ["Alex Example", "Jordan Example"]) equity.push({ id: id(), date: day(y, m, 28), owner, type: "draw", amountCents: 450000, description: "Quarterly distribution" });
  }
  equity.push({ id: id(), date: "2025-01-03", owner: "Alex Example", type: "contribution", amountCents: 1000000, description: "Startup capital" });
  return { key, client, data: { entries, invoices, materials, labor, subs: subsList, equity } };
}

const now = Date.now();
const books = [trucking(), construction()].map((b) => ({ ...b, url: "sample", lastChange: now, syncedAt: now }));
mkdirSync("samples", { recursive: true });
writeFileSync("samples/sample-books.json", JSON.stringify({ version: 1, generatedAt: now, books }, null, 0));
for (const b of books) console.log(b.key, Object.entries(b.data).map(([k, v]) => `${k} ${v.length}`).join(", "));
