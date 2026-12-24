"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../lib/client/api.ts";
import { ACCEPT, addFile, addText, describeFile, prepareText } from "../lib/client/ingest.ts";
import { updateIfOld } from "../lib/client/version.ts";
import type { Mode } from "../lib/client/prefs.ts";
import { duration, isCollecting, minutes, type Item, type Slip } from "../lib/types.ts";
import { ModeSwitch } from "./Room.tsx";

const isLink = (t: string) => /^\s*(https?:\/\/)?[\w-]+(\.[\w-]+)+(:\d+)?([/?#]\S*)?\s*$/i.test(t);
const pasted = (d: DataTransfer) => ({ text: d.getData("text/plain"), html: d.getData("text/html") });

export function List({ mode, onMode, onRead }: { mode: Mode; onMode(m: Mode): void; onRead(i: Item): void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [slips, setSlips] = useState<Slip[] | null>(null);
  const [find, setFind] = useState("");
  const [link, setLink] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [showFiles, setFiles] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => api.list().then(setItems, (e) => setMessage(e.message)), []);
  // The start of the list is a safe moment to take new code.
  useEffect(() => { refresh().then(() => updateIfOld(api.liveVersion)); }, [refresh]);
  // A link that you sent from your phone is here when you come back to this window.
  useEffect(() => {
    const seen = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [refresh]);
  const collecting = !!items?.some(isCollecting);
  useEffect(() => {
    if (!collecting) return;
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [collecting, refresh]);

  // A file from a link has only its address as a name, until the app looks inside it once.
  const looked = useRef(new Set<string>());
  useEffect(() => {
    const next = items?.find((i) => i.kind !== "article" && i.status === "ready" && i.url && !i.words && !i.pages && !looked.current.has(i.id));
    if (!next) return;
    looked.current.add(next.id);
    api.download(next.id).then((bytes) => describeFile(next, bytes)).then(refresh, () => setItems((all) => all && [...all]));
  }, [items, refresh]);

  const run = useCallback(async (label: string, job: () => Promise<string | null | void>) => {
    setBusy(label); setMessage(null);
    try { setMessage((await job()) || null); } catch (e) { setMessage((e as Error).message); }
    setBusy(null);
    refresh();
  }, [refresh]);

  const saveLink = useCallback((url: string, title?: string, again = false) => run(title && !again ? `Getting “${title}”` : "Collecting the text", async () => {
    const { item, already } = await api.save(url, title, again);
    if (again) return already ? "The app is already getting this page." : null;
    if (already) return "That one is already in your list. It is now at the top.";
    if (item.files?.length) { setFiles(item.id); return `This page has ${item.files.length === 1 ? "a file" : `${item.files.length} files`}. Choose what you want to read.`; }
    return item.status === "ready" ? `Added “${item.title}”.` : isCollecting(item) ? "The link is in your list. Its text needs a little longer." : "The link is in your list, but its text did not come through.";
  }), [run]);
  const files = useCallback((list: FileList) => run("Adding", async () => {
    const done: string[] = [], failed: string[] = [];
    for (const f of [...list]) await addFile(f).then((t) => done.push(t), (e) => failed.push(e.message));
    return [done.length ? `Added ${done.map((t) => `“${t}”`).join(", ")}.` : "", ...failed].filter(Boolean).join(" ");
  }), [run]);
  const take = useCallback(({ text, html }: { text: string; html: string }) => {
    if (isLink(text)) return saveLink(text);
    if (text.trim()) return run("Adding", async () => `Added “${await addText(html || `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n\s*\n/g, "</p><p>")}</p>`)}”.`);
  }, [saveLink, run]);

  // Drop or paste anywhere.
  useEffect(() => {
    const drag = (e: DragEvent) => { e.preventDefault(); setOver(true); };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => {
      e.preventDefault(); setOver(false);
      const d = e.dataTransfer!;
      if (d.files.length) return files(d.files);
      const uri = d.getData("text/uri-list").split("\n")[0];
      take(uri ? { text: uri, html: "" } : pasted(d));
    };
    const paste = (e: ClipboardEvent) => {
      const field = e.target instanceof HTMLElement && e.target.closest("input,textarea");
      if (field && !field.matches("[data-add]")) return;
      const d = e.clipboardData!;
      if (d.files.length) { e.preventDefault(); return files(d.files); }
      const p = pasted(d);
      // A link pasted in the field stays there, so that Enter is the choice to save it.
      if (field && isLink(p.text)) return;
      e.preventDefault(); take(p);
    };
    addEventListener("dragover", drag); addEventListener("dragleave", leave); addEventListener("drop", drop); addEventListener("paste", paste);
    return () => { removeEventListener("dragover", drag); removeEventListener("dragleave", leave); removeEventListener("drop", drop); removeEventListener("paste", paste); };
  }, [files, take]);

  const change = (i: Item, fields: object) => { setOpen(null); run("Saving", async () => { await api.patch(i.id, fields); }); };
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items?.filter((i) => { const t = [i.title, i.author, i.site, i.kept].join(" ").toLowerCase(); return words.every((w) => t.includes(w)); });

  if (slips) return (
    <main className="list">
      <header><h1>Your slips</h1><button className="plain" onClick={() => setSlips(null)}>Back to the list</button></header>
      {!slips.length && <p className="empty">No slips. They collect here when you write one while you read.</p>}
      <ul>{slips.map((s) => (
        <li key={s.id} className="slipline"><div><p>{s.text}</p><small>{[new Date(s.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" }), s.title].filter(Boolean).join(", ")}</small></div>
          <button className="plain" onClick={() => api.removeSlip(s.id).then(() => setSlips(slips.filter((x) => x !== s)), (e) => setMessage(e.message))}>Throw away</button></li>
      ))}</ul>
    </main>
  );

  return (
    <main className={`list ${over ? "over" : ""}`}>
      <header>
        <h1>Your list</h1>
        <ModeSwitch mode={mode} onMode={onMode} />
      </header>
      <form className="add" onSubmit={(e) => { e.preventDefault(); if (link.trim()) { saveLink(link); setLink(""); } }}>
        <input data-add value={link} onChange={(e) => setLink(e.target.value)} aria-label="Link to add" placeholder="Paste a link or text" autoComplete="off" />
        <button className="lit" type="submit" disabled={!link.trim() || !!busy}>Add</button>
        <button className="plain" type="button" onClick={() => picker.current!.click()}>Choose a file</button>
        <input ref={picker} type="file" hidden multiple accept={ACCEPT} onChange={(e) => { if (e.target.files?.length) files(e.target.files); e.target.value = ""; }} />
      </form>
      <p className="message" role="status">{busy ?? message}</p>
      {!!items?.length && <input className="find" type="search" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search your list" placeholder="Search" />}
      {items && !items.length && <p className="empty">Your list is empty. Add a link, a PDF, an EPUB, a Word file or plain text.</p>}
      {!!items?.length && !shown!.length && <p className="empty">Nothing in your list matches “{find}”.</p>}
      <ul>
        {shown?.map((i) => (
          <li key={i.id} className={i.droppedAt ? "down" : ""}>
            <div className="piece">
              {i.status === "ready" && !isCollecting(i) ? <button className="title" onClick={() => onRead(i)}>{i.title}</button> : <span className="title off">{i.title}</span>}
              <small>{[i.author, i.site !== i.author && i.site, i.status === "ready" && (i.words || i.pages) && duration(minutes(i)), i.finishedAt && "finished", i.droppedAt && "put down"].filter(Boolean).join(", ")}</small>
              {i.kept && <p className="kept">{i.kept}</p>}
              {isCollecting(i) ? <p className="waiting">Getting the page and its pictures. This can take a minute or two.</p> : i.status === "failed" && <p className="trouble">{i.error}</p>}
              {!!i.files?.length && (
                <button className="plain files" aria-expanded={showFiles === i.id} onClick={() => setFiles(showFiles === i.id ? null : i.id)}>
                  {showFiles === i.id ? "Hide the files" : i.files.length === 1 ? "Show the file on this page" : `Show the ${i.files.length} files on this page`}
                </button>
              )}
              {showFiles === i.id && (
                <ol className="filelist">
                  {i.files?.map((f) => {
                    const mine = items?.find((x) => x.url === f.url && x.status === "ready");
                    return <li key={f.url}><span>{f.title}</span>{mine ? <small>in your list</small> : <button disabled={!!busy} onClick={() => saveLink(f.url, f.title)} aria-label={`Add ${f.title}`}>Add</button>}</li>;
                  })}
                </ol>
              )}
              {open === i.id && (
                <div className="row">
                  {i.status === "failed" && <button onClick={() => { setOpen(null); saveLink(i.url!); }}>Try again</button>}
                  {i.status === "ready" && i.kind === "article" && i.url && !isCollecting(i) && <button onClick={() => { setOpen(null); saveLink(i.url!, undefined, true); }}>Get the page again</button>}
                  {i.url && <a href={i.url} target="_blank" rel="noreferrer">Open the original page</a>}
                  {i.kind === "article" && i.url && <textarea rows={1} aria-label="Paste the text" placeholder="Copy the text from the page and paste it here"
                    onPaste={(e) => {
                      e.preventDefault();
                      const p = pasted(e.clipboardData);
                      setOpen(null);
                      run("Adding the text", async () => {
                        const { html, words } = prepareText(p.html || `<p>${p.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n\s*\n/g, "</p><p>")}</p>`);
                        await api.patch(i.id, { html, words, status: "ready", error: null, position: null, progress: 0 });
                        return "The text is in place.";
                      });
                    }} />}
                  {i.status === "ready" && (i.droppedAt
                    ? <button onClick={() => change(i, { droppedAt: null })}>Pick up again</button>
                    : !i.finishedAt && <button onClick={() => change(i, { droppedAt: new Date().toISOString() })}>Put down for good</button>)}
                  <button onClick={() => { if (confirm(`Delete “${i.title}”? You cannot undo this.`)) { setOpen(null); run("Deleting", async () => { await api.remove(i.id); }); } }}>Delete</button>
                </div>
              )}
            </div>
            <button className="more" aria-expanded={open === i.id} aria-label={`Options for ${i.title}`} onClick={() => setOpen(open === i.id ? null : i.id)}>{open === i.id ? "Close" : "Options"}</button>
          </li>
        ))}
      </ul>
      {items && <div className="row foot">
        <button className="plain" onClick={() => api.slips().then(setSlips, (e) => setMessage(e.message))}>Your slips</button>
        <a className="plain" href="/phone">Send from your phone</a>
      </div>}
    </main>
  );
}
