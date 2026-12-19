"use client";
import { useEffect, useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

// Two-step sign-in with an authenticator app (Google Authenticator, Microsoft
// Authenticator, Authy, 1Password…). First visit sets it up with a QR code;
// later visits just ask for the 6-digit code.
export default function Mfa() {
  const [factorId, setFactorId] = useState("");
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [uri, setUri] = useState("");
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const sb = browserClient();
      const { data, error } = await sb.auth.mfa.listFactors();
      if (error) { window.location.href = "/login"; return; }
      const verified = data.totp.find((f) => f.status === "verified");
      if (verified) { setFactorId(verified.id); setReady(true); return; }
      // Clear any half-finished setup, then start a new one.
      for (const f of data.all.filter((f) => f.status !== "verified")) await sb.auth.mfa.unenroll({ factorId: f.id });
      const en = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app", issuer: "AD Accounting" });
      if (en.error) { setError(en.error.message); return; }
      setFactorId(en.data.id); setQr(en.data.totp.qr_code); setSecret(en.data.totp.secret); setUri(en.data.totp.uri); setReady(true);
    })();
  }, []);

  async function verify(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const { error } = await browserClient().auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, "") });
    if (error) { setError("That code didn't work. Codes change every 30 seconds; try the current one."); setBusy(false); return; }
    window.location.href = "/";
  }

  async function signOut() { await browserClient().auth.signOut(); window.location.href = "/login"; }

  return (
    <form className="panel card-center" onSubmit={verify}>
      <img src="/logo.png" alt="AD Accounting LLC" />
      <h1 style={{ textAlign: "center" }}>{qr ? "Set up two-step sign-in" : "Enter your code"}</h1>
      {!ready && !error && <p>Loading…</p>}
      {qr && <>
        <p className="note">To protect your financial records, the portal asks for a code from an authenticator app (for example Google Authenticator, Microsoft Authenticator, or the Passwords app on iPhone) each time you sign in.</p>
        <p className="note" style={{ margin: 0 }}><b>On a computer:</b> open the app on your phone, add an account, and scan this code.</p>
        <img className="qr" src={qr} alt="QR code for your authenticator app" width={220} height={220} />
        <p className="note" style={{ margin: 0 }}><b>On this phone:</b> tap the button below to add the portal to your authenticator app, then come back here. If nothing happens, copy the key and paste it into the app as a new account.</p>
        {uri && <a className="btn primary" href={uri} style={{ justifyContent: "center" }}>Open my authenticator app</a>}
        <div className="row" style={{ justifyContent: "center", flexWrap: "wrap" }}>
          <span className="num" style={{ wordBreak: "break-all", userSelect: "all" }}>{secret.replace(/(.{4})/g, "$1 ").trim()}</span>
          <button type="button" className="btn small" onClick={async () => { try { await navigator.clipboard.writeText(secret); setCopied(true); } catch { setCopied(false); } }}>{copied ? "Copied" : "Copy key"}</button>
        </div>
      </>}
      {ready && <label className="field"><span>6-digit code from your app{!qr ? " (codes change every 30 seconds)" : ""}</span>
        <input inputMode="numeric" pattern="[0-9 ]*" autoComplete="one-time-code" name="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} required autoFocus /></label>}
      {error && <p className="error">{error}</p>}
      {ready && <button className="btn primary" disabled={busy} style={{ justifyContent: "center" }}>{busy ? "Checking…" : "Continue"}</button>}
      <button className="btn small" type="button" onClick={signOut} style={{ justifySelf: "center" }}>Sign out</button>
    </form>
  );
}
