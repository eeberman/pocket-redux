import { setTimeout as sleep } from "node:timers/promises";
import { checkPassphrase, COOKIE, passphraseSet, sessionValue } from "../../../lib/auth.ts";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  if (!passphraseSet() || typeof body.passphrase !== "string" || !checkPassphrase(body.passphrase)) {
    await sleep(1000);
    return Response.json({ error: "That passphrase is not correct." }, { status: 401 });
  }
  const secure = new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https" ? "; Secure" : "";
  return Response.json({ ok: true }, {
    headers: { "set-cookie": `${COOKIE}=${sessionValue()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}` },
  });
}
