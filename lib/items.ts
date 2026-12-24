import { randomUUID } from "node:crypto";
import { extract } from "./extract.ts";
import { fetchPage } from "./fetch-page.ts";
import { files } from "./files.ts";
import { Library } from "./library.ts";
import { CHUNK, type Item, type ItemWithText, type Slip } from "./types.ts";
import { cleanUrl } from "./url.ts";

const library = new Library(files);
const now = () => new Date().toISOString();

export const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
const textPath = (id: string) => `items/${id}/text.html`;
const partPath = (id: string, n: number) => `items/${id}/${n}`;
const paths = (i: Item) => [textPath(i.id), ...Array.from({ length: i.parts }, (_, n) => partPath(i.id, n))];
const putText = (id: string, html: string) => files.write(textPath(id), new TextEncoder().encode(html));

export async function listItems(): Promise<Item[]> {
  return (await library.read()).items.filter((i) => i.status !== "uploading").sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}
const find = async (id: string) => (await library.read()).items.find((i) => i.id === id) ?? null;
export async function getItem(id: string): Promise<ItemWithText | null> {
  const item = await find(id);
  if (!item) return null;
  const text = item.kind === "article" && item.status === "ready" ? await files.read(textPath(id)) : null;
  return { ...item, html: text && new TextDecoder().decode(text.bytes) };
}

const FIELDS = ["kind", "status", "title", "author", "site", "excerpt", "lang", "words", "pages", "parts", "error",
  "position", "progress", "kept", "files", "openedAt", "finishedAt", "droppedAt"] as const;
type Changes = Partial<ItemWithText>;
function apply(item: Item, changes: Changes) {
  for (const f of FIELDS) if (changes[f] !== undefined) Object.assign(item, { [f]: changes[f] });
}
export async function updateItem(id: string, changes: Changes): Promise<void> {
  if (typeof changes.html === "string") await putText(id, changes.html);
  await library.change(({ items }) => { const i = items.find((x) => x.id === id); if (i) apply(i, changes); });
}

const blank = (kind: Item["kind"], status: Item["status"], title: string): Item => ({
  id: randomUUID(), kind, status, url: null, title, author: null, site: null, excerpt: null, lang: null, words: 0, pages: 0, parts: 0,
  error: null, position: null, progress: 0, kept: null, addedAt: now(), openedAt: null, finishedAt: null, droppedAt: null,
});
export async function createItem(input: Changes & Pick<Item, "kind" | "status" | "title">): Promise<string> {
  const item = blank(input.kind, input.status, input.title);
  apply(item, input);
  if (typeof input.html === "string") await putText(item.id, input.html);
  await library.change(({ items }) => { items.push(item); });
  return item.id;
}
export async function deleteItem(id: string): Promise<void> {
  // The list goes first: a failure after it leaves a stray file, not a broken entry.
  const gone = await library.change(({ items }) => {
    const at = items.findIndex((i) => i.id === id);
    return at < 0 ? null : items.splice(at, 1)[0];
  });
  if (gone) await files.remove(paths(gone));
}

export const putChunk = (id: string, n: number, bytes: Uint8Array) => files.write(partPath(id, n), bytes);
export const getChunk = async (id: string, n: number) => (await files.read(partPath(id, n)))?.bytes ?? null;

export async function listSlips(): Promise<Slip[]> {
  const { items, slips } = await library.read();
  return slips.map(({ itemId, ...s }) => ({ ...s, title: items.find((i) => i.id === itemId)?.title ?? null })).reverse();
}
export const addSlip = (itemId: string, text: string) =>
  library.change(({ slips }) => { slips.push({ id: randomUUID(), itemId, text, createdAt: now() }); });
export const deleteSlip = (id: string) =>
  library.change((index) => { index.slips = index.slips.filter((s) => s.id !== id); });

export type SaveResult = { item: Item; already: boolean };

/** Saves a link. A link whose text cannot be extracted stays in the list, marked as failed. */
export async function saveLink(input: string, title?: string): Promise<SaveResult | null> {
  const url = cleanUrl(input);
  if (!url) return null;
  // The link goes in first: it is safe even if the site is slow or the request dies.
  const { id, already } = await library.change(({ items }) => {
    const known = items.find((i) => i.url === url);
    if (known) { known.addedAt = now(); return { id: known.id, already: known.status === "ready" }; }
    const item = { ...blank("article", "failed", title || url), url, site: new URL(url).hostname.replace(/^www\./, ""), error: "The text was not collected." };
    items.push(item);
    return { id: item.id, already: false };
  });
  if (!already) await collect(id, url, title);
  return { item: (await find(id))!, already };
}

async function collect(id: string, url: string, given?: string) {
  try {
    const page = await fetchPage(url);
    if (page.type === "html") {
      const { html, ...meta } = extract(page.html, page.url);
      // A page that only leads to one file is that file.
      if (!html && meta.files.length === 1 && !given) return await collect(id, meta.files[0].url, meta.files[0].title);
      await updateItem(id, html
        ? { ...meta, html, status: "ready", error: null }
        : { ...meta, status: "failed", error: meta.files.length ? "This page has files but almost no text." : "The page did not give its text. It can need a sign-in." });
      return;
    }
    const parts = Math.ceil(page.bytes.length / CHUNK);
    for (let n = 0; n < parts; n++) await putChunk(id, n, page.bytes.subarray(n * CHUNK, (n + 1) * CHUNK));
    const name = decodeURIComponent(new URL(page.url).pathname.split("/").pop() || url).replace(/\.(pdf|epub)$/i, "");
    // The reader fills in the page or word count on the first open.
    await updateItem(id, { kind: page.type, title: given || name, parts, status: "ready", error: null });
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    const network = e instanceof TypeError;
    await updateItem(id, {
      status: "failed",
      error: timeout ? "The site took too long to answer." : network ? "The site could not be reached." : (e as Error).message.slice(0, 200),
    });
  }
}
