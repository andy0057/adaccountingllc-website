"use client";
import { useEffect, useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

// Where invitation and password-reset emails land. Signs the person in from
// the link, then sends them on to choose a password.
export default function Callback() {
  const [error, setError] = useState("");
  useEffect(() => {
    (async () => {
      const sb = browserClient();
      const q = new URLSearchParams(window.location.search);
      const h = new URLSearchParams(window.location.hash.slice(1));
      const next = q.get("next") || "/set-password";
      let failed = false;
      if (q.get("code")) failed = !!(await sb.auth.exchangeCodeForSession(q.get("code")!)).error;
      else if (q.get("token_hash") && q.get("type"))
        failed = !!(await sb.auth.verifyOtp({ token_hash: q.get("token_hash")!, type: q.get("type") as "invite" | "recovery" | "email" })).error;
      else if (h.get("access_token") && h.get("refresh_token"))
        failed = !!(await sb.auth.setSession({ access_token: h.get("access_token")!, refresh_token: h.get("refresh_token")! })).error;
      else failed = true;
      if (h.get("error_description")) failed = true;
      if (failed) { setError("This link has expired or was already used. Ask AD Accounting for a new invitation, or use Forgot password on the sign-in page."); return; }
      window.location.replace(next.startsWith("/") ? next : "/set-password");
    })();
  }, []);
  return (
    <div className="panel card-center">
      <img src="/logo.png" alt="AD Accounting LLC" />
      {error ? <><p className="error">{error}</p><a className="btn" href="/login">Go to sign in</a></> : <p>Signing you in…</p>}
    </div>
  );
}
