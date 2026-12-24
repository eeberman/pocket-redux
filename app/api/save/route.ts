import { guard } from "../../../lib/auth.ts";
import { saveLink } from "../../../lib/items.ts";

export const maxDuration = 60;

export const POST = guard(async (req) => {
  const body = await req.json().catch(() => ({}));
  const saved = typeof body.url === "string" ? await saveLink(body.url) : null;
  if (!saved) return Response.json({ error: "There is no web link in that text." }, { status: 400 });
  // `message` is for the phone, which shows it as a notification.
  const { item, already } = saved;
  const message = already ? `Already in your list: ${item.title}` : item.status === "ready" ? `Saved: ${item.title}` : `Link saved, but not its text: ${item.title}`;
  return Response.json({ ...saved, message });
}, { allowSaveToken: true });
