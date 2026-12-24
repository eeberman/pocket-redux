import { cleanUrl } from "./url.ts";

const POST = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/\w+\/status\/(\d+)/i;
export type Post = { article: string | null; html: string; author: string };

/** The links in a post, without its pictures and without the link to the post itself. */
export function postLinks(html: string): string[] {
  const body = html.match(/<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "";
  return [...body.matchAll(/<a[^>]+href="(https:\/\/t\.co\/\w+)[^"]*"[^>]*>([^<]*)/g)].filter(([, , text]) => !/^pic\.(twitter|x)\.com/.test(text)).map(([, href]) => href);
}

/** t.co answers with a redirect, or with a small page whose title is the address. */
async function follow(short: string): Promise<string | null> {
  const res = await fetch(short, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
  return res.headers.get("location") ?? (await res.text()).match(/<title>(https?:[^<]+)<\/title>/)?.[1]?.replace(/&amp;/g, "&") ?? null;
}

/** A post on X is mostly a pointer. This finds what it points to. Null if the address is not a post, or X does not answer. */
export async function readPost(url: string): Promise<Post | null> {
  const id = url.match(POST)?.[1];
  if (!id) return null;
  try {
    // X's public service for showing a post on another website.
    const ask = new URL("https://publish.twitter.com/oembed");
    ask.search = new URLSearchParams({ url: `https://twitter.com/i/status/${id}`, omit_script: "1", dnt: "true" }).toString();
    const res = await fetch(ask, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`oEmbed ${res.status}`);
    const { html, author_name: author } = (await res.json()) as { html: string; author_name: string };
    const targets: string[] = [];
    for (const link of postLinks(html)) {
      const to = await follow(link).catch(() => null);
      const clean = to && cleanUrl(to);
      if (clean) targets.push(clean);
    }
    const article = targets.find((t) => !/^https?:\/\/(www\.)?(x|twitter)\.com\//i.test(t)) ?? null;
    console.log(`Post ${id}: ${targets.length} links, ${article ? `follows ${new URL(article).hostname}` : "no article"}`);
    return { article, html, author };
  } catch (e) { console.warn(`Post ${id} not read: ${(e as Error).message}`); return null; }
}
