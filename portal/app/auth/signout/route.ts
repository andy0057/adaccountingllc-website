import { userClient, currentViewer, audit } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const viewer = await currentViewer();
  if (viewer) await audit(viewer.id, null, "signout");
  await (await userClient()).auth.signOut();
  return Response.redirect(new URL("/login", req.url), 303);
}
