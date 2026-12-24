import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export type Stored = { bytes: Uint8Array; tag: string };
/** Thrown when a file changed after it was read. */
export class Conflict extends Error {}

/**
 * Where the library lives: private Vercel Blob storage online, a folder on one computer.
 * `tag` in write(): a string replaces only that version, null only creates, undefined always writes.
 */
export interface Files {
  read(path: string): Promise<Stored | null>;
  write(path: string, bytes: Uint8Array, tag?: string | null): Promise<void>;
  remove(paths: string[]): Promise<void>;
}

export class DiskFiles implements Files {
  private dir: string;
  constructor(dir: string) { this.dir = dir; }
  async read(path: string) {
    try {
      const bytes = new Uint8Array(await readFile(join(this.dir, path)));
      return { bytes, tag: createHash("sha256").update(bytes).digest("hex") };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }
  async write(path: string, bytes: Uint8Array, tag?: string | null) {
    if (tag !== undefined && ((await this.read(path))?.tag ?? null) !== tag) throw new Conflict(path);
    const target = join(this.dir, path), draft = `${target}.${randomUUID()}`;
    await mkdir(dirname(target), { recursive: true });
    // A rename is all or nothing, so a crash cannot leave half a file.
    await writeFile(draft, bytes);
    await rename(draft, target);
  }
  async remove(paths: string[]) {
    for (const p of paths) await rm(join(this.dir, p), { force: true });
  }
}

export class BlobFiles implements Files {
  async read(path: string) {
    const { get } = await import("@vercel/blob");
    // The cache can be a minute old, which would bring back a deleted piece or an old place.
    const found = await get(path, { access: "private", useCache: false });
    if (!found?.stream) return null;
    // A compressed answer has a "weak" tag, W/"…". Conditional writes only match the strong form.
    if (found.blob.etag.startsWith("W/")) console.warn(`Weak tag on ${path}`);
    const tag = found.blob.etag.replace(/^W\//, "");
    return { bytes: new Uint8Array(await new Response(found.stream).arrayBuffer()), tag };
  }
  async write(path: string, bytes: Uint8Array, tag?: string | null) {
    const { put, BlobPreconditionFailedError } = await import("@vercel/blob");
    try {
      await put(path, Buffer.from(bytes), {
        access: "private", contentType: "application/octet-stream",
        allowOverwrite: tag !== null, ...(tag ? { ifMatch: tag } : {}),
      });
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError || (tag === null && /already exists/i.test((e as Error).message))) {
        console.warn(`Conflict on ${path}: expected ${tag}`);
        throw new Conflict(path);
      }
      throw e;
    }
  }
  async remove(paths: string[]) {
    if (!paths.length) return;
    const { del } = await import("@vercel/blob");
    await del(paths);
  }
}

export const files: Files = process.env.VERCEL ? new BlobFiles() : new DiskFiles(process.env.READER_DATA_DIR || "data");
