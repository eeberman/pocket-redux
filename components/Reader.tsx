"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { unzipSync } from "fflate";
import * as api from "../lib/client/api.ts";
import { openEpub, type Section } from "../lib/client/epub.ts";
import { enter } from "../lib/client/fullscreen.ts";
import { cleanHtml, textOf } from "../lib/client/html.ts";
import { describeFile } from "../lib/client/ingest.ts";
import { FlowSource, Pager, PdfSource, type Source, type View } from "../lib/client/pager.ts";
import { PlaceKeeper } from "../lib/client/place.ts";
import { openPdf } from "../lib/client/pdf.ts";
import { HOLD_MS, SIZES, type Light, type Prefs } from "../lib/client/prefs.ts";
import type { ItemWithText, Position } from "../lib/types.ts";

type Props = {
  id: string; prefs: Prefs; onPrefs(p: Partial<Prefs>): void;
  onSlip(text: string): void; onLeave(): void; onEnd(): void;
};
/** A shorter press than this is a reflex, not the start of a hold. */
const TAP_MS = 350;
const LIGHTS: Record<Light, string> = { day: "Day", dusk: "Dusk", night: "Night" };

type Chapter = { title: string; s: number; id?: string; deep?: boolean };
/** A long article has no chapters, but its headings do the same job. */
function headings(doc: Document): Chapter[] {
  const all = [...doc.querySelectorAll("h2,h3")].filter((h) => h.textContent?.trim());
  if (all.length < 3) return [];
  return all.map((h, n) => {
    h.id ||= `part-${n}`;
    return { title: h.textContent!.trim(), s: 0, id: h.id, deep: h.tagName === "H3" };
  });
}
const RECORDING = /\.(mp3|m4a|wav|ogg|oga|opus)$/i;

async function openBook(item: ItemWithText, reflow: () => void): Promise<{ source: Source; sections: Section[]; chapters?: Chapter[] }> {
  if (item.kind === "article") {
    const stills = item.stills ? unzipSync(await api.download(item.id, item.stills)) : {};
    const urls = new Map(Object.entries(stills).map(([n, b]) => [n, URL.createObjectURL(new Blob([new Uint8Array(b)], { type: "image/jpeg" }))]));
    // A picture that is not there says so. It must never be an empty box.
    const html = cleanHtml((item.html ?? "").replace(/<img[^>]*"reader:(\d+)"[^>]*>/g, (img, n) =>
      urls.has(n) ? img.replace(`"reader:${n}"`, `"${urls.get(n)}"`) : "<aside>A picture is missing here. In your list, open the options of this piece and choose “Get the page again”.</aside>"));
    const by = [item.author, item.site].filter(Boolean).join(", ");
    const head = document.createElement("header");
    head.append(Object.assign(document.createElement("h1"), { textContent: item.title }));
    if (by) head.append(Object.assign(document.createElement("p"), { textContent: by }));
    // The text often repeats its own title as the first heading.
    const doc = new DOMParser().parseFromString(html, "text/html");
    const first = doc.querySelector("h1,h2");
    if (first?.textContent?.trim() === item.title) first.remove();
    const chapters = headings(doc);
    const whole = head.outerHTML + doc.body.innerHTML;
    const sections = [{ title: item.title, html: whole, path: "", chars: textOf(whole).length }];
    const source = new FlowSource(sections, item.lang, reflow);
    const dispose = source.dispose.bind(source);
    source.dispose = () => { dispose(); urls.forEach((u) => URL.revokeObjectURL(u)); };
    return { source, sections, chapters };
  }
  const bytes = await api.download(item.id);
  if (!item.words && !item.pages) describeFile(item, bytes).catch(() => {});
  if (item.kind === "pdf") return { source: await PdfSource.create(await openPdf(bytes)), sections: [] };
  const book = openEpub(bytes);
  const source = new FlowSource(book.sections, book.lang, reflow);
  const dispose = source.dispose.bind(source);
  source.dispose = () => { dispose(); book.dispose(); };
  return { source, sections: book.sections };
}

