import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";

export const COOKIE = "reader_session";
export const MIN_PASSPHRASE = 12;

const same = (a: string, b: string) => {
  const x = createHmac("sha256", "cmp").update(a).digest();
  const y = createHmac("sha256", "cmp").update(b).digest();
  return timingSafeEqual(x, y);
};

let cached: { pass: string; key: Buffer } | undefined;
function sign(purpose: string): string {
  const pass = process.env.READER_PASSPHRASE ?? "";
  // scrypt makes it slow to guess the passphrase from a leaked token.
  if (cached?.pass !== pass) cached = { pass, key: scryptSync(pass, "pocket-redux", 32) };
  return createHmac("sha256", cached!.key).update(purpose).digest("base64url");
}

export const passphraseSet = () => !!process.env.READER_PASSPHRASE;
export const sessionValue = () => sign("session");
/** Lets a phone add links. It cannot read or delete anything. */
export const saveToken = () => sign("save-only");
export const checkPassphrase = (p: string) => same(p, process.env.READER_PASSPHRASE ?? "");

export type Access = "ok" | "login" | "misconfigured";

/** Without a passphrase, only a browser on this same computer gets in. */
export function access(host: string | null, cookie: string | undefined): Access {
  const pass = process.env.READER_PASSPHRASE;
  if (!pass) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host ?? "");
    return local && !process.env.VERCEL ? "ok" : "misconfigured";
  }
  if (pass.length < MIN_PASSPHRASE) return "misconfigured";
  return cookie && same(cookie, sessionValue()) ? "ok" : "login";
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

function sessionCookie(req: Request) {
  return req.headers.get("cookie")?.match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`))?.[1];
}

/** Wraps every API handler. `allowSaveToken` is for the one route that a phone calls. */
export function guard<C>(handler: Handler<C>, opts: { allowSaveToken?: boolean } = {}): Handler<C> {
  return async (req, ctx) => {
    const bearer = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    const byToken = !!(opts.allowSaveToken && bearer && passphraseSet() && same(bearer, saveToken()));
    if (!byToken) {
      // Another website must not be able to change the library through this browser.
      const site = req.headers.get("sec-fetch-site");
      if (req.method !== "GET" && site && site !== "same-origin")
        return Response.json({ error: "Cross-site request refused." }, { status: 403 });
      const a = access(req.headers.get("host"), sessionCookie(req));
      if (a !== "ok")
        return Response.json({ error: a === "login" ? "Sign in first." : "The server needs READER_PASSPHRASE." }, { status: 401 });
    }
    try {
      return await handler(req, ctx);
    } catch (e) {
      console.error(e);
      return Response.json({ error: "The server had a problem. Try again." }, { status: 500 });
    }
  };
}
