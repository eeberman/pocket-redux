import { randomUUID } from "node:crypto";
import { zipSync } from "fflate";
import { extract, type Extracted } from "./extract.ts";
import { canRender, render } from "./render.ts";
import { fetchPage } from "./fetch-page.ts";
import { files } from "./files.ts";
import { Library } from "./library.ts";
import { CHUNK, countWords, isCollecting, type Item, type ItemWithText, type Slip } from "./types.ts";
import { readPost } from "./post.ts";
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
  "position", "progress", "kept", "files", "openedAt", "finishedAt", "droppedAt", "stills", "collecting"] as const;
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

/** `rest` is the slow part: a browser takes stills of what the page draws. Run it after the answer. */
export type SaveResult = { item: Item; already: boolean; rest?: () => Promise<void> };
type Rest = SaveResult["rest"];

/** A name for a page that gave none: ".../ai-college-education.html" is "Ai college education". */
export function nameOf(url: string): string {
  const { pathname, hostname } = new URL(url);
  const words = pathname.split("/").filter((p) => /[a-z]{3,}[-_][a-z]/i.test(p)).pop()?.replace(/\.\w{2,5}$/, "").replace(/[-_]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : `${hostname.replace(/^www\./, "")}${pathname.length > 1 ? pathname : ""}`;
}

/** Saves a link. A link whose text cannot be extracted stays in the list, marked as failed. */
export async function saveLink(input: string, title?: string, again = false): Promise<SaveResult | null> {
  const given = cleanUrl(input);
  if (!given) return null;
  const post = await readPost(given);
  const url = post?.article ?? given;
  // The link goes in first: it is safe even if the site is slow or the request dies.
  const { id, already } = await library.change(({ items }) => {
    const known = items.find((i) => i.url === url);
    if (known && again) return { id: known.id, already: isCollecting(known) };
    if (known) { known.addedAt = now(); return { id: known.id, already: known.status === "ready" || isCollecting(known) }; }
    const item = { ...blank("article", "failed", title || nameOf(url)), url, site: new URL(url).hostname.replace(/^www\./, ""), error: "The text was not collected." };
    items.push(item);
    return { id: item.id, already: false };
  });
  if (post && !post.article && !already) {
    // The post is all there is, so the post is the piece.
    const { html, words } = extract(post.html, given);
    const short = /…\s*(<|&mdash;|—)/.test(post.html) ? "<aside>The post is longer than this. X gives other apps only the start. Open the original page to read the rest.</aside>" : "";
    const text = (html ?? post.html) + short;
    await updateItem(id, { title: title ?? `A post by ${post.author}`, author: post.author, html: text, words: words || countWords(text.replace(/<[^>]+>/g, " ")), status: "ready", error: null });
    return { item: (await find(id))!, already };
  }
  const rest = already ? undefined : await collect(id, url, title);
  return { item: (await find(id))!, already, rest };
}

const NO_TEXT = "The page did not give its text. It can need a sign-in.";

/** Opens the page in a real browser, and keeps the text with a still of every chart and drawing in it. */
async function illustrate(id: string, url: string, source: string, plain: Omit<Extracted, "html"> | null): Promise<void> {
  try {
    const page = await render(url, source);
    const { html, ...meta } = extract(page.html, page.url);
    console.log(`Pictures: ${page.html.match(/<img/g)?.length ?? 0} on the page, ${html?.match(/<img/g)?.length ?? 0} kept`);
    // Some pages cover or remove their text once they run. Then the plain version is the better one.
    if (!html || meta.words < (plain?.words ?? 0) * 0.7) { console.warn(`Kept the plain version of ${new URL(url).hostname}`); return await updateItem(id, { collecting: null }); }
    const used = Object.fromEntries([...page.stills].filter(([n]) => html.includes(`"reader:${n}"`)).map(([n, bytes]) => [String(n), bytes]));
    const pack = Object.keys(used).length ? zipSync(used, { level: 0 }) : new Uint8Array();
    const parts = Math.ceil(pack.length / CHUNK), before = await find(id);
    if (!before) return;
    for (let n = 0; n < parts; n++) await putChunk(id, n, pack.subarray(n * CHUNK, (n + 1) * CHUNK));
    // New pictures move the text a little, so the place moves in proportion.
    const position = before.position && before.words ? { ...before.position, o: Math.round((before.position.o * meta.words) / before.words) } : before.position;
    // A running page can change its own title and author, so the first ones count.
    await updateItem(id, { ...meta, ...(plain && { title: plain.title, author: plain.author, site: plain.site, excerpt: plain.excerpt }), html, parts, stills: parts ? randomUUID() : null, position, status: "ready", error: null, collecting: null });
    await files.remove(Array.from({ length: Math.max(0, before.parts - parts) }, (_, n) => partPath(id, parts + n)));
  } catch (e) {
    console.error(`No stills from ${new URL(url).hostname}: ${(e as Error).message.split("\n")[0]}`);
    await updateItem(id, { collecting: null });
  }
}

async function collect(id: string, url: string, given?: string): Promise<Rest> {
  try {
    const page = await fetchPage(url);
    if (page.type === "html") {
      const { html, ...meta } = extract(page.html, page.url);
      // A page that only leads to one file is that file.
      if (!html && meta.files.length === 1 && !given) return await collect(id, meta.files[0].url, meta.files[0].title);
      const rest: Rest = canRender() ? () => illustrate(id, page.url, page.html, html ? meta : null) : undefined;
      const collecting = rest ? now() : null;
      // A piece that you already have keeps its text and pictures until the new ones are complete.
      const had = rest && (await find(id))?.status === "ready";
      await updateItem(id, had ? { collecting } : html
        ? { ...meta, html, status: "ready", error: null, collecting }
        : { ...meta, status: "failed", error: meta.files.length ? "This page has files but almost no text." : NO_TEXT, collecting });
      return rest;
    }
    const parts = Math.ceil(page.bytes.length / CHUNK);
    for (let n = 0; n < parts; n++) await putChunk(id, n, page.bytes.subarray(n * CHUNK, (n + 1) * CHUNK));
    const name = decodeURIComponent(new URL(page.url).pathname.split("/").pop() || url).replace(/\.(pdf|epub)$/i, "");
    // The reader fills in the page or word count on the first open.
    await updateItem(id, { kind: page.type, title: given || name, parts, status: "ready", error: null });
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    const network = e instanceof TypeError;
    if ((await find(id))?.status === "ready") throw e;
    await updateItem(id, {
      status: "failed", collecting: null,
      error: timeout ? "The site took too long to answer." : network ? "The site could not be reached." : (e as Error).message.slice(0, 200),
    });
  }
}
