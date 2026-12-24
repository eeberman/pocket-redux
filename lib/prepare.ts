/**
 * Gets a page ready for the extractor.
 *
 * Readability scores blocks by their class names and removes blocks it does not trust. On modern pages
 * that removes real content: section headings, groups of pictures, recordings and charts. These steps put
 * that content in a form it keeps. What the reader cannot show gets a mark, so nothing goes missing silently.
 */

/** The part of the page that holds the story. An advertisement can be an "article" too, so the longest one counts. */
export function mainPart(document: Document): Element | null {
  const main = document.querySelector("main");
  if (main?.textContent?.trim()) return main;
  const size = (e: Element) => e.textContent?.length ?? 0;
  return [...document.querySelectorAll("article")].sort((a, b) => size(b) - size(a))[0] ?? document.body;
}

const clean = (s: string | null | undefined) => s?.replace(/\s+/g, " ").trim() ?? "";
const parts = (el: Element) => el.querySelectorAll("*").length;
/** An icon has a few shapes. A chart has many. */
const CHART_PARTS = 14;

const NOTES = {
  chart: "A chart is here, but this app could not keep it. Open the original page to see it.",
  drawing: "An interactive drawing is here, but this app could not keep it. Open the original page to use it.",
  video: "A video is here, but this app could not keep it. Open the original page to watch it.",
} as const;
type Lost = keyof typeof NOTES;
const mark = (what: Lost) => `[[reader:${what}]]`;

/** Turns the marks into boxed notes. Runs after the extractor, which would remove the boxes. */
export const showNotes = (html: string) =>
  html.replace(/<p[^>]*>\s*\[\[reader:(\w+)\]\]\s*<\/p>|\[\[reader:(\w+)\]\]/g, (_, a, b) => `<aside>${NOTES[(a ?? b) as Lost]}</aside>`);

