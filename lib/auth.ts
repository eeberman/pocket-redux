import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;
const COOKIE = "reader_session";
export const MIN_PASSPHRASE = 12;
const refuse = (status: number, error: string) => Response.json({ error }, { status });

const same = (a: string, b: string) => {
  const digest = (s: string) => createHmac("sha256", "compare").update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
};

let cached: { pass: string; value: string } | undefined;
/** The cookie value. scrypt makes it slow to guess the passphrase from a stolen cookie. */
function session(pass: string): string {
  if (cached?.pass !== pass)
    cached = { pass, value: createHmac("sha256", scryptSync(pass, "pocket-redux", 32)).update("session").digest("base64url") };
  return cached.value;
}

/** Gives the cookie to set, or the reason that sign-in failed. */
export function signIn(given: unknown): { cookie: string } | { status: number; error: string } {
  const pass = process.env.READER_PASSPHRASE;
  if (!pass || pass.length < MIN_PASSPHRASE)
    return { status: 503, error: `READER_PASSPHRASE is missing or shorter than ${MIN_PASSPHRASE} characters. Set it, then deploy again.` };
  if (typeof given !== "string" || !same(given, pass)) return { status: 401, error: "That passphrase is not correct." };
  const secure = process.env.VERCEL ? "; Secure" : "";
  return { cookie: `${COOKIE}=${session(pass)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}` };
}

function allowed(req: Request): boolean {
  const pass = process.env.READER_PASSPHRASE;
  // Without a passphrase, only a browser on this same computer gets in.
  if (!pass) return !process.env.VERCEL && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.get("host") ?? "");
  if (pass.length < MIN_PASSPHRASE) return false;
  const cookie = req.headers.get("cookie")?.match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`))?.[1];
  return !!cookie && same(cookie, session(pass));
}

/** Lets a phone shortcut add links, and nothing else. It comes from the passphrase, so a new passphrase ends it. */
export function saveKey(): string | null {
  const pass = process.env.READER_PASSPHRASE;
  return pass && pass.length >= MIN_PASSPHRASE ? createHmac("sha256", session(pass)).update("save only").digest("base64url").slice(0, 32) : null;
}
export function isSaveKey(given: unknown): boolean {
  const key = saveKey();
  return !!key && typeof given === "string" && same(given.trim(), key);
}

/** Another website must not be able to use the library through this browser. */
export function crossSite(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  return !!site && site !== "same-origin" && site !== "none";
}

/** Wraps every API handler that touches the library. */
export function guard<C>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    if (crossSite(req)) return refuse(403, "Cross-site request refused.");
    if (!allowed(req)) return refuse(401, "Sign in first.");
    try {
      return await handler(req, ctx);
    } catch (e) {
      console.error(e);
      return refuse(500, "The app had a problem. Try again.");
    }
  };
}
