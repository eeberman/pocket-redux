import { guard } from "../../../lib/auth.ts";
import { saveLink } from "../../../lib/items.ts";

export const POST = guard(async (req) => {
  const body = await req.json().catch(() => ({}));
  const saved = typeof body.url === "string" ? await saveLink(body.url) : null;
  if (!saved) return Response.json({ error: "There is no web link in that text." }, { status: 400 });
  return Response.json(saved);
});
