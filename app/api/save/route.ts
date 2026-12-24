import { guard } from "../../../lib/auth.ts";
import { saveLink } from "../../../lib/items.ts";

// A slow site can take up to 25 seconds to answer.
export const maxDuration = 60;

export const POST = guard(async (req) => {
  const body = await req.json().catch(() => ({}));
  const saved = typeof body.url === "string" ? await saveLink(body.url, typeof body.title === "string" ? body.title.trim().slice(0, 300) : undefined) : null;
  if (!saved) return Response.json({ error: "There is no web link in that text." }, { status: 400 });
  return Response.json(saved);
});
