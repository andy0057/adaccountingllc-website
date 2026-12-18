import { redirect } from "next/navigation";
import { currentViewer, serviceClient } from "@/lib/supabase/server";
import { realDataAllowed } from "@/lib/guard";
import { offeredYears } from "@/lib/returns";
import Header from "@/components/Header";
import ReturnsAdmin, { type ReturnClient, type RequestRow } from "@/components/ReturnsAdmin";

export const dynamic = "force-dynamic";

const RESULT: Record<string, string> = {
  sent: "Sent", no_match: "No match", no_return: "Matched, no copy for that year", limited_ip: "Too many tries (address)",
  limited_client: "Limit reached (client)", robot_check: "Failed robot check", paused: "Page was off", test_mode: "Blocked (test mode)", error: "Error",
};

export default async function ReturnsPage() {
  const viewer = await currentViewer();
  if (!viewer) redirect("/login");
  if (!viewer.isAdmin) redirect("/");
  const sb = serviceClient();
  const [{ data: clients, error }, { data: returns }, { data: settings }, { data: requests }] = await Promise.all([
    sb.from("return_clients").select("*").order("last_name").order("first_name"),
    sb.from("tax_returns").select("client_id,tax_year,uploaded_at"),
    sb.from("return_settings").select("enabled").eq("id", 1).maybeSingle(),
    sb.from("return_requests").select("id,at,ip,email_typed,last_name_typed,zip_typed,tax_year,result,client_id,sent_to").order("at", { ascending: false }).limit(200),
  ]);
  const nameOf = new Map((clients ?? []).map((c) => [c.id, `${c.first_name} ${c.last_name}`.trim()]));

  return (
    <>
      <Header email={viewer.email} isAdmin />
      <main className="wrap stack">
        <div className="row"><h1 style={{ flex: 1 }}>Tax return copies</h1><a className="btn small" href="/admin">Back to Admin</a></div>
        {!realDataAllowed() && <div className="banner">Test mode: you can only add clients whose email is one of your test addresses, and returns only go to those addresses. Real clients stay off until you approve go-live.</div>}
        {!process.env.TURNSTILE_SECRET_KEY && <div className="banner">The &quot;I&apos;m not a robot&quot; check isn&apos;t set up yet (TURNSTILE_SECRET_KEY in Vercel). Set it up before turning the page on for real clients.</div>}
        {error
          ? <div className="banner">This isn&apos;t switched on in the database yet. Run 005_tax_returns.sql in Supabase (SQL Editor), then reload.</div>
          : <ReturnsAdmin
              enabled={!!settings?.enabled}
              years={offeredYears()}
              clients={(clients ?? []).map((c): ReturnClient => ({
                id: c.id, firstName: c.first_name, lastName: c.last_name, spouseLastName: c.spouse_last_name ?? "", zip: c.zip, email: c.email, notes: c.notes ?? "",
                years: (returns ?? []).filter((r) => r.client_id === c.id).map((r) => r.tax_year).sort((a, b) => b - a),
              }))}
              requests={(requests ?? []).map((r): RequestRow => ({
                id: r.id, at: String(r.at).slice(0, 16).replace("T", " "), ip: r.ip ?? "", typed: `${r.email_typed ?? ""} · ${r.last_name_typed ?? ""} · ${r.zip_typed ?? ""}`,
                year: r.tax_year, result: RESULT[r.result] ?? r.result, ok: r.result === "sent", client: r.client_id ? nameOf.get(r.client_id) ?? "(deleted)" : "", sentTo: r.sent_to ?? "",
              }))}
            />}
      </main>
    </>
  );
}
