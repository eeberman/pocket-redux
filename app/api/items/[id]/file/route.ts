import { guard } from "../../../../../lib/auth.ts";
import { getChunk, isId, putChunk } from "../../../../../lib/items.ts";
import { CHUNK } from "../../../../../lib/types.ts";

type Ctx = { params: Promise<{ id: string }> };
const index = (req: Request) => {
  const n = Number(new URL(req.url).searchParams.get("chunk"));
  return Number.isInteger(n) && n >= 0 && n < 100 ? n : null;
};

export const GET = guard<Ctx>(async (req, { params }) => {
  const n = index(req), { id } = await params;
  const bytes = n === null || !isId(id) ? null : await getChunk(id, n);
  // 204 tells the reader that it already has the whole file.
  if (!bytes) return new Response(null, { status: 204 });
  return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/octet-stream", "cache-control": "private, max-age=31536000, immutable" } });
});
export const PUT = guard<Ctx>(async (req, { params }) => {
  const n = index(req), { id } = await params;
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (n === null || !isId(id) || bytes.length > CHUNK) return Response.json({ error: "The file part is not valid." }, { status: 400 });
  await putChunk(id, n, bytes);
  return Response.json({ ok: true });
});
