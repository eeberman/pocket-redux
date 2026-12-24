import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Conflict, DiskFiles } from "../lib/files.ts";
import { Library } from "../lib/library.ts";

const inFolder = async (job: (files: DiskFiles) => Promise<void>) => {
  const dir = await mkdtemp(join(tmpdir(), "reader-"));
  try { await job(new DiskFiles(dir)); } finally { await rm(dir, { recursive: true }); }
};
const bytes = (s: string) => new TextEncoder().encode(s);

test("a write to an old version is refused", () => inFolder(async (files) => {
  await files.write("a", bytes("1"), null);
  await assert.rejects(files.write("a", bytes("x"), null), Conflict);
  const { tag } = (await files.read("a"))!;
  await files.write("a", bytes("2"), tag);
  await assert.rejects(files.write("a", bytes("3"), tag), Conflict);
  assert.equal(new TextDecoder().decode((await files.read("a"))!.bytes), "2");
}));
test("two devices that write at the same time both keep their change", () => inFolder(async (files) => {
  // The disk check and the write are two steps, so a gate makes them one, as they are in the online storage.
  let gate: Promise<unknown> = Promise.resolve();
  const strict = { read: files.read.bind(files), remove: files.remove.bind(files),
    write: (p: string, b: Uint8Array, t?: string | null) => { const j = gate.then(() => files.write(p, b, t)); gate = j.catch(() => {}); return j; } };
  const phone = new Library(strict), laptop = new Library(strict);
  const add = (l: Library, id: string) => l.change(({ slips }) => { slips.push({ id, itemId: "i", text: id, createdAt: "" }); });
  await Promise.all([1, 2, 3, 4].flatMap((n) => [add(phone, `p${n}`), add(laptop, `l${n}`)]));
  assert.equal((await phone.read()).slips.length, 8);
}));
