"use client";
import { useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

export default function SetPassword() {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (pw.length < 12) { setError("Use at least 12 characters."); return; }
    if (pw !== pw2) { setError("The two passwords don't match."); return; }
    setBusy(true);
    const { error } = await browserClient().auth.updateUser({ password: pw });
    if (error) { setError(error.message); setBusy(false); return; }
    window.location.href = "/mfa";
  }

  return (
    <form className="panel card-center" onSubmit={save}>
      <img src="/logo.png" alt="AD Accounting LLC" />
      <h1 style={{ textAlign: "center" }}>Choose a password</h1>
      <p className="note">At least 12 characters. A short phrase you'll remember works well.</p>
      <label className="field"><span>New password</span><input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
      <label className="field"><span>Type it again</span><input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required /></label>
      {error && <p className="error">{error}</p>}
      <button className="btn primary" disabled={busy} style={{ justifyContent: "center" }}>{busy ? "Saving…" : "Save password"}</button>
    </form>
  );
}