export function prepare(document: Document): void {
  const root = mainPart(document);
  if (!root) return;
  const make = (tag: string, text = "") => { const el = document.createElement(tag); el.textContent = text; return el; };

  // Utility names such as "scroll-mt-4" or "overflow-hidden" describe layout. The extractor reads "scroll" and
  // "hidden" as junk. A page built with such names has no names with meaning, so they all go.
  const named = [...root.querySelectorAll("[class]")];
  const utility = (n: string) => /[:()[\]]/.test(n) || /^-?(scroll|overflow|m[trblxy]?|p[trblxy]?|gap|grid|col|flex|w|h|text|bg)-[\w./-]+$/.test(n);
  const names = (el: Element) => (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
  const all = named.flatMap(names);
  const utilityPage = all.filter(utility).length > all.length * 0.4;
  for (const el of named) el.setAttribute("class", utilityPage ? "" : names(el).filter((n) => !utility(n)).join(" "));

  // A heading alone in its boxes takes their place, and their address for links.
  for (const h of root.querySelectorAll("h2,h3,h4,h5,h6")) {
    const text = clean(h.textContent);
    if (!text || h.closest("nav,footer,aside")) continue;
    let box: Element = h;
    while (box.parentElement && box.parentElement !== root && clean(box.parentElement.textContent) === text && !box.parentElement.querySelector("img")) box = box.parentElement;
    const id = h.id || [...(box === h ? [] : [box, ...box.querySelectorAll("[id]")])].map((e) => e.id).find(Boolean);
    h.removeAttribute("class");
    if (id) h.id = id;
    if (box !== h) box.replaceWith(h);
  }

  // A slide show marks every slide but one as hidden. On paper, all of them count.
  for (const el of root.querySelectorAll('[aria-hidden="true"]'))
    if ([...(el.parentElement?.children ?? [])].some((e) => e.getAttribute("aria-hidden") === "false")) el.removeAttribute("aria-hidden");
  // Tabs and switches that nobody can press here.
  root.querySelectorAll('label,[role="tabpanel"][inert]').forEach((e) => { if (clean(e.textContent).length < 40) e.remove(); });

  // "Dec 17 | 20:58": the hidden "|" is all that keeps the two apart.
  for (const s of root.querySelectorAll('span[aria-hidden="true"]'))
    if (!s.children.length && /^\s*[^\p{L}\p{N}\s]\s*$/u.test(s.textContent ?? "")) s.replaceWith(document.createTextNode(s.textContent!));

  for (const a of root.querySelectorAll("audio")) {
    const src = a.getAttribute("src") ?? a.querySelector("source")?.getAttribute("src");
    if (!src) continue;
    const link = make("a", "▶ Play the recording");
    link.setAttribute("href", src);
    const p = make("p");
    p.append(link);
    // The page's own play button and its label mean nothing here.
    let box: Element = a;
    while (box.parentElement && box.parentElement !== root && clean(box.parentElement.textContent).length < 12) box = box.parentElement;
    box.replaceWith(p);
  }

  // Charts come before other parts: a chart is often a figure that also holds menus and labels.
  for (const f of root.querySelectorAll("figure,d-figure")) {
    if (f.querySelector("img,pre,blockquote,audio")) continue;
    // Some charts are built from page elements. A name for screen readers and a menu of its own give them away.
    const built = f.hasAttribute("aria-label") && f.querySelector("button");
    // Text that can be read beats a note: a figure that is mostly a table stays a table.
    const table = clean([...f.querySelectorAll("table")].map((t) => t.textContent).join(" ")).length;
    if (table && (!built || table > clean(f.textContent).length * 0.6)) continue;
    const drawn = built || f.querySelector("canvas") || [...f.querySelectorAll("svg")].some((s) => parts(s) > CHART_PARTS && !s.closest("button"));
    const caption = f.querySelector("figcaption");
    const empty = !drawn && caption && clean(f.textContent) === clean(caption.textContent);
    if (!drawn && !empty && !f.querySelector("video")) continue;
    const label = clean(f.getAttribute("aria-label")) || (drawn ? clean(caption?.querySelector("p,h1,h2,h3,h4,h5,h6")?.textContent) : "") || clean(caption?.textContent);
    const box = make("figure");
    box.append(make("p", mark(f.querySelector("video") ? "video" : drawn ? "chart" : "drawing")));
    if (label) box.append(make("figcaption", label));
    f.replaceWith(box);
  }
  for (const v of root.querySelectorAll("video:not([aria-hidden=true]),iframe[src]")) {
    const src = v.getAttribute("src") ?? "";
    const what = v.tagName.toLowerCase() === "video" || /youtube|youtu\.be|vimeo/.test(src) ? "video" : /datawrapper|flourish|infogram|observablehq|tableau|docs\.google\.com\/presentation/.test(src) ? "chart" : null;
    if (what) v.replaceWith(make("p", mark(what)));
  }

  // The author, the date and the author's life story stand above many texts. The first page already names the author.
  // The extractor still needs these blocks to find that name, so they get a mark and go afterwards.
  for (const el of root.querySelectorAll("[class]")) {
    if (!/(^|[\s_-])(byline|author-?(bio|info|overlay|details)|article-?meta|post-?meta|entry-?meta)([\s_-]|$)/i.test(el.getAttribute("class")!)) continue;
    if (clean(el.textContent).length < 900 && !el.querySelector("h1,h2,h3,figure")) el.setAttribute("data-reader-byline", "");
  }

  // News sites put photos in side boxes. A box with only a photo and its caption is a figure.
  for (const side of root.querySelectorAll("aside")) {
    const imgs = [...side.querySelectorAll("img[src]")], words = clean(side.textContent);
    if (!imgs.length || words.length > 500 || side.querySelector("a[href] img,ul,ol,form,h1,h2,h3") || side.closest("nav,footer")) continue;
    const figure = make("figure");
    figure.append(...imgs);
    if (words) figure.append(make("figcaption", words));
    side.replaceWith(figure);
  }

  // A row of pictures without words looks like an advert to the extractor. One figure holds them together.
  const groups = new Set<Element>();
  for (const img of root.querySelectorAll("img")) {
    if (img.closest("figure,nav,footer,aside,a")) continue;
    let box: Element = img;
    while (box.parentElement && box.parentElement !== root && !clean(box.parentElement.textContent)) box = box.parentElement;
    if (box !== img && box.querySelectorAll("img").length > 1) groups.add(box);
  }
  for (const box of groups) {
    const figure = make("figure"), seen = new Set<string>();
    for (const img of box.querySelectorAll("img")) {
      const src = img.getAttribute("src") ?? "";
      if (src && !seen.has(src)) { seen.add(src); figure.append(img); }
    }
    box.replaceWith(figure);
  }
}

type Notes = Map<string, string>;
/** Footnotes often live outside the article, so the extractor loses them. This remembers what the "#" links point to. */
export function collectNotes(document: Document): Notes {
  const notes: Notes = new Map();
  for (const a of document.querySelectorAll('a[href^="#"]')) {
    const id = decodeURIComponent(a.getAttribute("href")!.slice(1));
    if (!id || notes.has(id) || a.closest("nav")) continue;
    let target: Element | null = document.getElementById(id);
    // Some sites put the address on the number, next to the note.
    if (target && clean(target.textContent).length < 20) target = target.parentElement;
    const size = clean(target?.textContent).length;
    if (target && !/^H[1-6]$/i.test(target.tagName) && size >= 20 && size < 2000 && !target.contains(a)) notes.set(id, target.innerHTML);
  }
  return notes;
}
/** Adds the notes that the text refers to but no longer has. */
export function addNotes(html: string, notes: Notes): string {
  const wanted = [...notes].filter(([id]) => html.includes(`href="#${id}"`) && !html.includes(`id="${id}"`));
  if (!wanted.length) return html;
  return `${html}<h2>Notes</h2>${wanted.map(([id, note]) => `<div id="${id}">${note.replace(/<(script|style|svg|button)[\s\S]*?<\/\1>/gi, "")}</div>`).join("")}`;
}

/** Says so when the site keeps the rest of the text for people who sign in or pay. */
export function cutOffNote(html: string, text: string): string {
  const cut = /(subscribe|sign in|sign up|log in|upgrade|register)[^.]{0,60}(continue|keep|finish) reading|\bthis post is for (paid|paying) subscribers\b/i.test(clean(text).slice(-500));
  return cut ? `${html}<aside>The free text ends here. The site keeps the rest for people who subscribe or sign in. You can copy the full text there and paste it into this app.</aside>` : html;
}
