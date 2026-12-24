import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Position } from "../types.ts";
import type { Section } from "./epub.ts";

export type Geometry = { width: number; height: number; two: boolean; bleed: boolean; size: number };
type Place = { s: number; p: number };

/** What the pager needs from a book: how many pages, and how to print one of them on a sheet. */
export interface Source {
  sections: number;
  /** Wide pages, such as slides, show one at a time. Two would each get half the screen. */
  wide?: boolean;
  shape(vw: number, vh: number, two: boolean, bleed: boolean, size: number): { width: number; height: number };
  layout(g: Geometry): void;
  count(s: number): number;
  print(sheet: HTMLElement, s: number, p: number): void;
  pageOf(pos: Position): number;
  offsetAt(place: Place): number;
  /** Share of the whole book that lies before this offset, 0 to 1. */
  share(s: number, o: number): number;
  dispose(): void;
}

/** Text that reflows. CSS columns cut each section into pages; each sheet shows one column. */
export class FlowSource implements Source {
  sections: number;
  private g!: Geometry;
  private ruler = document.createElement("div");
  private measured = -1;
  private nodes: { node: Text; start: number }[] = [];
  private chars = 0;
  private counts = new Map<number, number>();
  private before: number[] = [];
  private total: number;
  private timer = 0;

  constructor(private book: Pick<Section, "html" | "chars" | "path">[], private lang: string | null, private onReflow: () => void) {
    this.sections = book.length;
    this.total = Math.max(1, book.reduce((sum, b) => (this.before.push(sum), sum + b.chars), 0));
    this.ruler.className = "sheet ruler";
    this.ruler.setAttribute("aria-hidden", "true");
    this.ruler.inert = true;
    document.body.append(this.ruler);
    // A picture that arrives late moves the text after it.
    this.ruler.addEventListener("load", () => {
      clearTimeout(this.timer);
      this.timer = window.setTimeout(this.onReflow, 120);
    }, true);
  }
  shape(vw: number, vh: number, two: boolean, bleed: boolean, size: number) {
    if (bleed) return { width: vw, height: vh };
    // Wide enough for about 65 characters, and no taller than a real book page.
    const width = Math.min(size * 32, (vw - 120) / (two ? 2 : 1), (vh - 56) * 0.76);
    return { width: Math.floor(width), height: Math.floor(Math.min(vh - 56, width * 1.5)) };
  }
  layout(g: Geometry) {
    this.g = g;
    this.counts.clear();
    if (this.measured >= 0) this.dress(this.ruler);
  }
  private dress(sheet: HTMLElement) {
    const { width, height, size, bleed } = this.g;
    // On a sideways phone, the lines would be too long to follow, so the margins grow.
    const side = Math.round(bleed ? Math.max(24, (width - size * 34) / 2) : width * 0.12);
    const line = Math.round(size * 1.55);
    const top = bleed ? (height < 500 ? 24 : 56) : Math.round(height * 0.085);
    const set = (k: string, v: number) => sheet.style.setProperty(k, `${v}px`);
    sheet.style.width = `${width}px`;
    sheet.style.height = `${height}px`;
    set("--size", size); set("--line", line); set("--side", side); set("--top", top);
    set("--col", width - 2 * side);
    set("--colh", Math.floor((height - top * 2) / line) * line);
  }
  private step() { return this.g.width; }
  private fill(sheet: HTMLElement, s: number): HTMLElement {
    this.dress(sheet);
    if (sheet.dataset.section !== String(s)) {
      const flow = document.createElement("div");
      flow.className = "flow";
      if (this.lang) flow.lang = this.lang;
      flow.innerHTML = this.book[s].html;
      flow.querySelectorAll("img").forEach((i) => { i.referrerPolicy = "no-referrer"; i.draggable = false; i.onerror = () => i.classList.add("broken"); });
      sheet.replaceChildren(flow);
      sheet.dataset.section = String(s);
    }
    return sheet.firstElementChild as HTMLElement;
  }
  private measure(s: number): HTMLElement {
    const flow = this.fill(this.ruler, s);
    if (this.measured !== s) {
      this.measured = s;
      this.nodes = [];
      this.chars = 0;
      const walk = document.createTreeWalker(flow, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const node = walk.currentNode as Text;
        this.nodes.push({ node, start: this.chars });
        this.chars += node.length;
      }
    }
    return flow;
  }
  count(s: number) {
    let n = this.counts.get(s);
    if (!n) {
      const flow = this.measure(s);
      n = Math.max(1, Math.round((flow.scrollWidth + this.step() - flow.clientWidth) / this.step()));
      this.counts.set(s, n);
    }
    return n;
  }
  print(sheet: HTMLElement, s: number, p: number) {
    const flow = this.fill(sheet, s);
    flow.style.transform = `translateX(${-p * this.step()}px)`;
  }
  private pageAtX(x: number, s: number) {
    const left = this.ruler.firstElementChild!.getBoundingClientRect().left;
    return Math.min(this.count(s) - 1, Math.max(0, Math.floor((x - left + 2) / this.step())));
  }
  private pageOfOffset(s: number, o: number) {
    this.measure(s);
    let lo = 0, hi = this.nodes.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.nodes[mid].start <= o) lo = mid; else hi = mid - 1; }
    const range = document.createRange();
    for (let i = lo; i < this.nodes.length; i++) {
      const { node, start } = this.nodes[i];
      for (let c = Math.max(0, o - start); c < node.length; c++) {
        if (/\s/.test(node.data[c])) continue;
        range.setStart(node, c); range.setEnd(node, c + 1);
        const rect = range.getClientRects()[0];
        if (rect) return this.pageAtX(rect.left, s);
        break;
      }
    }
    return this.count(s) - 1;
  }
  pageOf({ s, o }: Position) { return o <= 0 ? 0 : this.pageOfOffset(s, o); }
  offsetAt({ s, p }: Place) {
    if (p <= 0) return 0;
    this.measure(s);
    let lo = 0, hi = this.chars;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.pageOfOffset(s, mid) >= p) hi = mid; else lo = mid + 1; }
    return lo;
  }
  share(s: number, o: number) { return Math.min(1, (this.before[s] + Math.min(o, this.book[s].chars)) / this.total); }
  /** Finds the page of a link target. */
  find(path: string | null, current: number, id: string): Place | null {
    const s = path === null ? current : this.book.findIndex((b) => b.path === path);
    if (s < 0) return null;
    const el = id ? this.measure(s).querySelector(`[id="${CSS.escape(id)}"],[name="${CSS.escape(id)}"]`) : null;
    const rect = el && (el.getClientRects()[0] ?? el.nextElementSibling?.getClientRects()[0] ?? el.parentElement?.getClientRects()[0]);
    return { s, p: rect ? this.pageAtX(rect.left, s) : 0 };
  }
  dispose() { clearTimeout(this.timer); this.ruler.remove(); }
}

