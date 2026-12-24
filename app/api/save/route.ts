import { after } from "next/server";
import { guard, isSaveKey } from "../../../lib/auth.ts";
import { saveLink } from "../../../lib/items.ts";

// The text comes back in seconds. The browser that takes the stills can work for minutes after that.
export const maxDuration = 300;

type Body = { url?: unknown; title?: unknown; again?: unknown; key?: unknown };
const NO_LINK = "There is no web link in that text.";

async function save(body: Body) {
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 300) || undefined : undefined;
  const saved = typeof body.url === "string" ? await saveLink(body.url, title, body.again === true) : null;
  if (!saved) return null;
  const { rest, ...answer } = saved;
  if (rest) after(rest);
  return answer;
}

/** The app itself. It has the sign-in cookie. */
const fromApp = guard(async (req) => {
  const answer = await save(await req.json().catch(() => ({})));
  return answer ? Response.json(answer) : Response.json({ error: NO_LINK }, { status: 400 });
});

/** A phone shortcut has the save key in place of the cookie, and shows the answer as it is. So the answer is one plain sentence. */
export async function POST(req: Request) {
  const body = (await req.clone().json().catch(() => null)) as Body | null;
  if (body?.key === undefined) return fromApp(req, undefined);
  const say = (text: string, status = 200) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
  if (!isSaveKey(body.key)) return say("The key in this shortcut is not correct. Copy it again from the app.", 401);
  try {
    const answer = await save({ url: body.url, title: body.title });
    if (!answer) return say(NO_LINK, 400);
    const { item, already } = answer;
    if (item.status === "failed" && !item.collecting) return say(`The link is in your list, but its text did not come through: ${item.error}`);
    return say(already ? `Already in your list: ${item.title}` : `Saved: ${item.title}`);
  } catch (e) {
    console.error(e);
    return say("The app had a problem. Try again.", 500);
  }
}
