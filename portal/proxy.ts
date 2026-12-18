import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC = ["/login", "/auth/callback", "/set-password", "/api/cron/", "/api/return-request"];

// Runs before every page: refreshes the sign-in cookie, sends people who are
// not signed in to /login, and sends people who haven't finished two-step
// sign-in to /mfa.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await sb.auth.getUser();
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC.some((p) => path.startsWith(p));
  const redirect = (to: string) => {
    const r = NextResponse.redirect(new URL(to, request.url));
    response.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  };

  if (!user) return isPublic ? response : redirect("/login");
  if (path.startsWith("/auth/callback") || path.startsWith("/set-password")) return response;

  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  const done = aal?.currentLevel === "aal2";
  if (!done && !path.startsWith("/mfa")) return redirect("/mfa");
  if (done && (path.startsWith("/mfa") || path.startsWith("/login"))) return redirect("/");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|logo.png|manifest.webmanifest|icon-192.png|icon-512.png|icon-maskable-512.png|apple-icon.png).*)"],
};
