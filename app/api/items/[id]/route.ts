import { guard } from "../../../../lib/auth.ts";
import { deleteItem, getItem, updateItem } from "../../../../lib/items.ts";

type Ctx = { params: Promise<{ id: string }> };

export const GET = guard<Ctx>(async (_req, { params }) => {
  const item = await getItem((await params).id);
  return item ? Response.json(item) : Response.json({ error: "This item is not in your list." }, { status: 404 });
});
export const PATCH = guard<Ctx>(async (req, { params }) => {
  await updateItem((await params).id, await req.json());
  return Response.json({ ok: true });
});
export const DELETE = guard<Ctx>(async (_req, { params }) => {
  await deleteItem((await params).id);
  return Response.json({ ok: true });
});
