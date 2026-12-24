import { after } from "next/server";
import { guard } from "../../../lib/auth.ts";
import { saveLink } from "../../../lib/items.ts";

// The text comes back in seconds. The browser that takes the stills can work for minutes after that.
export const maxDuration = 300;

export const POST = guard(async (req) => {
  const body = await req.json().catch(() => ({}));
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 300) : undefined;
  const saved = typeof body.url === "string" ? await saveLink(body.url, title, body.again === true) : null;
  if (!saved) return Response.json({ error: "There is no web link in that text." }, { status: 400 });
  const { rest, ...answer } = saved;
  if (rest) after(rest);
  return Response.json(answer);
});
