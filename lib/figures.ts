/**
 * The safety net for pictures. The extractor judges boxes by their names, and it will always meet a name that it
 * misjudges. So the app remembers every figure and the text around it, and puts back what went missing.
 */
import { mainPart } from "./prepare.ts";

type Figure = { html: string; src: string; before: string[]; after: string[]; caption: boolean };

const BLOCKS = "p,h1,h2,h3,h4,h5,li,blockquote,pre,td,dd";
const key = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").slice(0, 90);
const OUTSIDE = "nav,footer,aside,header nav,button,form,a,[role=navigation]";

export function collectFigures(document: Document): Figure[] {
  const root = mainPart(document);
  if (!root) return [];
  const flow = [...root.querySelectorAll(`figure,img,${BLOCKS}`)];
  const texts = flow.map((el) => (el.matches(BLOCKS) && !el.closest("figure,nav,footer,aside") ? key(el.textContent) : ""));
  const near = (from: number, step: number) => {
    const found: string[] = [];
    for (let i = from + step; i >= 0 && i < flow.length && found.length < 8; i += step) if (texts[i].length >= 12) found.push(texts[i]);
    return found;
  };
  return flow.flatMap((el, i) => {
    const img = el.matches("img") ? el : el.querySelector("img");
    const src = img?.getAttribute("src");
    if (!img || !src || (el === img && el.closest("figure")) || el.parentElement?.closest("figure") || el.closest(OUTSIDE)) return [];
    // A picture outside a figure can be a face or an icon. It must say that it is large.
    if (el === img && !src.startsWith("reader:") && !(Number(img.getAttribute("width")) >= 400)) return [];
    if (el !== img && el.querySelector("pre,table,blockquote")) return [];
    return [{ html: el === img ? `<figure>${el.outerHTML}</figure>` : el.outerHTML, src, before: near(i, -1), after: near(i, 1), caption: !!el.querySelector("figcaption") }];
  });
}

/** `document` holds the extracted text. */
export function restoreFigures(document: Document, figures: Figure[]): number {
  const kept = new Set([...document.querySelectorAll("img")].map((i) => i.getAttribute("src")));
  const missing = figures.filter((f) => !kept.has(f.src));
  if (!missing.length) return 0;
  const places = new Map<string, Element>();
  for (const el of document.body.querySelectorAll(BLOCKS)) { const k = key(el.textContent); if (k.length >= 12 && !places.has(k)) places.set(k, el); }
  const last = new Map<Element, Element>();
  let restored = 0;
  for (const f of missing) {
    if (kept.has(f.src)) continue;
    const at = f.before.map((k) => places.get(k)).find(Boolean), next = f.after.map((k) => places.get(k)).find(Boolean);
    // With no kept text after it, a picture belongs to the end of the page, such as a link to another story.
    if (!next && !(at && f.caption)) continue;
    const box = document.createElement("div");
    box.innerHTML = f.html;
    const figure = box.firstElementChild!;
    const outer = (el: Element) => { while (el.parentElement?.closest("ul,ol,table,blockquote,dl")) el = el.parentElement.closest("ul,ol,table,blockquote,dl")!; return el; };
    if (at) { const spot = outer(at); (last.get(spot) ?? spot).after(figure); last.set(spot, figure); } else outer(next!).before(figure);
    kept.add(f.src);
    restored++;
  }
  return restored;
}
