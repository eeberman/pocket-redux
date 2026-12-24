import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { collectFigures, restoreFigures } from "./figures.ts";
import { addNotes, collectNotes, cutOffNote, mainPart, prepare, showNotes } from "./prepare.ts";
import { countWords, type FileLink } from "./types.ts";

export type Extracted = {
  title: string; author: string | null; site: string | null; excerpt: string | null;
  lang: string | null; html: string | null; words: number; files: FileLink[];
};

/** Below this count, the page most likely gave a sign-in wall or an empty shell. */
export const MIN_WORDS = 60;
/** Above this count, a page is worth reading for itself, and its PDFs are only references. */
const LONG_READ = 400;

const tidy = (s: string | null | undefined, max = 300) => {
  const t = s?.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};

/** "A cheating scandal - ESPN" is a title for a browser tab. */
export function withoutSite(title: string, names: string[]): string {
  const [, main, end] = title.match(/^(.{8,}?)\s+[-–—|·•]\s+([^-–—|·•]{2,40})$/) ?? [];
  const plain = (s: string) => s.toLowerCase().replace(/\.(com|org|net|co|io)$/, "").replace(/[^a-z0-9]/g, "");
  return end && names.some((n) => plain(n) && plain(n) === plain(end)) ? main : title;
}

/** The words of an element, with a space between its parts: <div>2025</div><div>Report</div> is "2025 Report". */
function text(el: Element | null | undefined): string {
  const parts: string[] = [];
  const walk = (n: Node) => { if (n.nodeType === 3) parts.push(n.textContent ?? ""); else n.childNodes.forEach(walk); };
  if (el) walk(el);
  return tidy(parts.join(" "), 1000) ?? "";
}
const isFile = (a: Element) => /\.(pdf|epub)$/i.test(URL.parse(a.getAttribute("href") ?? "")?.pathname ?? "");

/** The PDFs and ebooks that a page offers, named by the words that stand around each link. */
function findFiles(document: Document): FileLink[] {
  const found = new Map<string, string>();
  // Academic pages name their PDF here, even when the address does not end in .pdf.
  const paper = document.querySelector('meta[name="citation_pdf_url"]')?.getAttribute("content");
  if (paper && URL.canParse(paper)) found.set(paper, text(document.querySelector("h1")) || "The full paper");
  for (const a of [...document.querySelectorAll("a[href]")].filter(isFile)) {
    if (a.closest("nav,footer")) continue;
    // "AI eats the world" can be on a page four times. Its row also says "2025 Spring".
    let name = text(a);
    for (let el = a.parentElement; el && [...el.querySelectorAll("a[href]")].filter(isFile).length === 1; el = el.parentElement) {
      const wider = text(el);
      if (wider.length > 110) break;
      if (wider) name = wider;
    }
    const url = a.getAttribute("href")!;
    if (!found.has(url)) found.set(url, name.slice(0, 200) || decodeURIComponent(new URL(url).pathname.split("/").pop()!));
  }
  return [...found].slice(0, 100).map(([url, title]) => ({ url, title }));
}

/** The plain content of a page that is not one long article. */
function pageText(document: Document): { html: string; words: number } | null {
  const main = mainPart(document)?.cloneNode(true) as Element | undefined;
  if (!main) return null;
  main.querySelectorAll("script,style,noscript,template,nav,footer,form,button,iframe,svg").forEach((e) => e.remove());
  return { html: main.innerHTML, words: countWords(main.textContent ?? "") };
}

export function extract(source: string, address: string): Extracted {
  const { document } = parseHTML(/<html[\s>]/i.test(source) ? source : `<!doctype html><html><head></head><body>${source}</body></html>`);
  const host = new URL(address).hostname.replace(/^www\./, "");
  const base = document.querySelector("base[href]")?.getAttribute("href");
  const root = base ? new URL(base, address).href : address;
  const meta = (name: string) => tidy(document.querySelector(`meta[property="${name}"],meta[name="${name}"]`)?.getAttribute("content"));
  const title = meta("og:title") ?? tidy(document.querySelector("title")?.textContent) ?? host;
  const lang = document.documentElement?.getAttribute("lang") || null;
  const site = meta("og:site_name") ?? host;

  const absolute = (el: Element, attr: string) => {
    const v = el.getAttribute(attr);
    if (!v || v.startsWith("#") || v.startsWith("data:")) return;
    try { el.setAttribute(attr, new URL(v, root).href); } catch { el.removeAttribute(attr); }
  };
  document.querySelectorAll("a[href]").forEach((a: Element) => absolute(a, "href"));
  document.querySelectorAll("audio[src],source[src],video[src],iframe[src]").forEach((e: Element) => absolute(e, "src"));
  document.querySelectorAll("img").forEach((img: Element) => {
    // Many sites keep the real picture address in a data attribute until you scroll.
    const lazy = img.getAttribute("data-src") ?? img.getAttribute("data-original") ?? img.getAttribute("data-lazy-src");
    if (lazy) img.setAttribute("src", lazy);
    else if (!img.getAttribute("src")) {
      // Some pictures name their address only in a list of sizes, on themselves or on a <source> beside them.
      const lists = [img, ...(img.closest("picture")?.querySelectorAll("source") ?? [])].map((e) => e.getAttribute("srcset") ?? e.getAttribute("data-srcset"));
      const first = lists.find((l) => l?.trim())?.trim().split(/\s+/)[0].replace(/,$/, "");
      if (first) img.setAttribute("src", first);
    }
    absolute(img, "src");
    // Relative srcset entries would break. The plain src is enough.
    img.removeAttribute("srcset");
  });

  const notes = collectNotes(document as unknown as Document);
  prepare(document as unknown as Document);
  const figures = collectFigures(document as unknown as Document);
  // These two come first, because Readability takes the page apart.
  const files = findFiles(document as unknown as Document);
  const plain = document.querySelector("main,article") || files.length ? pageText(document as unknown as Document) : null;
  const article = new Readability(document as unknown as Document, { charThreshold: 250 }).parse();
  const found = countWords(article?.textContent ?? "");
  const isArticle = found >= MIN_WORDS;
  const body = isArticle ? { html: article!.content ?? "", words: found } : plain && plain.words >= MIN_WORDS ? plain : null;
  if (body && isArticle) {
    const { document: text } = parseHTML(`<!doctype html><html><head></head><body>${body.html}</body></html>`);
    const bylines = text.querySelectorAll("[data-reader-byline]");
    bylines.forEach((b: Element) => b.remove());
    if (restoreFigures(text as unknown as Document, figures) || bylines.length) body.html = text.body.innerHTML;
  }
  return {
    title: withoutSite(tidy(article?.title) ?? title, [tidy(article?.siteName) ?? site, host]),
    author: tidy(article?.byline, 120),
    site: tidy(article?.siteName) ?? site,
    excerpt: tidy(article?.excerpt) ?? meta("description"),
    lang: article?.lang || lang,
    html: body && showNotes(cutOffNote(addNotes(body.html, notes), isArticle ? article!.textContent ?? "" : "")),
    words: body?.words ?? 0,
    files: found >= LONG_READ ? files.filter((f) => f.url === meta("citation_pdf_url")) : files,
  };
}
