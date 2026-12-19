// A business that changed type during the year (for example a partnership that
// became a single-member LLC) keeps one set of books, as in the Client Books app:
// each record belongs to the business type in effect on its date, unless it was
// set by hand on that record ("entity"). The "Books" picker shows one side or both.
import type { Book, Collection, Rec } from "./books";

export type Split = { before: string; after: string; date: string };

export function splitOf(client: { entity_type: string | null; settings: Record<string, unknown> }): Split | null {
  const s = (client.settings ?? {}).entitySplit as { before?: string; date?: string } | undefined;
  const after = client.entity_type ?? "";
  if (!s || !s.before || !s.date || !after || s.before === after) return null;
  return { before: s.before, after, date: s.date };
}

export const entityByDate = (sp: Split, date: unknown) => (String(date ?? "") < sp.date ? sp.before : sp.after);

/** Which business type a record belongs to. Linked records (fuel, materials, labor) follow their entry. */
export function entityFor(sp: Split, r: Rec, entries?: Map<string, Rec>): string {
  if (typeof r.entity === "string" && r.entity) return r.entity;
  const linked = r.entryId ? entries?.get(String(r.entryId)) : undefined;
  if (linked && typeof linked.entity === "string" && linked.entity) return linked.entity;
  return entityByDate(sp, r.date);
}

const SHARED: Collection[] = ["subs", "places"];

/** The book with only one business type's records, or the book as is for "all". */
export function booksFor(book: Book, view: string): Book {
  const sp = splitOf(book.client);
  if (!sp || view === "all" || (view !== sp.before && view !== sp.after)) return book;
  const byId = new Map(book.data.entries.map((e) => [String(e.id), e]));
  const data = Object.fromEntries(Object.entries(book.data).map(([c, rows]) =>
    [c, SHARED.includes(c as Collection) ? rows : rows.filter((r) => entityFor(sp, r, byId) === view)])) as Book["data"];
  return { client: { ...book.client, entity_type: view }, data };
}
