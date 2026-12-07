import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * SQLite data layer using Node's built-in `node:sqlite` (DatabaseSync).
 * Zero native dependencies — the schema is PostgreSQL-portable SQL.
 */

const DB_FILE =
  process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'bfo.sqlite');

type Db = DatabaseSync;

const g = globalThis as unknown as { __bfoDb?: Db };

function init(): Db {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA synchronous = NORMAL');
  const schemaPath = path.join(process.cwd(), 'db', 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schema);
  return db;
}

export const db: Db = g.__bfoDb ?? (g.__bfoDb = init());

/** Run a function inside a transaction (auto-rollback on throw). */
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    throw e;
  }
}
