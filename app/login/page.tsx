"use client";
import { useState } from "react";
import { api } from "../../lib/client/api.ts";

export default function Login() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const passphrase = new FormData(e.currentTarget).get("passphrase");
    setBusy(true); setError(null);
    try {
      await api("login", { method: "POST", json: { passphrase } });
      const next = new URLSearchParams(location.search).get("next") ?? "/";
      // Only a page of this app.
      location.replace(/^\/(?![/\\])/.test(next) ? next : "/");
    } catch (x) { setError((x as Error).message); setBusy(false); }
  };
  return (
    <main className="dark keep">
      <form onSubmit={submit}>
        <label htmlFor="passphrase">Your passphrase</label>
        <input id="passphrase" name="passphrase" type="password" autoComplete="current-password" autoFocus required />
        {error && <p role="alert">{error}</p>}
        <div className="row"><button className="lit" disabled={busy}>Sign in</button></div>
      </form>
    </main>
  );
}
