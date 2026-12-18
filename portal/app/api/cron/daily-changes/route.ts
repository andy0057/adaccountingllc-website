import { sendDailyDigest } from "@/lib/digest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Runs once a day (see vercel.json).
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const out = await sendDailyDigest();
  return Response.json(out, { status: out.error ? 500 : 200 });
}
