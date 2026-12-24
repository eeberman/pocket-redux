import { setTimeout as sleep } from "node:timers/promises";
import { crossSite, signIn } from "../../../lib/auth.ts";

export async function POST(req: Request) {
  if (crossSite(req)) return Response.json({ error: "Cross-site request refused." }, { status: 403 });
  const body = await req.json().catch(() => null);
  const result = signIn(body?.passphrase);
  if ("cookie" in result) return Response.json({ ok: true }, { headers: { "set-cookie": result.cookie } });
  await sleep(1000); // Slows down guessing.
  return Response.json({ error: result.error }, { status: result.status });
}
