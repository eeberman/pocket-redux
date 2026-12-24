import { CHUNK, countWords, type Item } from "../types.ts";
import { api, patch, remove, upload } from "./api.ts";
import { openEpub } from "./epub.ts";
import { cleanHtml, plainToHtml, textOf } from "./html.ts";
import { openPdf } from "./pdf.ts";

export const ACCEPT = ".pdf,.epub,.docx,.html,.htm,.md,.markdown,.txt";

type NewItem = Partial<Item> & Pick<Item, "kind" | "title"> & { html?: string };
const create = async (item: NewItem) => (await api<{ id: string }>("items", { method: "POST", json: item })).id;

/** Reads a dropped file, checks that it opens, and stores it. Returns the title. */
export async function addFile(file: File): Promise<string> {
  const ext = file.name.split(".").pop()!.toLowerCase();
  const name = file.name.replace(/\.\w+$/, "");
  if (ext === "pdf" || ext === "epub") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const item = await describe(ext, bytes, name);
    const id = await create({ ...item, parts: Math.ceil(bytes.length / CHUNK) });
    try {
      await upload(id, bytes);
      await patch(id, { status: "ready" });
    } catch (e) {
      await remove(id).catch(() => {});
      throw e;
    }
    return item.title;
  }
  let html: string;
  if (ext === "docx") {
    const mammoth = (await import("mammoth")).default;
    html = (await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() })).value;
  } else if (ext === "md" || ext === "markdown") {
    const { marked } = await import("marked");
    html = await marked.parse(await file.text());
  } else if (ext === "html" || ext === "htm") html = await file.text();
  else if (ext === "txt") html = plainToHtml(await file.text());
  else throw new Error(`“${file.name}” is not a type that this app reads. Use PDF, EPUB, Word (.docx), HTML, Markdown or text.`);
  return addText(html, name);
}

/** A file that came from a link gets its real title and length here. */
export async function describeFile(item: Item, bytes: Uint8Array): Promise<void> {
  if (item.kind === "article") return;
  const { title, author, lang, words, pages } = await describe(item.kind, bytes, item.title);
  // A title that is only the file name in the address gives way to the real one.
  const fromAddress = item.url && decodeURIComponent(item.url).includes(item.title);
  await patch(item.id, { ...(fromAddress ? { title } : {}), author, lang, words, pages });
}

/** The largest words on the first page are the title. */
async function largestWords(doc: Awaited<ReturnType<typeof openPdf>>): Promise<string | null> {
  const { items } = await (await doc.getPage(1)).getTextContent();
  const parts = items.flatMap((i) => ("str" in i && i.str.trim() && Math.abs(i.transform[1]) < 0.01 ? [{ text: i.str.trim(), size: Math.abs(i.transform[3]) }] : []));
  const top = Math.max(0, ...parts.map((p) => p.size));
  const title = parts.filter((p) => p.size > top * 0.95).map((p) => p.text).join(" ").replace(/\s+/g, " ").trim();
  return title.length >= 8 && title.length <= 250 ? title : null;
}

export async function describe(kind: "pdf" | "epub", bytes: Uint8Array, name: string): Promise<NewItem> {
  if (kind === "epub") {
    const book = openEpub(bytes);
    book.dispose();
    return { kind, title: book.title, author: book.author, lang: book.lang, words: countWords(book.text) };
  }
  const doc = await openPdf(bytes);
  try {
    const info = (await doc.getMetadata().catch(() => null))?.info as { Title?: string; Author?: string } | undefined;
    // Many PDFs carry a useless title, such as "Microsoft Word - final2.doc".
    const good = info?.Title?.trim() && !/\.\w{2,4}$|^untitled|^microsoft/i.test(info.Title.trim());
    return { kind, title: good ? info!.Title!.trim() : (await largestWords(doc).catch(() => null)) ?? name, author: info?.Author?.trim() || null, pages: doc.numPages };
  } finally {
    await doc.loadingTask.destroy();
  }
}

export function prepareText(source: string, fallback?: string) {
  const html = cleanHtml(source);
  const text = textOf(html).trim();
  if (!text) throw new Error("There is no text to read in that.");
  const doc = new DOMParser().parseFromString(html, "text/html");
  const heading = doc.querySelector("h1,h2")?.textContent?.replace(/\s+/g, " ").trim();
  const title = heading || fallback || text.split("\n")[0].trim().replace(/^(.{70}\S*)[\s\S]*/, "$1…");
  return { html, words: countWords(text), title };
}
export async function addText(source: string, fallback?: string): Promise<string> {
  const item = prepareText(source, fallback);
  await create({ kind: "article", ...item });
  return item.title;
}
