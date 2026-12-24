import { CHUNK, type Item, type ItemWithText, type Slip } from "../types.ts";

/** The version that the server runs, as the last list told it. */
export let liveVersion: string | null = null;

export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, json === undefined ? rest : { ...rest, body: JSON.stringify(json), headers: { "content-type": "application/json" } });
  } catch {
    throw new Error("The app could not reach its server. Check your connection.");
  }
  liveVersion = res.headers.get("x-app-version") || liveVersion;
  if (res.status === 401 && path !== "login") {
    // After sign-in, a shared link still gets saved.
    const here = location.pathname + location.search;
    location.assign(here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`);
    throw new Error("Sign in first.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "The app had a problem. Try again.");
  return body as T;
}
export const list = () => api<Item[]>("items");
export const load = (id: string) => api<ItemWithText>(`items/${id}`);
export const patch = (id: string, json: object, keepalive = false) => api(`items/${id}`, { method: "PATCH", json, keepalive });
export const remove = (id: string) => api(`items/${id}`, { method: "DELETE" });
export const save = (url: string, title?: string, again = false) => api<{ item: Item; already: boolean }>("save", { method: "POST", json: { url, title, again } });
export const slips = () => api<Slip[]>("slips");
export const addSlip = (itemId: string, text: string) => api("slips", { method: "POST", json: { itemId, text } });
export const removeSlip = (id: string) => api(`slips?id=${id}`, { method: "DELETE" });

export async function upload(id: string, bytes: Uint8Array): Promise<void> {
  for (let i = 0; i * CHUNK < bytes.length; i++)
    await api(`items/${id}/file?chunk=${i}`, { method: "PUT", body: bytes.slice(i * CHUNK, (i + 1) * CHUNK) });
}
export async function download(id: string, version = ""): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for (let i = 0; ; i++) {
    const res = await fetch(`/api/items/${id}/file?chunk=${i}${version && `&v=${version}`}`);
    if (res.status === 204) break;
    if (!res.ok) throw new Error("The file could not be loaded. Try again.");
    parts.push(new Uint8Array(await res.arrayBuffer()));
  }
  if (!parts.length) throw new Error("The file is missing. Delete this item and add the file again.");
  return new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
}
