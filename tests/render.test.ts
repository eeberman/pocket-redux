import assert from "node:assert/strict";
import { createServer } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { test } from "node:test";
import { extract } from "../lib/extract.ts";
import { openGate } from "../lib/gate.ts";
import { canRender, render } from "../lib/render.ts";

test("the gate refuses private addresses, by name and by number", async () => {
  const gate = await openGate();
  const ask = (line: string) => new Promise<string>((done) => {
    const s = connect(Number(new URL(gate.address).port), "127.0.0.1", () => s.write(`${line}\r\nHost: x\r\n\r\n`));
    s.once("data", (d) => { done(d.toString().split("\r\n")[0]); s.destroy(); });
  });
  for (const host of ["127.0.0.1:80", "169.254.169.254:80", "[::1]:443", "localhost:4747", "10.0.0.8:443"])
    assert.match(await ask(`CONNECT ${host} HTTP/1.1`), /403/, host);
  assert.match(await ask("GET http://169.254.169.254/latest/meta-data HTTP/1.1"), /403/);
  gate.close();
});

test("the browser takes stills, and cannot reach this computer", { skip: !canRender() && "Set READER_CHROME to a Chrome program" }, async () => {
  let reached = 0;
  const secret = createServer((_, res) => { reached++; res.end("secret"); });
  await new Promise<void>((done) => secret.listen(0, "127.0.0.1", done));
  const port = (secret.address() as AddressInfo).port;
  const p = `<p>${"A long paragraph, with commas, for readers. ".repeat(15)}</p>`;
  const page = await render("https://a.example/z", `<html><body>
    <div style="position:fixed;inset:0;background:#fff" class="cookies">Accept our cookies</div>
    <main><article><h1>Wheels</h1>${p}<div><canvas id="c" width="500" height="300"></canvas><input type="range"><span>Turn the wheel</span></div>${p}
    <canvas id="empty" width="500" height="300"></canvas>${p}
    <div id="late"></div>${p}<iframe src="http://127.0.0.1:${port}/frame" width="600" height="300" title="A frame"></iframe>${p}</article></main>
    <script>
      const x = c.getContext("2d"); for (let i = 0; i < 40; i++) { x.fillStyle = "hsl(" + i * 9 + " 80% 50%)"; x.fillRect(i * 12, i * 7, 60, 40); }
      late.innerHTML = '<svg width="500" height="200" aria-label="Sales by year">' + Array.from({ length: 20 }, (_, i) => '<rect x="' + i * 25 + '" y="' + i * 8 + '" width="20" height="200"/>').join("") + "</svg>";
      fetch("http://127.0.0.1:${port}/").catch(() => {});
    </script></body></html>`);
  secret.close();
  const { html } = extract(page.html, page.url);
  assert.equal(reached, 0);
  assert.equal(page.stills.size, 2);
  assert.match(html!, /The original is interactive/);
  assert.match(html!, /alt="Sales by year"/);
  assert.equal(html!.match(/<aside>/g)?.length, 2, "the empty canvas and the blocked frame each leave a note");
  assert.doesNotMatch(html!, /cookies|Turn the wheel/);
});

test("the next story that a page adds is not part of this one", { skip: !canRender() }, async () => {
  const p = (w: string) => `<p>${`${w} paragraph, with commas, for readers. `.repeat(20)}</p>`;
  const page = await render("https://a.example/story", `<html><head><title>Mine</title></head><body><main id="m"><article>${p("Mine").repeat(12)}</article></main>
    <script>let n = 0; addEventListener("scroll", () => { if (scrollY + innerHeight > document.documentElement.scrollHeight - 900 && n++ < 9) m.insertAdjacentHTML("beforeend", "<article>" + ${JSON.stringify(p("Other").repeat(12))} + "</article>"); });</script></body></html>`);
  const { html } = extract(page.html, page.url);
  assert.match(html!, /Mine paragraph/);
  assert.doesNotMatch(html!, /Other paragraph/);
});

test("small icons go, and small symbols in a sentence and real pictures stay", { skip: !canRender() }, async () => {
  const pic = (id: string, size: number) => `<img alt="${id}" width="${size}" height="${size}" src="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="red"/></svg>`)}">`;
  const p = `<p>${"A paragraph, with commas, for readers. ".repeat(20)}</p>`;
  const page = await render("https://a.example/icons", `<html><body><article>${p}<ul><li>${pic("fire", 24)}</li><li>${pic("face", 40)} Kent Babb, December 15, 2026, 6:00 in the morning</li></ul><div style="display:none">${pic("wow", 80)}</div><p>The rate of change is written as ${pic("symbol", 20)} in this text.</p><figure>${pic("photo", 400)}</figure>${p}</article></body></html>`);
  assert.doesNotMatch(page.html, /alt="(fire|face|wow)"/);
  assert.match(page.html, /alt="symbol"/);
  assert.match(page.html, /alt="photo"/);
});
