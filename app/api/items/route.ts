import { guard } from "../../../lib/auth.ts";
import { createItem, listItems } from "../../../lib/items.ts";

export const GET = guard(async () => Response.json(await listItems(), { headers: { "x-app-version": process.env.NEXT_PUBLIC_VERSION ?? "" } }));

export const POST = guard(async (req) => {
  const b = await req.json().catch(() => ({}));
  if (!["article", "epub", "pdf"].includes(b.kind) || typeof b.title !== "string")
    return Response.json({ error: "The item is not valid." }, { status: 400 });
  const { kind, title, author, site, lang, excerpt, words, pages, parts, html } = b;
  const id = await createItem({ kind, title: title.slice(0, 300) || "Untitled", author, site, lang, excerpt, words, pages, parts, html, status: kind === "article" ? "ready" : "uploading" });
  return Response.json({ id });
});