/** Fixed pages. Each sheet shows one drawn PDF page. */
export class PdfSource implements Source {
  sections = 1;
  wide: boolean;
  /** A sideways phone shows a page across its full width, in this many screens from top to bottom. */
  private strips = 1;
  private g!: Geometry;
  private drawn = new Map<number, Promise<HTMLCanvasElement>>();
  private done = new Map<number, HTMLCanvasElement>();
  private constructor(private doc: PDFDocumentProxy, private aspect: number) { this.wide = aspect > 1.15; }
  static async create(doc: PDFDocumentProxy) {
    const v = (await doc.getPage(1)).getViewport({ scale: 1 });
    return new PdfSource(doc, v.width / v.height);
  }
  shape(vw: number, vh: number, two: boolean, bleed: boolean) {
    this.strips = 1;
    if (bleed && vw > vh && !this.wide) {
      // Each screen repeats a little of the one before, so that no line is cut in half on both.
      const REPEAT = 44;
      this.strips = Math.max(1, Math.ceil((vw / this.aspect - REPEAT) / (vh - REPEAT)));
      return { width: vw, height: vh };
    }
    const room = bleed ? { w: vw, h: vh } : { w: (vw - 88) / (two ? 2 : 1), h: vh - 32 };
    const width = Math.min(room.w, room.h * this.aspect);
    return { width: Math.floor(width), height: Math.floor(width / this.aspect) };
  }
  layout(g: Geometry) {
    if (this.g?.width !== g.width || this.g.height !== g.height) { this.drawn.clear(); this.done.clear(); }
    this.g = g;
  }
  count() { return this.doc.numPages * this.strips; }
  private draw(p: number): Promise<HTMLCanvasElement> {
    let job = this.drawn.get(p);
    if (!job) {
      const { width, height } = this.g;
      const store = this.done;
      job = (async () => {
        const page = await this.doc.getPage(p + 1);
        const base = page.getViewport({ scale: 1 });
        // On a phone, draw extra detail so that pinch zoom stays sharp.
        const across = width / base.width;
        const density = this.strips > 1 ? 2 : this.g.bleed ? 4 : Math.max(devicePixelRatio, 2);
        const viewport = page.getViewport({ scale: (this.strips > 1 ? across : Math.min(across, height / base.height)) * density });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width; canvas.height = viewport.height;
        canvas.style.width = `${viewport.width / density}px`;
        await page.render({ canvas, viewport }).promise;
        if (store === this.done) store.set(p, canvas);
        return canvas;
      })();
      this.drawn.set(p, job);
      job.catch(() => this.drawn.delete(p));
      // A phone has little memory for pictures.
      if (this.drawn.size > (this.g.bleed ? 4 : 9)) {
        const far = [...this.drawn.keys()].sort((a, b) => Math.abs(b - p) - Math.abs(a - p))[0];
        this.drawn.delete(far); this.done.delete(far);
      }
    }
    return job;
  }
  print(sheet: HTMLElement, _s: number, at: number) {
    const p = Math.floor(at / this.strips), strip = at % this.strips, { strips } = this;
    sheet.style.width = `${this.g.width}px`;
    sheet.style.height = `${this.g.height}px`;
    sheet.dataset.section = `pdf${at}`;
    const show = (from: HTMLCanvasElement) => {
      // One canvas cannot be in two places, and a turning page is on two sheets.
      const copy = document.createElement("canvas");
      copy.width = from.width; copy.height = from.height; copy.style.width = from.style.width;
      copy.getContext("2d")!.drawImage(from, 0, 0);
      copy.setAttribute("role", "img");
      copy.setAttribute("aria-label", `Page ${p + 1}`);
      if (strips > 1) {
        const spare = (from.height / from.width) * this.g.width - this.g.height;
        copy.style.cssText += `;position:absolute;left:0;top:${-Math.max(0, spare) * (strip / (strips - 1))}px`;
      }
      sheet.replaceChildren(copy);
    };
    const ready = this.done.get(p);
    if (ready) show(ready);
    else {
      sheet.replaceChildren();
      this.draw(p).then((c) => { if (sheet.dataset.section === `pdf${at}`) show(c); }, () => {});
    }
    for (const n of this.g.bleed ? [p + 1, p - 1] : [p + 1, p + 2, p + 3, p - 1, p - 2]) if (n >= 0 && n < this.doc.numPages) this.draw(n).catch(() => {});
  }
  pageOf({ o }: Position) { return Math.min(this.count() - 1, Math.max(0, Math.floor(o * this.strips + 0.001))); }
  offsetAt({ p }: Place) { return p / this.strips; }
  share(_s: number, o: number) { return o / this.doc.numPages; }
  dispose() { this.doc.loadingTask.destroy(); }
}

