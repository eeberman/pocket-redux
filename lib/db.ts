import { mkdirSync } from "node:fs";

type Row = Record<string, any>;
type Db = { query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }> };

const SCHEMA = [
  `create table if not exists items (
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
    added_at timestamptz not null default now(),
    opened_at timestamptz,
    finished_at timestamptz
  )`,
  `create table if not exists file_chunks (
    item_id text not null references items(id) on delete cascade,
    idx integer not null,
    bytes bytea not null,
    primary key (item_id, idx)
  )`,
];

async function open(): Promise<Db> {
  let db: Db;
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import("pg");
    db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  } else {
    if (process.env.VERCEL) throw new Error("DATABASE_URL is not set.");
    // Same SQL dialect as the hosted copy, stored in a folder, nothing to install.
    const { PGlite } = await import("@electric-sql/pglite");
    const dir = process.env.READER_DATA_DIR || "data/library";
    mkdirSync(dir, { recursive: true });
    db = (await PGlite.create(dir)) as unknown as Db;
  }
  for (const statement of SCHEMA) await db.query(statement);
  return db;
}

// One connection per process, also across hot reloads: PGlite cannot open a folder twice.
const shared = globalThis as { __readerDb?: Promise<Db> };
export async function query(sql: string, params: unknown[] = []): Promise<Row[]> {
  shared.__readerDb ??= open().catch((e) => {
    shared.__readerDb = undefined;
    throw e;
  });
  return (await (await shared.__readerDb).query(sql, params)).rows;
}
