import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = () => process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

/** Acts as the signed-in user: row-level security decides what they can read. */
export async function userClient() {
  const store = await cookies();
  return createServerClient(url(), anon(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try { list.forEach(({ name, value, options }) => store.set(name, value, options)); }
        catch { /* called from a server component; the proxy refreshes cookies */ }
      },
    },
  });
}

/** Full access. Only use after checking the caller is an admin. Never send to the browser. */
export function serviceClient() {
  return createPlainClient(url(), process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type Viewer = { id: string; email: string; isAdmin: boolean };

/** The signed-in user who has finished two-step sign-in, or null. */
export async function currentViewer(): Promise<Viewer | null> {
  const sb = await userClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== "aal2") return null;
  const { data: profile } = await sb.from("profiles").select("is_admin").eq("user_id", user.id).maybeSingle();
  return { id: user.id, email: user.email ?? "", isAdmin: !!profile?.is_admin };
}

export async function audit(userId: string | null, clientId: string | null, action: string, detail: Record<string, unknown> = {}) {
  await serviceClient().from("audit_log").insert({ user_id: userId, client_id: clientId, action, detail });
}
