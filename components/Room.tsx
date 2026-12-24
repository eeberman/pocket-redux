"use client";
import { useCallback, useEffect, useState } from "react";
import * as api from "../lib/client/api.ts";
import { enter, exit } from "../lib/client/fullscreen.ts";
import { readPrefs, writePrefs, type Mode, type Prefs } from "../lib/client/prefs.ts";
import { updateIfOld } from "../lib/client/version.ts";
import type { Item } from "../lib/types.ts";
import { List } from "./List.tsx";
import { Reader } from "./Reader.tsx";

/** The app is one room, and you are always in one of these places. */
type Place =
  | { at: "start" }
  | { at: "cover"; item: Item }
  | { at: "reading"; item: Item }
  | { at: "keep"; item: Item }
  | { at: "slips" }
  | { at: "black" }
  | { at: "list" };

export function Room() {
  const [place, setPlace] = useState<Place>({ at: "start" });
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [slips, setSlips] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  const start = useCallback(async () => {
    setProblem(null);
    try {
      const items = await api.list();
      if (updateIfOld(api.liveVersion)) return;
      const current = items.filter((i) => i.status === "ready" && i.openedAt && !i.finishedAt && !i.droppedAt)
        .sort((a, b) => b.openedAt!.localeCompare(a.openedAt!))[0];
      setPlace(current ? { at: "cover", item: current } : items.length ? { at: "black" } : { at: "list" });
    } catch (e) { setProblem((e as Error).message); }
  }, []);
  useEffect(() => { setPrefs(readPrefs()); start(); }, [start]);

  const change = useCallback((next: Partial<Prefs>) => setPrefs((p) => { const n = { ...p!, ...next }; writePrefs(n); return n; }), []);
  const read = (item: Item) => { enter(prefs!.mode); setPlace({ at: "reading", item }); };
  // Every way out of a piece goes through the slips, if there are any, and then to black.
  const stop = () => setPlace(slips.length ? { at: "slips" } : { at: "black" });

  if (problem) return <main className="dark"><p>{problem}</p><button className="plain" onClick={start}>Try again</button></main>;
  if (!prefs || place.at === "start") return <main className="dark" aria-busy="true" />;

  switch (place.at) {
    case "cover":
      return <Cover item={place.item} mode={prefs.mode} onMode={(mode) => change({ mode })} onRead={() => read(place.item)} onList={() => setPlace({ at: "list" })} />;
    case "reading":
      return <Reader key={place.item.id} id={place.item.id} prefs={prefs} onPrefs={change} onSlip={(t) => setSlips((s) => [...s, t])}
        onLeave={() => { exit(); stop(); }} onEnd={() => setPlace({ at: "keep", item: place.item })} />;
    case "keep":
      return <Keep item={place.item} onBack={() => setPlace({ at: "reading", item: place.item })}
        // At work, a session is one piece. Off work, the room stays dark and you may choose another.
        onDone={() => { if (prefs.mode === "work") exit(); stop(); }} />;
    case "slips":
      return (
        <main className="dark slips">
          <h1>What came up while you read</h1>
          <ul>{slips.map((t, i) => <li key={i}>{t}</li>)}</ul>
          <button className="lit" autoFocus onClick={() => { setSlips([]); setPlace({ at: "black" }); }}>Done</button>
        </main>
      );
    case "black":
      return <button className="black" autoFocus onClick={() => setPlace({ at: "list" })}><span><span className="mouse">Click</span><span className="touch">Tap</span> for your list</span></button>;
    case "list":
      return <List mode={prefs.mode} onMode={(mode) => change({ mode })} onRead={read} />;
  }
}

export function ModeSwitch({ mode, onMode }: { mode: Mode; onMode(m: Mode): void }) {
  return (
    <fieldset className="mode">
      <legend className="sr">Where you are</legend>
      {(["work", "off"] as const).map((m) => (
        <label key={m}><input type="radio" name="mode" checked={mode === m} onChange={() => onMode(m)} /><span>{m === "work" ? "At work" : "Off work"}</span></label>
      ))}
    </fieldset>
  );
}

function Cover({ item, mode, onMode, onRead, onList }: { item: Item; mode: Mode; onMode(m: Mode): void; onRead(): void; onList(): void }) {
  return (
    <main className="dark cover">
      <h1>{item.title}</h1>
      {(item.author || item.site) && <p className="by">{item.author || item.site}</p>}
      <button className="lit" autoFocus onClick={onRead}>Keep reading</button>
      <ModeSwitch mode={mode} onMode={onMode} />
      <p className="keys touch">Swipe to turn the page. Tap the middle for the controls. Hold “Hold to leave” for {mode === "work" ? "one second" : "five seconds"} to leave.</p>
      <p className="keys mouse"><kbd>→</kbd> turns the page. <kbd>N</kbd> opens a slip for a stray thought. Hold <kbd>Esc</kbd> for {mode === "work" ? "one second" : "five seconds"} to leave.</p>
      <button className="plain" onClick={onList}>Go to the list</button>
    </main>
  );
}

function Keep({ item, onBack, onDone }: { item: Item; onBack(): void; onDone(): void }) {
  const [line, setLine] = useState("");
  const [error, setError] = useState<string | null>(null);
  const finish = async (kept?: string) => {
    try {
      await api.patch(item.id, { finishedAt: new Date().toISOString(), droppedAt: null, ...(kept ? { kept } : {}) });
      onDone();
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <main className="dark keep">
      <form onSubmit={(e) => { e.preventDefault(); finish(line.trim()); }}>
        <label htmlFor="line">What do you want to keep from this?</label>
        <input id="line" autoFocus autoComplete="off" maxLength={400} value={line} onChange={(e) => setLine(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); finish(); } }} />
        {error && <p role="alert">{error}</p>}
        <div className="row">
          <button className="lit" type="submit" disabled={!line.trim()}>Keep it</button>
          <button className="plain" type="button" onClick={() => finish()}>Skip</button>
          <button className="plain" type="button" onClick={onBack}>Back to the last page</button>
        </div>
      </form>
    </main>
  );
}
