import { randomUUID } from "node:crypto";
import { query } from "./db.ts";
import { extract } from "./extract.ts";
import { fetchPage } from "./fetch-page.ts";
import type { Item, ItemWithText, Slip } from "./types.ts";
import { cleanUrl } from "./url.ts";

// Files travel in parts, so that no request is too large for the server or for a later hosted copy.
export const CHUNK = 3 * 1024 * 1024;

const COLUMNS = "id, kind, status, url, title, author, site, excerpt, lang, words, pages, error, position, progress, kept, added_at, opened_at, finished_at, dropped_at";
const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

function toItem(r: Record<string, any>): Item {
  const { added_at, opened_at, finished_at, dropped_at, html: _html, ...rest } = r;
  return { ...rest, addedAt: iso(added_at)!, openedAt: iso(opened_at), finishedAt: iso(finished_at), droppedAt: iso(dropped_at) } as Item;
}

export async function listItems(): Promise<Item[]> {
  return (await query(`select ${COLUMNS} from items where status <> 'uploading' order by added_at desc`)).map(toItem);
}
export async function getItem(id: string): Promise<ItemWithText | null> {
  const [r] = await query(`select ${COLUMNS}, html from items where id = $1`, [id]);
  return r ? { ...toItem(r), html: r.html } : null;
}
export const deleteItem = (id: string) => query("delete from items where id = $1", [id]);

const FIELDS: Record<string, string> = {
  kind: "kind", status: "status", title: "title", author: "author", site: "site", excerpt: "excerpt", lang: "lang",
  words: "words", pages: "pages", error: "error", html: "html", position: "position", progress: "progress",
  openedAt: "opened_at", finishedAt: "finished_at", droppedAt: "dropped_at", kept: "kept",
};
export async function updateItem(id: string, changes: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(changes).filter((k) => k in FIELDS && changes[k] !== undefined);
  if (!keys.length) return;
  const values = keys.map((k) => (k === "position" && changes[k] ? JSON.stringify(changes[k]) : changes[k]));
  await query(`update items set ${keys.map((k, i) => `${FIELDS[k]} = $${i + 2}`).join(", ")} where id = $1`, [id, ...values]);
}

export async function createItem(input: Partial<ItemWithText> & Pick<Item, "kind" | "status" | "title">): Promise<string> {
  const id = randomUUID();
  await query("insert into items (id, kind, status, title) values ($1, $2, $3, $4)", [id, input.kind, input.status, input.title]);
  const { kind: _k, status: _s, title: _t, ...rest } = input;
  await updateItem(id, rest);
  return id;
}

export const putChunk = (id: string, idx: number, bytes: Uint8Array) =>
  query("insert into file_chunks (item_id, idx, bytes) values ($1, $2, $3) on conflict (item_id, idx) do update set bytes = excluded.bytes",
    [id, idx, Buffer.from(bytes)]);
export async function getChunk(id: string, idx: number): Promise<Uint8Array | null> {
  return (await query("select bytes from file_chunks where item_id = $1 and idx = $2", [id, idx]))[0]?.bytes ?? null;
}

export type SaveResult = { item: Item; already: boolean };

/** Saves a link. A link whose text cannot be extracted stays in the list, marked as failed. */
export async function saveLink(input: string): Promise<SaveResult | null> {
  const url = cleanUrl(input);
  if (!url) return null;
  // Insert first: the link is safe even if the site is slow or the request dies.
  const fresh = await query(
    `insert into items (id, kind, status, url, title, site, error) values ($1, 'article', 'failed', $2, $2, $3, 'The text was not collected.')
     on conflict (url) do nothing returning id`,
    [randomUUID(), url, new URL(url).hostname.replace(/^www\./, "")]);
  const id = fresh[0]?.id ?? (await query("update items set added_at = now() where url = $1 returning id", [url]))[0].id;
  const before = (await getItem(id))!;
  if (!fresh.length && before.status === "ready") return { item: before, already: true };
  await collect(id, url);
  const { html: _html, ...item } = (await getItem(id))!;
  return { item, already: false };
}

async function collect(id: string, url: string) {
  try {
    const page = await fetchPage(url);
    if (page.type === "html") {
      const { html, ...meta } = extract(page.html, page.url);
      await updateItem(id, html
        ? { ...meta, html, status: "ready", error: null }
        : { ...meta, status: "failed", error: "The page did not give its text. It can need a sign-in." });
      return;
    }
    await query("delete from file_chunks where item_id = $1", [id]);
    for (let i = 0; i * CHUNK < page.bytes.length; i++) await putChunk(id, i, page.bytes.subarray(i * CHUNK, (i + 1) * CHUNK));
    const name = decodeURIComponent(new URL(page.url).pathname.split("/").pop() || url).replace(/\.(pdf|epub)$/i, "");
    // The reader fills in the page or word count on the first open.
    await updateItem(id, { kind: page.type, title: name, status: "ready", error: null });
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    const network = e instanceof TypeError;
    await updateItem(id, {
      status: "failed",
      error: timeout ? "The site took too long to answer." : network ? "The site could not be reached." : (e as Error).message.slice(0, 200),
    });
  }
}

export async function listSlips(): Promise<Slip[]> {
  const rows = await query("select s.id, s.text, s.created_at, i.title from slips s left join items i on i.id = s.item_id order by s.created_at desc");
  return rows.map((r) => ({ id: r.id, text: r.text, title: r.title, createdAt: iso(r.created_at)! }));
}
export const addSlip = (itemId: string, text: string) =>
  query("insert into slips (id, item_id, text) values ($1, $2, $3)", [randomUUID(), itemId, text]);
export const deleteSlip = (id: string) => query("delete from slips where id = $1", [id]);
