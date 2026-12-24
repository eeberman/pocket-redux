import { assertPublic } from "./url.ts";

const MAX_BYTES = 60 * 1024 * 1024;
// Many publishers send an error to clients that do not look like a browser.
export const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const HEADERS = {
  "user-agent": BROWSER,
  accept: "text/html,application/xhtml+xml,application/pdf,application/epub+zip;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
};

export type Page =
  | { type: "html"; html: string; url: string }
  | { type: "pdf" | "epub"; bytes: Uint8Array; url: string };

export async function fetchPage(address: string): Promise<Page> {
  let url = new URL(address);
  const signal = AbortSignal.timeout(25_000);
  for (let hop = 0; hop < 8; hop++) {
    await assertPublic(url);
    const res = await fetch(url, { headers: HEADERS, redirect: "manual", signal });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      await res.body?.cancel();
      url = new URL(next, url);
      continue;
    }
    if (!res.ok) throw new Error(`The site refused the request (${res.status}).`);
    const bytes = await readCapped(res);
    const type = res.headers.get("content-type") ?? "";
    const head = String.fromCharCode(...bytes.subarray(0, 5));
    if (head === "%PDF-") return { type: "pdf", bytes, url: url.href };
    if (/epub/.test(type)) return { type: "epub", bytes, url: url.href };
    if (type && !/html|xml|text\/plain/.test(type)) throw new Error("This type of file cannot be read from a link. Add it as a file.");
    let html = decode(bytes, type);
    if (/text\/plain/.test(type))
      html = html.split(/\n\s*\n/).map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`).join("");
    return { type: "html", html, url: url.href };
  }
  throw new Error("The link redirects too many times.");
}

async function readCapped(res: Response): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body ?? []) {
    size += part.length;
    if (size > MAX_BYTES) throw new Error("The file is larger than 60 MB.");
    parts.push(part);
  }
  return new Uint8Array(Buffer.concat(parts));
}

export function decode(bytes: Uint8Array, contentType: string): string {
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const charset = contentType.match(/charset=["']?([\w-]+)/i)?.[1] ?? start.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? "utf-8";
  try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
