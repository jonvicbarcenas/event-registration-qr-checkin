// One small interface over two Postgres drivers:
//   db.query(sql, params) -> { rows }
//   db.tx(async (q) => ...)   q has the same query() and runs in one transaction
// With DATABASE_URL we use node-postgres. Without it we use PGlite (Postgres
// compiled to WebAssembly) so the app runs with no database server installed.
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../db/migrations');

async function createPgDriver(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  pool.on('error', (err) => console.error('Postgres pool error:', err.message));
  return {
    query: (sql, params) => pool.query(sql, params),
    exec: (sql) => pool.query(sql),
    async tx(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work(client);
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
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)');
  const { rows } = await db.query('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.name));
  for (const name of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    if (applied.has(name)) continue;
    const sql = readFileSync(path.join(migrationsDir, name), 'utf8');
    // Migration files are trusted source files, so running them as a script is safe.
    await db.exec(`BEGIN;\n${sql}\nCOMMIT;`);
    await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
  }
}

export async function openDatabase({ databaseUrl, dataDir }) {
  const db = databaseUrl ? await createPgDriver(databaseUrl) : await createPgliteDriver(dataDir);
  await migrate(db);
  return db;
}
