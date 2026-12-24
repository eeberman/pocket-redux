/**
 * These functions run inside the saved page, in the browser on the server.
 * Each one must stand alone: it cannot use anything from outside its own body.
 */

export type Unit = { n: number; label: string; kind: "chart" | "drawing" | "video" | "embed"; moves: boolean };

/** Lets the server stop and start the page's animations. Thirty of them at once leave no time for the pictures. */
export function addFreezer(): void {
  const next = window.requestAnimationFrame.bind(window);
  let frozen = false, held: FrameRequestCallback[] = [];
  window.requestAnimationFrame = (job) => (frozen ? held.push(job) : next(job));
  Object.assign(window, { readerFreeze(on: boolean) { frozen = on; if (!on) { const jobs = held; held = []; jobs.forEach((j) => next(j)); } } });
}

/** Remembers which stories are here at the start. Some sites add the next story when the reader comes near the end. */
export function markStories(): void {
  document.querySelectorAll("article").forEach((a) => a.setAttribute("data-reader-first", ""));
}

/** Finds every visual that is more than a plain picture, and marks the box that holds all of it. */
export function markVisuals(): Unit[] {
  const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const all = (sel: string, el: ParentNode = document) => [...el.querySelectorAll<HTMLElement>(sel)];
  const size = (el: Element) => el.getBoundingClientRect();
  const words = clean(document.body.innerText).length;

  const first = all("article[data-reader-first]");
  // Some pages build themselves anew, and then the mark is gone. In that case nothing is safe to remove.
  if (first.some((a) => clean(a.innerText).split(" ").length > 100))
    for (const a of all("article:not([data-reader-first])")) if (!first.some((f) => f.contains(a) || a.contains(f))) a.remove();

  // Reaction buttons, share icons and author thumbnails. A small picture inside a sentence can be a symbol, so it stays.
  for (const img of all("img") as HTMLImageElement[]) {
    if (!img.complete || img.naturalWidth < 2) continue;
    const box = img.getBoundingClientRect();
    // A picture in a closed popup has no size on the page, so its own size counts.
    const size = Math.max(box.width, box.height) || Math.max(img.naturalWidth, img.naturalHeight) / 2;
    if (size > 48) continue;
    // From 32 up it is too large for a symbol, so a list item with a name beside it does not save it.
    const sentence = img.closest(size < 32 ? "p,li,td,th,dd,h1,h2,h3,h4,figure,blockquote" : "p,td,th,figure,blockquote");
    if (clean(sentence?.textContent).length < 25) img.remove();
  }

  // Cookie banners, sign-up boxes and bars that follow the reader.
  for (const el of all("body *")) {
    const pos = getComputedStyle(el).position;
    if (pos === "fixed" && clean(el.innerText).length < words * 0.3 && !el.querySelector("article,main")) el.remove();
    else if (pos === "sticky" && (["HEADER", "NAV"].includes(el.tagName) || el.querySelector("nav") || size(el).height < 140)) el.style.position = "static";
  }
  document.documentElement.style.overflow = document.body.style.overflow = "visible";
  for (const d of all("details:not([open])")) if (!d.closest("nav,header,footer,figure,[role=figure]")) d.setAttribute("open", "");

  const outside = "nav,header:not(article header):not(main header),footer,button,dialog,[role=dialog],[role=navigation],noscript";
  const seen = (el: Element, w: number, h: number) => {
    const r = size(el), s = getComputedStyle(el);
    return r.width >= w && r.height >= h && r.right > 0 && r.left < innerWidth && s.visibility !== "hidden" && Number(s.opacity) > 0.05 && !el.closest(outside);
  };
  const text = (el: Element) => { const c = el.cloneNode(true) as Element; c.querySelectorAll("svg,style,script,noscript,option").forEach((e) => e.remove()); return clean(c.textContent); };

  type Found = { el: HTMLElement; kind: Unit["kind"]; whole?: boolean };
  const found: Found[] = [];
  // A figure with its own name and its own menu is a chart, whatever it is built from.
  for (const el of all("figure[aria-label],[role=figure][aria-label]")) {
    const plotted = all("svg", el).some((s) => s.querySelectorAll("*").length > 14);
    // A figure that is mostly a table stays a table, because text is better than its picture.
    const tables = plotted ? 0 : all("table", el).map((t) => clean(t.textContent)).join("").length;
    if (el.querySelector("button,select,input,svg,canvas") && !el.querySelector("img,pre,blockquote,audio,video") && seen(el, 200, 100) && (plotted || tables < text(el).length * 0.6)) found.push({ el, kind: "chart", whole: true });
  }
  for (const el of all("canvas")) if (seen(el, 120, 60)) found.push({ el, kind: "drawing" });
  for (const el of all("svg")) if (!el.parentElement?.closest("svg,a") && seen(el, 160, 70) && el.querySelectorAll("*").length > 14) found.push({ el, kind: "chart" });
  for (const el of all("video")) if (seen(el, 200, 100)) found.push({ el, kind: "video", whole: true });
  for (const el of all("iframe")) {
    const src = el.getAttribute("src") ?? "";
    if (/captcha|consent|subscribe|signup|newsletter|comments|disqus|\/ads?[/.?]/i.test(src) || !seen(el, 240, 120)) continue;
    found.push({ el, kind: /youtube|youtu\.be|vimeo|loom\.com|wistia/.test(src) ? "video" : "embed", whole: true });
  }
  for (const el of all("[role=img],[role=application]")) if (!el.querySelector("img,pre") && !el.closest("a,pre") && seen(el, 200, 100)) found.push({ el, kind: "chart" });
  // Pictures that the page paints as a background.
  for (const el of all("article div,article span,main div,main span,main section"))
    if (getComputedStyle(el).backgroundImage.includes("url(") && !el.querySelector("img") && !clean(el.innerText) && !el.closest("a") && seen(el, 240, 120)) found.push({ el, kind: "chart", whole: true });

  // The controls of a player would cover its picture.
  for (const v of all("video") as HTMLVideoElement[]) { v.controls = false; v.pause(); }

  const units = new Map<HTMLElement, Found>();
  for (const f of found) {
    let box = f.el;
    // Legends, axis names and sliders stand around the drawing. Take the largest box that is still only the drawing.
    while (!f.whole && box.parentElement) {
      const up = box.parentElement;
      if (up === document.body || up.matches("main,article") || size(up).height > size(f.el).height * 1.5 + 200) break;
      if (up.querySelector("img,pre,blockquote,audio,video,iframe,h1,h2,h3") || all("p,figcaption,li,d-footnote", up).some((p) => !box.contains(p) && (clean(p.textContent).length > 90 || p.matches("figcaption")))) break;
      if (text(up).length > 260) break;
      box = up;
    }
    units.set(box, units.get(box) ?? f);
  }
  const boxes = [...units.keys()].filter((b) => ![...units.keys()].some((o) => o !== b && o.contains(b)));
  boxes.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  return boxes.map((box, n) => {
    const { el, kind } = units.get(box)!;
    box.setAttribute("data-reader-shot", String(n));
    const name = [box, el, ...all("[aria-label],[title]", box).filter((e) => e.matches("figure,svg,canvas,iframe,[role=img]"))].map((e) => clean(e.getAttribute("aria-label") ?? e.getAttribute("title"))).find(Boolean);
    const moves = kind === "drawing" || !!box.querySelector("input,select,button,[role=slider]");
    return { n, label: (name ?? clean((box.querySelector("svg > title,svg > desc,figcaption") as Element | null)?.textContent)).slice(0, 200), kind, moves };
  });
}