export function Reader({ id, prefs, onPrefs, onSlip, onLeave, onEnd }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const pager = useRef<Pager | null>(null);
  const source = useRef<Source | null>(null);
  const dim = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<string | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** "came": it opened by itself. On a phone it then waits for a tap, because the keyboard would cover the page. */
  const [slip, setSlip] = useState<false | "asked" | "came">(false);
  const [note, setNote] = useState<string | null>(null);
  const [bar, setBar] = useState(false);
  const [contents, setContents] = useState(false);
  const [big, setBig] = useState<{ src: string; alt: string; caption: string } | null>(null);
  const player = useRef<{ audio: HTMLAudioElement; src: string } | null>(null);
  const latest = useRef({ prefs, slip, contents, big, onLeave, onEnd, onSlip });
  latest.current = { prefs, slip, contents, big, onLeave, onEnd, onSlip };

  // Open the piece.
  useEffect(() => {
    let gone = false;
    let moveTo: ((to: Position) => void) | null = null;
    const place = new PlaceKeeper(id);
    (async () => {
      try {
        const item = await api.load(id);
        const [book] = await Promise.all([openBook(item, () => pager.current?.relayout()), document.fonts.load("20px 'Literata Variable'"), document.fonts.load("italic 20px 'Literata Variable'")]);
        if (gone) return book.source.dispose();
        source.current = book.source;
        setKind(item.kind);
        setChapters(book.chapters ?? book.sections.map((b, s) => ({ s, title: b.title })).filter((c) => c.title));
        const bulk = Math.max(5, Math.min(26, (item.words || item.pages * 400) / 2500 + 4));
        let quiet = true;
        pager.current = new Pager(host.current!, book.source, place.start(item), { size: latest.current.prefs.size, two: true }, bulk, (v) => {
          setView(v);
          if (!quiet) place.set(v.position, v.progress);
        }, () => latest.current.onEnd());
        quiet = false;
        moveTo = (to) => { quiet = true; pager.current?.moveTo(to); quiet = false; };
        if (item.kind === "pdf" && !source.current.wide && innerWidth < 700) setNote("Turn your phone sideways for larger text");
        // Reading a finished or dropped piece again makes it the current piece.
        const at = new Date().toISOString();
        place.opened(at);
        api.patch(id, { openedAt: at, finishedAt: null, droppedAt: null }).catch(() => {});
      } catch (e) { if (!gone) setError((e as Error).message); }
    })();
    // A phone often stops an app without "pagehide", so the place goes online as soon as the page is out of sight.
    const seen = async () => {
      if (document.visibilityState === "hidden") return place.sync();
      const to = moveTo && await place.elsewhere(() => api.load(id));
      if (to && !gone) { moveTo!(to); setNote("Moved to the place you reached on your other device"); }
    };
    addEventListener("pagehide", place.sync);
    document.addEventListener("visibilitychange", seen);
    return () => { gone = true; place.sync(); removeEventListener("pagehide", place.sync); document.removeEventListener("visibilitychange", seen); pager.current?.dispose(); pager.current = null; };
  }, [id]);

  useEffect(() => { pager.current?.set({ size: prefs.size, two: true }); }, [prefs.size]);

  // Keep the screen on.
  useEffect(() => {
    let lock: WakeLockSentinel | undefined, gone = false;
    const ask = () => {
      if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").then((l) => { if (gone) l.release(); else lock = l; }, () => {});
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => { gone = true; document.removeEventListener("visibilitychange", ask); lock?.release().catch(() => {}); };
  }, []);

  // Leaving takes a hold. The page dims with it, and comes back if you let go.
  const hold = useRef<{ from: number; frame: number } | null>(null);
  const release = useCallback(() => {
    const h = hold.current;
    if (!h) return 0;
    cancelAnimationFrame(h.frame);
    hold.current = null;
    if (dim.current) { dim.current.classList.remove("on"); }
    return performance.now() - h.from;
  }, []);
  const press = useCallback(() => {
    if (hold.current) return;
    const h = { from: performance.now(), frame: 0 };
    hold.current = h;
    const step = () => {
      const passed = performance.now() - h.from;
      const share = passed / HOLD_MS[latest.current.prefs.mode];
      if (share >= 1) { release(); latest.current.onLeave(); return; }
      if (dim.current && passed > TAP_MS) { dim.current.classList.add("on"); dim.current.style.setProperty("--d", String(share)); }
      h.frame = requestAnimationFrame(step);
    };
    h.frame = requestAnimationFrame(step);
  }, [release]);
  useEffect(() => () => { release(); }, [release]);

  // Keys, focus and full screen.
  useEffect(() => {
    const turn = (dir: 1 | -1) => { setSlip(false); setContents(false); setBar(false); pager.current?.turn(dir); };
    /** Full screen can end without a decision to leave. The next key or click brings it back. */
    const restore = () => { if (!document.fullscreenElement) enter(latest.current.prefs.mode); };
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); if (!e.repeat) press(); return; }
      // While a picture fills the screen, every reading key puts it back. The page stays where it is.
      if (latest.current.big && /^( |Enter|Arrow\w+|Page\w+)$/.test(e.key)) { e.preventDefault(); setBig(null); return; }
      const field = e.target instanceof HTMLInputElement ? e.target : null;
      const copying = (e.ctrlKey || e.metaKey) && /^[cvxa]$/i.test(e.key);
      if ((e.ctrlKey || e.metaKey || e.altKey) && !copying) {
        // Only a browser that gives us these keys gets here: Alt-Tab, Ctrl-T, Ctrl-W and others.
        if (/^(Control|Meta|Alt|Shift)$/.test(e.key)) return;
        e.preventDefault();
        setSlip("asked");
        return;
      }
      if (copying || (field && field.value && !["PageDown", "PageUp"].includes(e.key))) return;
      if (e.target instanceof HTMLButtonElement && (e.key === " " || e.key === "Enter")) return;
      const back = e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp" || (e.key === " " && e.shiftKey);
      const on = e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown" || (e.key === " " && !e.shiftKey);
      if (back || on) { e.preventDefault(); restore(); turn(back ? -1 : 1); }
      else if (!field && e.key.toLowerCase() === "n") { e.preventDefault(); restore(); setSlip("asked"); }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !hold.current) return;
      if (release() < TAP_MS) latest.current.big ? setBig(null) : setSlip((open) => (open ? false : "asked"));
    };
    let away = false;
    const blur = () => { release(); away = true; };
    const focus = () => { if (away) { away = false; setSlip("came"); } };
    // Some browsers keep Esc for themselves and just end full screen. That is the same reflex.
    const screen = () => { if (!document.fullscreenElement && !hold.current) setSlip("came"); };
    const click = () => restore();
    addEventListener("keydown", down); addEventListener("keyup", up);
    addEventListener("blur", blur); addEventListener("focus", focus);
    document.addEventListener("fullscreenchange", screen);
    addEventListener("click", click);
    return () => {
      removeEventListener("keydown", down); removeEventListener("keyup", up);
      removeEventListener("blur", blur); removeEventListener("focus", focus);
      document.removeEventListener("fullscreenchange", screen);
      removeEventListener("click", click);
    };
  }, [press, release]);

  // The pointer hides when it rests. The controls show only at the top edge.
  useEffect(() => {
    let timer = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      document.body.classList.remove("still");
      clearTimeout(timer);
      timer = window.setTimeout(() => document.body.classList.add("still"), 1500);
      setBar((b) => e.clientY < (b ? 90 : 24));
    };
    addEventListener("pointermove", move);
    return () => { clearTimeout(timer); removeEventListener("pointermove", move); document.body.classList.remove("still"); };
  }, []);

  useEffect(() => { if (note) { const t = setTimeout(() => setNote(null), 2200); return () => clearTimeout(t); } }, [note]);

  // A recording stops when you leave the piece.
  useEffect(() => () => { player.current?.audio.pause(); player.current = null; }, [id]);
  const play = (src: string) => {
    const now = player.current;
    if (now?.src === src && !now.audio.paused) { now.audio.pause(); setNote("Paused"); return; }
    if (now && now.src !== src) now.audio.pause();
    const audio = now?.src === src ? now.audio : new Audio(src);
    player.current = { audio, src };
    audio.play().then(() => setNote("Playing. Click again to pause."), () => setNote("The recording did not play."));
  };

  // A swipe turns the page like a finger on paper. While you are zoomed in, a finger moves the page instead.
  const finger = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(0);
  const zoomed = () => (visualViewport?.scale ?? 1) > 1.05;
  const touchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    finger.current = e.touches.length === 1 && !zoomed() ? { x: t.clientX, y: t.clientY } : null;
  };
  const touchEnd = (e: React.TouchEvent) => {
    const from = finger.current, t = e.changedTouches[0];
    finger.current = null;
    if (!from || !getSelection()?.isCollapsed) return;
    const dx = t.clientX - from.x, dy = t.clientY - from.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    swiped.current = performance.now();
    setSlip(false); setContents(false); setBar(false);
    pager.current?.turn(dx < 0 ? 1 : -1);
  };
  useEffect(() => {
    const vv = visualViewport;
    const mark = () => host.current?.classList.toggle("zoomed", zoomed());
    vv?.addEventListener("resize", mark);
    return () => vv?.removeEventListener("resize", mark);
  }, []);

  const clickPage = (e: React.MouseEvent) => {
    if (performance.now() - swiped.current < 400 || zoomed()) return;
    const img = (e.target as Element).closest<HTMLImageElement>(".flow img");
    if (img && img.clientWidth >= 100) {
      e.preventDefault();
      setSlip(false); setContents(false); setBar(false);
      setBig({ src: img.currentSrc || img.src, alt: img.alt, caption: img.closest("figure")?.querySelector("figcaption")?.textContent?.trim() ?? "" });
      return;
    }
    const link = (e.target as Element).closest("a");
    if (link) {
      e.preventDefault();
      const href = link.getAttribute("href") ?? "";
      const flow = source.current instanceof FlowSource ? source.current : null;
      if (href.startsWith("epub:") || href.startsWith("#")) {
        const [path, hash = ""] = href.startsWith("#") ? [null, href.slice(1)] : href.slice(5).split("#");
        const to = flow?.find(path === null ? null : decodeURIComponent(path), view?.section ?? 0, decodeURIComponent(hash));
        if (to) pager.current?.go(to);
      } else if (/^https?:/.test(href) && RECORDING.test(new URL(href).pathname)) {
        play(href);
      } else if (/^https?:/.test(href)) {
        setNote("Sending the link to your list");
        api.save(href).then((r) => setNote(r.already ? "Already in your list" : "Added to your list"), (x) => setNote(x.message));
      }
      return;
    }
    if (!getSelection()?.isCollapsed) return;
    if (slip || contents || bar) { setSlip(false); setContents(false); setBar(false); return; }
    const x = e.clientX / innerWidth;
    // On a touch screen, the middle of the page shows the controls.
    if ((e.nativeEvent as PointerEvent).pointerType === "touch" && x > 0.33 && x < 0.67) return setBar(true);
    pager.current?.turn(x < (innerWidth < 900 ? 0.33 : 0.5) ? -1 : 1);
  };

  const writeSlip = (text: string) => {
    setSlip(false);
    if (!text.trim()) return;
    onSlip(text.trim());
    api.addSlip(id, text).catch((e) => setNote(e.message));
  };
  const size = SIZES.indexOf(prefs.size);

  return (
    <main className={`reader ${prefs.light} ${kind ?? ""}`}>
      <div className="desk" ref={host} onClick={clickPage} onTouchStart={touchStart} onTouchEnd={touchEnd} onTouchCancel={() => { finger.current = null; }} />
      {!view && !error && <p className="wait" role="status">Opening</p>}
      {error && <div className="wait" role="alert"><p>{error}</p><button className="lit" onClick={onLeave}>Put it down</button></div>}
      {view && <p className="sr" aria-live="polite">Page {view.page} of {view.pages}</p>}

      <nav className={`bar ${bar ? "on" : ""}`} aria-label="Reading controls" onFocus={() => setBar(true)}>
        <button onPointerDown={press} onPointerUp={release} onPointerLeave={release} onPointerCancel={release} onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat) press(); }} onKeyUp={(e) => { if (e.key === "Enter") release(); }}>Hold to leave</button>
        <button className="touch" onClick={() => { setBar(false); setContents(false); setSlip("asked"); }}>Write a slip</button>
        <span className="gap" />
        {chapters.length > 1 && <button aria-expanded={contents} onClick={() => setContents((c) => !c)}>Contents</button>}
        {kind !== "pdf" && <>
          <button aria-label="Smaller text" disabled={size <= 0} onClick={() => onPrefs({ size: SIZES[size - 1] })} style={{ fontSize: 13 }}>A</button>
          <button aria-label="Larger text" disabled={size >= SIZES.length - 1} onClick={() => onPrefs({ size: SIZES[size + 1] })} style={{ fontSize: 19 }}>A</button>
        </>}
        {(Object.keys(LIGHTS) as Light[]).map((l) => <button key={l} aria-pressed={prefs.light === l} onClick={() => onPrefs({ light: l })}>{LIGHTS[l]}</button>)}
      </nav>
      {contents && (
        <ol className="contents">
          {chapters.map((c) => <li key={c.id ?? c.s}><button className={c.deep ? "deep" : ""} aria-current={!c.id && view?.section === c.s} onClick={() => {
            setContents(false); setBar(false);
            const to = c.id && source.current instanceof FlowSource ? source.current.find(null, c.s, c.id) : { s: c.s, p: 0 };
            if (to) pager.current?.go(to);
          }}>{c.title}</button></li>)}
        </ol>
      )}
      {slip && (
        <form className="slip" onSubmit={(e) => { e.preventDefault(); writeSlip(new FormData(e.currentTarget).get("t") as string); }}>
          <input name="t" autoFocus={slip === "asked" || !matchMedia("(pointer: coarse)").matches} autoComplete="off" maxLength={200} aria-label="A stray thought" placeholder="On your mind?" />
        </form>
      )}
      {big && (
        <div className="big" role="dialog" aria-label={big.alt || "Picture"} onClick={() => setBig(null)}>
          <img src={big.src} alt={big.alt} referrerPolicy="no-referrer" draggable={false} />
          {big.caption && <p>{big.caption}</p>}
        </div>
      )}
      {note && <p className="note" role="status">{note}</p>}
      <div className="dim" ref={dim} aria-hidden="true"><span>Keep holding to leave</span></div>
    </main>
  );
}
