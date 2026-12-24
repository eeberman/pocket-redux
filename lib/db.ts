import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

type Row = Record<string, any>;

const SCHEMA = `
  create table if not exists items (
    id text primary key,
    kind text not null,
    status text not null,
    url text unique,
    title text not null,
    author text, site text, excerpt text, lang text,
    words integer not null default 0,
    pages integer not null default 0,
    error text,
    html text,
    position jsonb,
    progress double precision not null default 0,
    kept text,
    added_at timestamptz not null default now(),
    opened_at timestamptz,
    finished_at timestamptz,
    dropped_at timestamptz
  );
  create table if not exists file_chunks (
    item_id text not null references items(id) on delete cascade,
    idx integer not null,
    bytes bytea not null,
    primary key (item_id, idx)
  );
  create table if not exists slips (
    id text primary key,
    item_id text references items(id) on delete set null,
    text text not null,
    created_at timestamptz not null default now()
  );`;

async function open(): Promise<PGlite> {
  const dir = process.env.READER_DATA_DIR || "data/library";
  mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(dir);
  await db.exec(SCHEMA);
  return db;
}

// One connection per process, also across hot reloads: PGlite cannot open a folder twice.
const shared = globalThis as { __readerDb?: Promise<PGlite> };
export async function query(sql: string, params: unknown[] = []): Promise<Row[]> {
  shared.__readerDb ??= open().catch((e) => {
    shared.__readerDb = undefined;
    throw e;
  });
  return (await (await shared.__readerDb).query<Row>(sql, params)).rows;
}