/** Puts the stills in place and gives the page's code back. A visual without a still gets a mark, which becomes a note. */
export function placeStills({ units, taken }: { units: Unit[]; taken: number[] }): string {
  const make = (tag: string, text = "") => { const el = document.createElement(tag); el.textContent = text; return el; };
  for (const u of units) {
    const box = document.querySelector(`[data-reader-shot="${u.n}"]`);
    if (!box) continue;
    const figure = make("figure");
    if (taken.includes(u.n)) {
      const img = make("img");
      img.setAttribute("src", `reader:${u.n}`);
      img.setAttribute("alt", u.label || "Still picture");
      figure.append(img);
      const note = u.kind === "video" ? "Still picture of a video. Open the original page to watch it." : u.moves ? "Still picture. The original is interactive." : "";
      const caption = [u.label, note].filter(Boolean).join(". ").replace(/([.?!])\. /, "$1 ");
      if (caption) figure.append(make("figcaption", caption));
    } else {
      figure.append(make("p", `[[reader:${u.kind === "embed" ? "chart" : u.kind}]]`));
      if (u.label) figure.append(make("figcaption", u.label));
    }
    // Inside a figure, the still joins the caption that is there.
    if (box.parentElement?.closest("figure")) box.replaceWith(...figure.childNodes); else box.replaceWith(figure);
  }
  // Formulas are on the page twice: once to see and once for screen readers. The second is real mathematics, so it stays.
  for (const el of document.querySelectorAll(".katex,mjx-container,.MathJax")) {
    const math = el.querySelector("math");
    if (!math) continue;
    math.querySelectorAll("annotation").forEach((a) => a.remove());
    (el.closest(".katex-display") ?? el).replaceWith(math);
  }
  // "Click" for a mouse and "tap" for a phone can both be in the code, with one of them hidden.
  for (const s of document.querySelectorAll("p span,li span"))
    if ((s.textContent ?? "").length < 40 && getComputedStyle(s).display === "none") s.remove();
  // The browser has already chosen and loaded the right picture.
  for (const img of document.querySelectorAll("img")) {
    if (img.currentSrc.startsWith("http")) img.setAttribute("src", img.currentSrc);
    for (const a of ["data-src", "data-original", "data-lazy-src"]) if (img.currentSrc) img.removeAttribute(a);
    img.closest("picture")?.querySelectorAll("source").forEach((s) => s.remove());
  }
  document.querySelectorAll("script,style,link[rel=stylesheet]").forEach((e) => e.remove());
  return document.documentElement.outerHTML;
}
