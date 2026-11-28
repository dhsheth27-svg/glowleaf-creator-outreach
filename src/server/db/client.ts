import path from "node:path";
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from "drizzle-orm/pg-core";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import { env } from "../env";
import * as schema from "./schema";

// Neon Pool (WebSocket) in production: it supports real interactive transactions and SELECT … FOR UPDATE,
// which the HTTP driver cannot do (SPEC §3). Without DATABASE_URL we fall back to in-memory Postgres (PGlite)
// so the app still works for a demo — data then lasts only as long as the server instance.

export type Schema = typeof schema;
export type DB = PgDatabase<PgQueryResultHKT, Schema>;
export type Tx = PgTransaction<PgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>;
export type Q = DB | Tx;
export type DbKind = "neon" | "memory";

// Kept on globalThis: API routes and pages are separate bundles, and must share one connection (and one
// in-memory database) per server process.
const store = globalThis as unknown as { __glowleafDb?: Promise<{ db: DB; kind: DbKind }> | null };

const MIGRATIONS = path.join(process.cwd(), "drizzle");

async function connect(): Promise<{ db: DB; kind: DbKind }> {
  if (env.DATABASE_URL) {
    const { Pool, neonConfig } = await import("@neondatabase/serverless");
    const ws = (await import("ws")).default;
    neonConfig.webSocketConstructor = ws;
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    const pool = new Pool({ connectionString: env.DATABASE_URL, max: 5 });
    return { db: drizzle({ client: pool, schema }) as unknown as DB, kind: "neon" };
  }
  return { db: await memoryDb(), kind: "memory" };
}

/** A fresh in-memory Postgres with every migration applied. Used by tests and as the no-database fallback. */
export async function memoryDb(): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const db = drizzle({ client: new PGlite(), schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as DB;
}

export async function getDb(): Promise<DB> {
  store.__glowleafDb ??= connect().catch((err) => {
    store.__glowleafDb = null;
    throw err;
  });
  return (await store.__glowleafDb).db;
}

export async function dbKind(): Promise<DbKind> {
  await getDb();
  return (await store.__glowleafDb!).kind;
}

/** Tests: use this database for everything. */
export function setDbForTests(db: DB) {
  store.__glowleafDb = Promise.resolve({ db, kind: "memory" });
}
