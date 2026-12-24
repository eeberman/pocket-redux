"use client";
import { useEffect, useRef, useState } from "react";
import * as api from "../lib/client/api.ts";

/** The Share menu of an Android phone opens this page. Many apps put the link in the text, not in the URL field. */
export function Shared() {
  const [message, setMessage] = useState("Saving");
  const [detail, setDetail] = useState<string | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const q = new URLSearchParams(location.search);
    const given = [q.get("url"), q.get("text"), q.get("title")].find((t) => t && /https?:\/\//i.test(t));
    if (!given) { setMessage("There is no web link in that."); return; }
    api.save(given).then(({ item, already }) => {
      // A reload must not save it again.
      history.replaceState(null, "", "/save");
      setMessage(already ? "Already in your list" : "Saved");
      setDetail(item.status === "failed" && !item.collecting ? `${item.title}. Its text did not come through.` : item.title);
    }, (e) => { setMessage("Not saved"); setDetail(e.message); });
  }, []);
  return (
    <main className="dark" role="status">
      <h1>{message}</h1>
      {detail && <p>{detail}</p>}
      {message !== "Saving" && <a className="plain" href="/">Open the app</a>}
    </main>
  );
}
