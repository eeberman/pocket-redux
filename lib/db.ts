import { mkdirSync } from "node:fs";

type Row = Record<string, any>;
type Db = { query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }> };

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

async function open(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 3 });
    // The database may close an idle connection. The next query opens a new one.
    pool.on("error", (e) => console.error("Database connection closed:", e.message));
    // The lock stops two new servers from creating the tables at the same moment.
    await pool.query(`begin; select pg_advisory_xact_lock(4747); ${SCHEMA} commit;`);
    return pool;
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set. Connect a database to this project.");
  // On one computer: the same SQL dialect, stored in a folder, with nothing to install.
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.READER_DATA_DIR || "data/library";
  mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(dir);
  await db.exec(SCHEMA);
  return db as Db;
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
