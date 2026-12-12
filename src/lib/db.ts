import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * SQLite data layer for local development and explicitly approved
 * single-instance deployments. It is not a multi-instance database adapter.
 */
const isProductionRuntime =
  process.env.NODE_ENV === 'production' &&
  process.env.NEXT_PHASE !== 'phase-production-build';

if (isProductionRuntime) {
  if (!process.env.DATABASE_PATH?.trim()) {
    throw new Error('DATABASE_PATH must point to a persistent mounted volume in production.');
  }
  if (process.env.BFO_ALLOW_SQLITE_PRODUCTION !== 'true') {
    throw new Error(
      'SQLite production mode is disabled by default. Set BFO_ALLOW_SQLITE_PRODUCTION=true only for a single-instance deployment with persistent storage.',
    );
  }
}

const DB_FILE = path.resolve(
  process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'bfo.sqlite'),
);

type Db = DatabaseSync;

const g = globalThis as unknown as { __bfoDb?: Db };

function init(): Db {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA synchronous = FULL');
  const schemaPath = path.join(process.cwd(), 'db', 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schema);
  migrate(db);
  return db;
}

/** Additive column migrations (idempotent — safe on every boot). */
function migrate(database: Db): void {
  const cols = (table: string): Set<string> => {
    const rows = database.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return new Set(rows.map((r) => r.name));
  };
  const addCol = (table: string, col: string, ddl: string): void => {
    if (!cols(table).has(col)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  };
  addCol('organizations', 'plan', "plan TEXT NOT NULL DEFAULT 'PLUS'");          // Go | Plus | Pro
  addCol('products', 'barcode', 'barcode TEXT');                                  // EAN/UPC for POS scanning
  addCol('invoices', 'payment_mode', 'payment_mode TEXT');                        // cash/upi/card at checkout
  addCol('purchases', 'supplier_invoice_no', 'supplier_invoice_no TEXT');         // duplicate-invoice detection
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
