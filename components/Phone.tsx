"use client";
import { useEffect, useState } from "react";
import { api } from "../lib/client/api.ts";

type Phone = "iphone" | "android";

function Copy({ label, text }: { label: string; text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copy">
      <code>{text}</code>
      <button className="lit" onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true), () => {})}>{done ? "Copied" : `Copy the ${label}`}</button>
    </div>
  );
}

export function PhoneSetup() {
  const [phone, setPhone] = useState<Phone>("iphone");
  const [key, setKey] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    setOrigin(location.origin);
    if (/android/i.test(navigator.userAgent)) setPhone("android");
    api<{ key: string | null }>("key").then((r) => setKey(r.key ?? "no key is needed here"), (e) => setProblem(e.message));
  }, []);
  return (
    <main className="list guide">
      <header>
        <h1>Send from your phone</h1>
        <fieldset className="mode">
          <legend className="sr">Your phone</legend>
          {(["iphone", "android"] as const).map((p) => (
            <label key={p}><input type="radio" name="phone" checked={phone === p} onChange={() => setPhone(p)} /><span>{p === "iphone" ? "iPhone" : "Android"}</span></label>
          ))}
        </fieldset>
      </header>
      {problem && <p className="trouble" role="alert">{problem}</p>}
      {phone === "android" ? <>
        <h2>Put the app on your phone</h2>
        <ol>
          <li>Open this page in Chrome on your phone.</li>
          <li>Open the Chrome menu, then choose <b>Add to Home screen</b> and <b>Install</b>.</li>
        </ol>
        <h2>Send an article</h2>
        <p>Choose <b>Share</b> in any app, then choose <b>Redux</b>. It can take a minute to appear there after you install it.</p>
      </> : <>
        <h2>Put the app on your phone</h2>
        <ol>
          <li>Open this page in Safari on your phone.</li>
          <li>Tap <b>Share</b>, then <b>Add to Home Screen</b>. The app then opens without the browser around it.</li>
          <li>Open it from the Home Screen and sign in once more.</li>
        </ol>
        <h2>Add it to the Share menu</h2>
        <p>An iPhone lets a web app into the Share menu only through a shortcut. You make it once.</p>
        <ol>
          <li>Open the <b>Shortcuts</b> app and tap <b>+</b>. Name the shortcut “Read later”.</li>
          <li>Open its details (the <b>i</b> button) and turn on <b>Show in Share Sheet</b>.</li>
          <li>Add the action <b>Get Contents of URL</b>. Paste this address into its URL field:
            <Copy label="address" text={`${origin}/api/save`} /></li>
          <li>Open the arrow on that action. Set <b>Method</b> to <b>POST</b> and <b>Request Body</b> to <b>JSON</b>.</li>
          <li>Add a <b>Text</b> field. Its name is <b>key</b>. Its value is:
            {key && <Copy label="key" text={key} />}</li>
          <li>Add a second <b>Text</b> field. Its name is <b>url</b>. For its value, choose the variable <b>Shortcut Input</b>.</li>
          <li>Add the action <b>Show Notification</b>. For its text, choose the variable <b>Contents of URL</b>.</li>
        </ol>
        <h2>Send an article</h2>
        <p>Choose <b>Share</b> in any app, then choose <b>Read later</b>. You stay where you are, and a notification tells you that it is saved.</p>
        <p className="quiet">The key can only add links. It cannot open or change your list. It changes when you change your passphrase.</p>
      </>}
      <a className="plain foot" href="/">Back to the app</a>
    </main>
  );
}
