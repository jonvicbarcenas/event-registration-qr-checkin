// One small interface over two Postgres drivers:
//   db.query(sql, params) -> { rows }
//   db.tx(async (q) => ...)   q has the same query() and runs in one transaction
// With DATABASE_URL we use node-postgres. Without it we use PGlite (Postgres
// compiled to WebAssembly) so the app runs with no database server installed.
import { mkdirSync } from 'node:fs';
import { attachDatabasePool } from '@vercel/functions';

import init from '../../db/migrations/001_init.js';

// In order. The name is what gets recorded, so never change it once applied.
const MIGRATIONS = [['001_init', init]];

// Any constant works; it only has to be the same in every instance.
export const SETUP_LOCK = 'SELECT pg_advisory_xact_lock(727001)';

async function createPgDriver(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 10, idleTimeoutMillis: 5000 });
  pool.on('error', (err) => console.error('Postgres pool error:', err.message));
  // Lets Vercel close idle connections before it suspends the function.
  if (process.env.VERCEL) attachDatabasePool(pool);
  return {
    query: (sql, params) => pool.query(sql, params),
    exec: (sql) => pool.query(sql),
    async tx(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // exec() runs a script of several statements; pg's query() does that too.
        const result = await work({
          query: (sql, params) => client.query(sql, params),
          exec: (sql) => client.query(sql),
        });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function createPgliteDriver(dataDir) {
  const { PGlite } = await import('@electric-sql/pglite');
  if (!dataDir.startsWith('memory://')) mkdirSync(dataDir, { recursive: true });
  const lite = await PGlite.create(dataDir);
  return {
    query: (sql, params) => lite.query(sql, params),
    exec: (sql) => lite.exec(sql),
    // PGlite has one connection and queues transactions, so they never interleave.
    tx: (work) => lite.transaction(work),
    close: () => lite.close(),
  };
}

async function migrate(db) {
  await db.tx(async (q) => {
    await q.query(SETUP_LOCK);
    await q.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)');
    const { rows } = await q.query('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.name));
    for (const [name, sql] of MIGRATIONS) {
      if (applied.has(name)) continue;
      // Migrations are trusted source code, so running them as a script is safe.
      await q.exec(sql);
      await q.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
  });
}

export async function openDatabase({ databaseUrl, dataDir }) {
  const db = databaseUrl ? await createPgDriver(databaseUrl) : await createPgliteDriver(dataDir);
  await migrate(db);
  return db;
}
