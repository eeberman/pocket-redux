import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { countWords } from "./types.ts";

export type Extracted = {
  title: string; author: string | null; site: string | null; excerpt: string | null;
  lang: string | null; html: string | null; words: number;
};

/** Below this count, the page most likely gave a sign-in wall or an empty shell. */
export const MIN_WORDS = 60;

const tidy = (s: string | null | undefined, max = 300) => {
  const t = s?.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};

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
  document.querySelectorAll("img").forEach((img: Element) => {
    // Many sites keep the real picture address in a data attribute until you scroll.
    const lazy = img.getAttribute("data-src") ?? img.getAttribute("data-original") ?? img.getAttribute("data-lazy-src");
    if (lazy) img.setAttribute("src", lazy);
    absolute(img, "src");
    // Relative srcset entries would break. The plain src is enough.
    img.removeAttribute("srcset");
  });

  const article = new Readability(document as unknown as Document, { charThreshold: 250 }).parse();
  const words = countWords(article?.textContent ?? "");
  return {
    title: tidy(article?.title) ?? title,
    author: tidy(article?.byline, 120),
    site: tidy(article?.siteName) ?? site,
    excerpt: tidy(article?.excerpt) ?? meta("description"),
    lang: article?.lang || lang,
    html: words >= MIN_WORDS ? article!.content ?? null : null,
    words: words >= MIN_WORDS ? words : 0,
  };
}