export type View = { position: Position; progress: number; page: number; pages: number; section: number; last: boolean };
type Prefs = { size: number; two: boolean };

const TURN_MS = 560;

/** Shows a source as an open book and turns its pages. */
export class Pager {
  private book = document.createElement("div");
  private left = this.sheet("left");
  private right = this.sheet("right");
  private leaf = document.createElement("div");
  private front = this.sheet("front");
  private back = this.sheet("back");
  private edges = [document.createElement("div"), document.createElement("div")];
  private at: Place = { s: 0, p: 0 };
  /** The place in the text. Only a page turn moves it, so a resize never loses it. */
  private anchor: Position;
  private g!: Geometry;
  private finish: (() => void) | null = null;
  private seen: ResizeObserver;

  constructor(private host: HTMLElement, private source: Source, start: Position | null, private prefs: Prefs,
    private bulk: number, private onView: (v: View) => void, private onEnd: () => void) {
    const s = Math.min(start?.s ?? 0, source.sections - 1);
    this.anchor = { s, o: start?.s === s ? start.o : 0 };
    this.book.className = "book";
    this.leaf.className = "leaf";
    this.edges.forEach((e, i) => (e.className = `edge ${i ? "after" : "before"}`));
    this.leaf.append(this.front, this.back);
    this.leaf.hidden = true;
    this.book.append(...this.edges, this.left, this.right, this.leaf);
    host.replaceChildren(this.book);
    this.seen = new ResizeObserver(() => this.relayout());
    this.seen.observe(host);
  }
  private sheet(name: string) {
    const el = document.createElement("div");
    el.className = `sheet ${name}`;
    return el;
  }
  /** Shows another place in the text, for example where you stopped on another device. */
  moveTo(position: Position) { this.anchor = position; this.relayout(); }
  set(prefs: Prefs) { this.prefs = prefs; this.relayout(); }
  relayout() {
    const vw = this.host.clientWidth, vh = this.host.clientHeight;
    if (!vw || !vh) return;
    this.finish?.();
    const bleed = vw < 700 || vh < 500;
    const two = this.prefs.two && !this.source.wide && vw >= 900 && vw / vh > 1.1;
    this.g = { ...this.source.shape(vw, vh, two, bleed, this.prefs.size), two, bleed, size: this.prefs.size };
    this.source.layout(this.g);
    this.book.classList.toggle("two", two);
    this.book.classList.toggle("bleed", bleed);
    this.book.style.width = `${this.g.width * (two ? 2 : 1)}px`;
    this.book.style.height = `${this.g.height}px`;
    this.leaf.style.width = `${this.g.width}px`;
    this.at = this.snap({ s: this.anchor.s, p: this.source.pageOf(this.anchor) });
    this.show();
  }
  private get span() { return this.g.two ? 2 : 1; }
  private snap({ s, p }: Place): Place { return { s, p: p - (p % this.span) }; }
  private print(sheet: HTMLElement, { s, p }: Place) {
    const blank = p >= this.source.count(s);
    sheet.classList.toggle("blank", blank);
    if (!blank) this.source.print(sheet, s, p);
    else { sheet.style.width = `${this.g.width}px`; sheet.style.height = `${this.g.height}px`; }
  }
  private show() {
    if (this.g.two) this.print(this.left, this.at);
    this.print(this.right, this.plus(this.at, this.span - 1));
    this.report();
  }
  private plus({ s, p }: Place, n: number): Place { return { s, p: p + n }; }
  private report() {
    const { s, p } = this.at;
    const pages = this.source.count(s);
    const last = s === this.source.sections - 1 && p + this.span >= pages;
    const progress = last ? 1 : this.source.share(this.anchor.s, this.anchor.o);
    // The two page stacks are the progress bar: read pages collect on the left.
    this.edges[0].style.width = `${Math.round(this.bulk * progress)}px`;
    this.edges[1].style.width = `${Math.round(this.bulk * (1 - progress))}px`;
    this.onView({ position: this.anchor, progress, page: p + 1, pages, section: s, last });
  }
  private neighbour(dir: 1 | -1): Place | null {
    const { s, p } = this.at;
    if (dir === 1) {
      if (p + this.span < this.source.count(s)) return { s, p: p + this.span };
      return s + 1 < this.source.sections ? { s: s + 1, p: 0 } : null;
    }
    if (p > 0) return { s, p: Math.max(0, p - this.span) };
    return s > 0 ? this.snap({ s: s - 1, p: this.source.count(s - 1) - 1 }) : null;
  }
  turn(dir: 1 | -1) {
    if (!this.g) return;
    this.finish?.();
    const to = this.neighbour(dir);
    if (to) this.move(to, dir);
    else if (dir === 1) this.onEnd();
  }
  go(to: Place) {
    this.finish?.();
    const next = this.snap(to);
    if (next.s === this.at.s && next.p === this.at.p) return;
    this.move(next, next.s > this.at.s || (next.s === this.at.s && next.p > this.at.p) ? 1 : -1);
  }
  private move(to: Place, dir: 1 | -1) {
    const from = this.at;
    this.at = to;
    this.anchor = { s: to.s, o: this.source.offsetAt(to) };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return this.show();

    // The leaf is the sheet of paper that moves. Its front is a right-hand page, its back a left-hand page.
    const [early, late] = dir === 1 ? [from, to] : [to, from];
    const end = this.span - 1;
    this.print(this.front, this.plus(early, end));
    if (this.g.two) this.print(this.back, late);
    else { this.back.classList.add("blank"); this.back.style.width = `${this.g.width}px`; this.back.style.height = `${this.g.height}px`; }
    this.leaf.hidden = false;
    // Print the page that the leaf uncovers. The page that it will cover stays until it lands.
    if (dir === 1) this.print(this.right, this.plus(to, end));
    else if (this.g.two) this.print(this.left, to);
    this.report();

    const angles = ["rotateY(0deg)", "rotateY(-180deg)"];
    const timing = { duration: this.g.two ? TURN_MS : TURN_MS * 0.7, easing: "cubic-bezier(.36,.06,.24,1)" };
    const turn = this.leaf.animate({ transform: dir === 1 ? angles : angles.reverse() }, timing);
    const land = () => {
      if (this.finish !== land) return;
      this.finish = null;
      turn.cancel();
      this.leaf.hidden = true;
      if (dir === 1 && this.g.two) this.print(this.left, to);
      if (dir === -1) this.print(this.right, this.plus(to, end));
    };
    this.finish = land;
    turn.onfinish = land;
  }
  dispose() {
    this.finish?.();
    this.seen.disconnect();
    this.source.dispose();
    this.host.replaceChildren();
  }
}
