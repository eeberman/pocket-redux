import assert from "node:assert/strict";
import { test } from "node:test";
import { guard, signIn } from "../lib/auth.ts";
import { extract } from "../lib/extract.ts";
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
