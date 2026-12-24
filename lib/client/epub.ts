import { strFromU8, unzipSync } from "fflate";
import { cleanHtml } from "./html.ts";

export type Section = { title: string; html: string; path: string; chars: number };
export type Epub = { title: string; author: string | null; lang: string | null; sections: Section[]; text: string; dispose(): void };

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", avif: "image/avif" };
const XLINK = "http://www.w3.org/1999/xlink";

/** Resolves an address inside the ebook: ("OEBPS/text/a.xhtml", "../img/b.png") → "OEBPS/img/b.png". */
export function resolvePath(from: string, href: string): { path: string; hash: string } {
  const u = new URL(href, `http://book/${from.split("/").map(encodeURIComponent).join("/")}`);
  return { path: decodeURIComponent(u.pathname.slice(1)), hash: decodeURIComponent(u.hash.slice(1)) };
}

export function openEpub(bytes: Uint8Array): Epub {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes); } catch { throw new Error("This ebook file is damaged."); }
  const read = (path: string) => (files[path] ? strFromU8(files[path]) : null);
  const xml = (text: string) => new DOMParser().parseFromString(text, "application/xml");
  const all = (root: Document | Element, name: string) => [...root.getElementsByTagNameNS("*", name)];

  // Font scrambling is harmless. Any other encryption is a copy lock.
  const locks = read("META-INF/encryption.xml");
  if (locks && all(xml(locks), "EncryptionMethod").some((m) => !/obfuscation|RC$/i.test(m.getAttribute("Algorithm") ?? "")))
    throw new Error("This ebook has a copy lock (DRM), so it cannot be opened here.");

  const container = read("META-INF/container.xml");
  const opfPath = container && all(xml(container), "rootfile")[0]?.getAttribute("full-path");
  const opfText = opfPath && read(opfPath);
  if (!opfPath || !opfText) throw new Error("This file is not a complete EPUB ebook.");
  const opf = xml(opfText);
  const meta = (n: string) => all(opf, n)[0]?.textContent?.trim() || null;

  const manifest = new Map(all(opf, "item").map((i) => [i.getAttribute("id"), {
    path: resolvePath(opfPath, i.getAttribute("href") ?? "").path,
    type: i.getAttribute("media-type") ?? "",
    props: i.getAttribute("properties") ?? "",
  }]));
  const spine = all(opf, "itemref").filter((r) => r.getAttribute("linear") !== "no")
    .map((r) => manifest.get(r.getAttribute("idref"))).filter((i) => i && files[i.path] && /html/.test(i.type)) as { path: string }[];

  const names = new Map<string, string>();
  const name = (from: string, href: string | null, label: string | null | undefined) => {
    if (!href || !label?.trim()) return;
    const { path } = resolvePath(from, href);
    if (!names.has(path)) names.set(path, label.replace(/\s+/g, " ").trim());
  };
  const nav = [...manifest.values()].find((i) => /\bnav\b/.test(i.props));
  const ncx = [...manifest.values()].find((i) => /ncx/.test(i.type));
  if (nav && read(nav.path)) all(xml(read(nav.path)!), "a").forEach((a) => name(nav.path, a.getAttribute("href"), a.textContent));
  if (!names.size && ncx && read(ncx.path))
    all(xml(read(ncx.path)!), "navPoint").forEach((n) => name(ncx.path, all(n, "content")[0]?.getAttribute("src"), all(n, "text")[0]?.textContent));

  const blobs = new Map<string, string>();
  const blob = (path: string) => {
    if (!blobs.has(path) && files[path])
      blobs.set(path, URL.createObjectURL(new Blob([new Uint8Array(files[path])], { type: MIME[path.split(".").pop()!.toLowerCase()] ?? "" })));
    return blobs.get(path);
  };

  const sections: Section[] = [];
  const texts: string[] = [];
  for (const { path } of spine) {
    const source = read(path)!;
    let doc = new DOMParser().parseFromString(source, "application/xhtml+xml");
    if (doc.getElementsByTagName("parsererror").length) doc = new DOMParser().parseFromString(source, "text/html");
    const body = all(doc, "body")[0];
    if (!body) continue;
    // Covers are often an SVG that holds one picture. Keep only the picture.
    for (const svg of all(body, "svg")) {
      const image = all(svg, "image")[0];
      const href = image?.getAttributeNS(XLINK, "href") ?? image?.getAttribute("href");
      if (!href) continue;
      const img = doc.createElementNS("http://www.w3.org/1999/xhtml", "img");
      img.setAttribute("src", href);
      svg.replaceWith(img);
    }
    for (const img of all(body, "img")) {
      const url = blob(resolvePath(path, img.getAttribute("src") ?? "").path);
      if (url) img.setAttribute("src", url); else img.remove();
    }
    for (const a of all(body, "a")) {
      const href = a.getAttribute("href");
      if (!href || /^[a-z]+:/i.test(href)) continue;
      const to = resolvePath(path, href);
      a.setAttribute("href", `epub:${encodeURIComponent(to.path)}#${encodeURIComponent(to.hash)}`);
    }
    // An id on <body> is a common link target. Its children are all that we keep.
    const id = body.getAttribute("id");
    const html = cleanHtml((id ? `<span id="${id.replace(/["&<]/g, "")}"></span>` : "") + body.innerHTML);
    const text = body.textContent ?? "";
    if (!text.trim() && !/<img/i.test(html)) continue;
    sections.push({ title: names.get(path) ?? "", html, path, chars: text.length });
    texts.push(text);
  }
  if (!sections.length) throw new Error("This ebook has no text that can be shown.");
  return {
    title: meta("title") ?? "Untitled ebook", author: meta("creator"), lang: meta("language"), sections,
    text: texts.join(" "), dispose: () => blobs.forEach((u) => URL.revokeObjectURL(u)),
  };
}
