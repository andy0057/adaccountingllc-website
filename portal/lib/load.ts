import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { groupRecords, type Book, type ClientRow } from "./books";

/** Loads one client's books with the given client. With a user client, row-level security applies. */
export async function loadBook(sb: SupabaseClient, clientId: string): Promise<Book | null> {
  const { data: client } = await sb.from("clients").select("id,name,entity_type,settings,is_sample,synced_at").eq("id", clientId).maybeSingle();
  if (!client) return null;
  const rows: { collection: string; id: string; record: Record<string, unknown> }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("book_records").select("collection,id,record").eq("client_id", clientId)
      .order("collection").order("id").range(from, from + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { client: client as ClientRow, data: groupRecords(rows) };
}
