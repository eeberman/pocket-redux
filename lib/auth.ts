type Handler<C> = (req: Request, ctx: C) => Promise<Response>;
const refuse = (error: string) => Response.json({ error }, { status: 403 });

/**
 * Wraps every API handler. There is no login, so only this computer may use the app:
 * the server listens on 127.0.0.1, and these checks stop other websites in the same browser.
 */
export function guard<C>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.get("host") ?? "")) return refuse("This app only answers on this computer.");
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return refuse("Cross-site request refused.");
    try {
      return await handler(req, ctx);
    } catch (e) {
      console.error(e);
      return Response.json({ error: "The app had a problem. Try again." }, { status: 500 });
    }
  };
}
