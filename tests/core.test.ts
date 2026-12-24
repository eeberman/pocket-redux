import assert from "node:assert/strict";
import { test } from "node:test";
import { guard, signIn, isSaveKey, saveKey } from "../lib/auth.ts";
import { postLinks } from "../lib/post.ts";
import { nameOf } from "../lib/items.ts";
import { extract, withoutSite } from "../lib/extract.ts";
import { decode } from "../lib/fetch-page.ts";
import { assertPublic, cleanUrl, isPrivateAddress } from "../lib/url.ts";

test("one article has one address", () => {
  assert.equal(cleanUrl("https://a.com/x?utm_source=t&id=3&fbclid=9#top"), "https://a.com/x?id=3");
  assert.equal(cleanUrl("Great read https://a.com/x"), "https://a.com/x");
  assert.equal(cleanUrl("a.com/x"), "https://a.com/x");
  assert.equal(cleanUrl("javascript:alert(1)"), null);
  assert.equal(cleanUrl("just words"), null);
});
test("links cannot reach the private network", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "169.254.169.254", "172.20.0.1", "::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1"]) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ["93.184.216.34", "2606:4700::1111"]) assert.ok(!isPrivateAddress(ip), ip);
  await assert.rejects(assertPublic(new URL("http://2130706433/")));
  await assert.rejects(assertPublic(new URL("http://localhost:4747/")));
});
test("an article keeps its text and absolute addresses, and loses the page around it", () => {
  const p = "<p>" + "The long sentence of this article goes on, with commas, for a while. ".repeat(12) + "</p>";
  const out = extract(`<html lang="en"><head><title>A Title</title></head><body><nav><a href="/x">Menu item</a></nav><article><h1>A Title</h1>${p}<p><a href="/next">more</a> and words</p><img src="s.gif" data-src="/pic.jpg">${p}</article></body></html>`, "https://www.site.com/a/b");
  assert.equal(out.title, "A Title");
  assert.match(out.html!, /https:\/\/www\.site\.com\/next/);
  assert.match(out.html!, /https:\/\/www\.site\.com\/pic\.jpg/);
  assert.doesNotMatch(out.html!, /Menu item/);
  assert.ok(out.words > 200);
});
test("a page without an article is reported, not saved as empty", () => {
  assert.equal(extract("<html><body><div>Please sign in.</div></body></html>", "https://a.com/").html, null);
});
test("a page of files names each file by its row, and keeps its own text", () => {
  const row = (when: string, name: string, f: string) => `<div><div>${when}</div><div><a href="/s/${f}.pdf">${name}</a></div></div>`;
  const out = extract(`<html><head><title>Talks</title></head><body><nav><a href="/cv.pdf">CV</a></nav><main><h1>Talks</h1><p>${"Twice a year I give a talk about the trends. ".repeat(8)}</p>
    ${row("2026 Spring", "The big one", "a")}${row("2025 Spring", "The big one", "b")}<script>x()</script></main></body></html>`, "https://a.com/talks");
  assert.deepEqual(out.files, [{ url: "https://a.com/s/a.pdf", title: "2026 Spring The big one" }, { url: "https://a.com/s/b.pdf", title: "2025 Spring The big one" }]);
  assert.match(out.html!, /Twice a year/);
  assert.doesNotMatch(out.html!, /x\(\)/);
});
test("an academic page offers its paper", () => {
  const out = extract(`<html><head><meta name="citation_pdf_url" content="https://x.org/pdf/12"></head><body><main><h1>On Bridges</h1><p>Short.</p></main></body></html>`, "https://x.org/abs/12");
  assert.deepEqual(out.files, [{ url: "https://x.org/pdf/12", title: "On Bridges" }]);
});
test("old character sets are decoded", () => {
  assert.equal(decode(new Uint8Array([0x93, 0x68, 0x69, 0x94]), "text/html; charset=windows-1252"), "“hi”");
});
const h = guard<undefined>(async () => new Response("ok"));
const status = async (headers: Record<string, string>) => (await h(new Request("http://x/", { headers }), undefined)).status;
const env = async (vars: Record<string, string>, job: () => Promise<void>) => {
  Object.assign(process.env, vars);
  try { await job(); } finally { for (const k in vars) delete process.env[k]; }
};
test("without a passphrase, only this computer gets in", async () => {
  assert.equal(await status({ host: "localhost:4747", "sec-fetch-site": "same-origin" }), 200);
  assert.equal(await status({ host: "evil.com:4747" }), 401);
  assert.equal(await status({ host: "localhost:4747", "sec-fetch-site": "cross-site" }), 403);
  await env({ VERCEL: "1" }, async () => assert.equal(await status({ host: "localhost" }), 401));
});
test("online, only the right passphrase gets in", async () => {
  await env({ VERCEL: "1", READER_PASSPHRASE: "correct horse battery" }, async () => {
    assert.equal(await status({ host: "app.test" }), 401);
    assert.equal(await status({ host: "localhost", cookie: "reader_session=wrong" }), 401);
    assert.ok("error" in signIn("wrong") && "error" in signIn(undefined));
    const ok = signIn("correct horse battery");
    assert.ok("cookie" in ok && /HttpOnly; SameSite=Lax/.test(ok.cookie) && /Secure/.test(ok.cookie));
    assert.equal(await status({ host: "app.test", cookie: ok.cookie.split(";")[0] }), 200);
    assert.equal(await status({ host: "app.test", cookie: ok.cookie.split(";")[0], "sec-fetch-site": "cross-site" }), 403);
  });
  await env({ READER_PASSPHRASE: "short" }, async () => { assert.ok("error" in signIn("short")); assert.equal(await status({ host: "localhost" }), 401); });
});
const page = (body: string) => extract(`<html><head><title>T</title></head><body><main>${`<div><p>${"A long paragraph, with commas, that reads like an article. ".repeat(12)}</p></div>`.repeat(3)}${body}<p>${"The last part, which closes the piece. ".repeat(8)}</p></main></body></html>`, "https://a.com/x").html!;
test("section headings survive layout class names, and keep their link address", () => {
  const out = page(`<div class="scroll-mt-4 md:hidden" id="one"><div><h2><span>1. The start</span></h2></div></div><p>${"Words, and more words. ".repeat(10)}</p>`);
  assert.match(out, /<h2 id="one"[^>]*><span>1\. The start<\/span><\/h2>/);
});
test("a row of pictures without words stays, once each", () => {
  const img = (n: number) => `<div><img src="/${n}.jpg"></div>`;
  assert.deepEqual([...page(`<div><button></button><div>${img(1)}${img(2)}${img(3)}${img(1)}</div></div>`).matchAll(/\/(\d)\.jpg/g)].map((m) => m[1]), ["1", "2", "3"]);
});
test("a recording becomes a link, and a chart leaves a note with its name", () => {
  const out = page(`<section><div><button><svg></svg></button><span>Listen</span></div><audio><source src="/song.mp3"></audio></section>
    <figure aria-label="Sales over time"><figcaption><p>Sales over time</p></figcaption><svg>${"<circle></circle>".repeat(30)}</svg></figure>`);
  assert.match(out, /href="https:\/\/a\.com\/song\.mp3"/);
  assert.match(out, /<aside>A chart is here.*Sales over time/s);
  assert.doesNotMatch(out, /\[\[reader/);
});
test("a cut-off article says so, and a whole one does not", () => {
  assert.match(page("<p>x</p>").replace(/$/, ""), /closes the piece/);
  assert.doesNotMatch(page("<p>x</p>"), /free text ends/);
  const cut = extract(`<html><body><article>${`<p>${"A long paragraph, with commas, for readers. ".repeat(15)}</p>`.repeat(4)}<h2>Subscribe for free to continue reading</h2></article></body></html>`, "https://a.com/y");
  assert.match(cut.html!, /free text ends here/);
});
test("footnotes outside the article come back, and hidden slides stay", () => {
  const p = `<p>${"A long paragraph, with commas, for readers. ".repeat(15)}</p>`;
  const out = extract(`<html><body><main><article>${p}<p>A claim that needs a source, as they do.<a href="#fn1">1</a></p>${p}
    <div><div aria-hidden="false"><h3>Step one</h3><p>The first thing that happened, in short.</p></div><div aria-hidden="true"><h3>Step two</h3><p>The second thing that happened, in short.</p></div></div>${p}</article>
    <footer class="footer"><ol><li id="fn1">The source of the claim, with its page.</li></ol></footer></main></body></html>`, "https://a.com/z").html!;
  assert.match(out, /<h2>Notes<\/h2><div id="fn1">The source of the claim/);
  assert.match(out, /Step two/);
});

test("a post gives its links, but not its pictures or its own address", () => {
  assert.deepEqual(postLinks(`<blockquote class="twitter-tweet"><p lang="en">New research <a href="https://t.co/abc123">https://t.co/abc123</a> <a href="https://t.co/pic99">pic.twitter.com/pic99</a></p>&mdash; A <a href="https://twitter.com/a/status/1?ref_src=x">Dec 1</a></blockquote>`), ["https://t.co/abc123"]);
});

test("figures that the extractor drops come back in their place", () => {
  const p = (n: number) => `<p>${`Paragraph ${n}, with commas, for the readers of it. `.repeat(12)}</p>`;
  const fig = (n: string, cap = "") => `<div class="media-column"><figure><img src="/${n}.png">${cap}</figure></div>`;
  const { html } = extract(`<html><body><main><article>${p(1)}${fig("one")}${fig("two")}${p(2)}${fig("three", "<figcaption>Three</figcaption>")}</article>
    <div class="related-media"><a href="/other"><figure><img src="/teaser.png"></figure></a></div></main></body></html>`, "https://a.com/z");
  const order = [...html!.matchAll(/Paragraph (\d), with commas, for the readers of it\. Paragraph|\/(\w+)\.png/g)].map((m) => m[1] ?? m[2]);
  assert.deepEqual(order.filter((x, i) => x !== order[i - 1]), ["1", "one", "two", "2", "three"]);
});

test("a page without a title gets a readable name", () => {
  assert.equal(nameOf("https://www.nytimes.com/interactive/2026/12/14/opinion/ai-college-education.html?x=1"), "Ai college education");
  assert.equal(nameOf("https://a.com/p"), "a.com/p");
});

test("a side box with only a photo is a figure, and other side boxes are not", () => {
  const p = `<p>${"A long paragraph, with commas, for readers. ".repeat(15)}</p>`;
  const { html } = extract(`<html><body><article>${p}<aside class="inline-photo"><img src="/stone.jpg"><span>The stones. Photo by A. Person</span></aside>${p}
    <aside class="related"><h3>More stories</h3><a href="/x"><img src="/teaser.jpg"></a></aside>${p}</article></body></html>`, "https://a.com/z");
  assert.match(html!, /stone\.jpg[^]*The stones/);
  assert.doesNotMatch(html!, /teaser/);
});

test("photos are found behind an empty advertisement, with the address on a source", () => {
  const p = `<p>${"A long paragraph, with commas, for readers. ".repeat(15)}</p>`;
  const { html } = extract(`<html><body><article class="ad"></article><article>${p}<aside class="inline"><figure><picture><source data-srcset="/s.jpg?w=570, /s.jpg?w=1140 2x"><img class="lazyload"></picture><figcaption>The quarry</figcaption></figure></aside>${p}</article></body></html>`, "https://a.com/z");
  assert.match(html!, /https:\/\/a\.com\/s\.jpg\?w=570[^]*The quarry/);
});

test("the name of the site leaves the title, and a real subtitle stays", () => {
  assert.equal(withoutSite("A cheating scandal at the Championship - ESPN", ["ESPN.com", "espn.com"]), "A cheating scandal at the Championship");
  assert.equal(withoutSite("The long game - a history", ["ESPN.com"]), "The long game - a history");
});

test("the block with the author and date goes, and the author's name stays known", () => {
  const p = `<p>${"A long paragraph, with commas, for readers. ".repeat(15)}</p>`;
  const page = extract(`<html><head><meta name="author" content="Kent B"></head><body><article><div class="article-meta"><ul class="authors"><li>Kent B, Dec 15 <a href="#">Close</a><ul>Kent B is an award-winning reporter</ul></li></ul></div>${p}${p}</article></body></html>`, "https://a.com/z");
  assert.doesNotMatch(page.html!, /award-winning/);
  assert.equal(page.author, "Kent B");
});

test("the save key adds links and is not the passphrase", () => {
  const before = process.env.READER_PASSPHRASE;
  process.env.READER_PASSPHRASE = "four random words here";
  const key = saveKey()!;
  assert.equal(key.length, 32);
  assert.ok(isSaveKey(key) && isSaveKey(` ${key}\n`));
  assert.ok(!isSaveKey("four random words here") && !isSaveKey("") && !isSaveKey(null));
  process.env.READER_PASSPHRASE = "another long passphrase";
  assert.ok(!isSaveKey(key));
  if (before === undefined) delete process.env.READER_PASSPHRASE; else process.env.READER_PASSPHRASE = before;
  if (before === undefined) assert.ok(!isSaveKey(key));
});
