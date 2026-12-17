"use client";
import { useEffect, useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error?: string; info?: string }>({});

  // Invitation and reset emails sent from the Supabase dashboard land on the
  // site's home page with the sign-in in the address (#access_token=...);
  // pass that on to the page that finishes signing in.
  useEffect(() => {
    if (window.location.hash.includes("access_token=") || window.location.hash.includes("error_description="))
      window.location.replace("/auth/callback" + window.location.hash);
  }, []);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg({});
    const { error } = await browserClient().auth.signInWithPassword({ email: email.trim(), password });
    if (error) { setMsg({ error: "That email and password don't match. Try again, or reset your password below." }); setBusy(false); return; }
    window.location.href = "/mfa";
  }

  async function reset() {
    if (!email.trim()) { setMsg({ error: "Type your email address first, then click Forgot password." }); return; }
    await browserClient().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth/callback?next=/set-password` });
    setMsg({ info: "If that email has a portal account, a reset link is on its way." });
  }

  return (
    <form className="panel card-center" onSubmit={signIn}>
      <img src="/logo.png" alt="AD Accounting LLC" />
      <h1 style={{ textAlign: "center" }}>Client portal</h1>
      <label className="field"><span>Email</span>
        <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label className="field"><span>Password</span>
        <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {msg.error && <p className="error">{msg.error}</p>}
      {msg.info && <p className="note">{msg.info}</p>}
      <button className="btn primary" disabled={busy} type="submit" style={{ justifyContent: "center" }}>{busy ? "Signing in…" : "Sign in"}</button>
      <button className="btn small" type="button" onClick={reset} style={{ justifySelf: "center" }}>Forgot password</button>
      <p className="note" style={{ textAlign: "center", margin: 0 }}>Accounts are by invitation from AD Accounting LLC. Questions? Call (606) 303-9091.</p>
    </form>
  );
}
