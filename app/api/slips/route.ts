import { guard } from "../../../lib/auth.ts";
import { addSlip, deleteSlip, isId, listSlips } from "../../../lib/items.ts";

export const GET = guard(async () => Response.json(await listSlips()));
export const POST = guard(async (req) => {
  const { itemId, text } = await req.json();
  if (!isId(itemId) || typeof text !== "string" || !text.trim()) return Response.json({ error: "The slip is empty." }, { status: 400 });
  await addSlip(itemId, text.trim().slice(0, 200));
  return Response.json({ ok: true });
});
export const DELETE = guard(async (req) => {
  await deleteSlip(new URL(req.url).searchParams.get("id") ?? "");
  return Response.json({ ok: true });
});
