import { config } from './config.js';
import { openDatabase } from './db/index.js';
import { seed } from './db/seed-data.js';
import { rollDemoEvents } from './services/events.js';
import * as staff from './repositories/staff.js';
import { createApp } from './app.js';

const db = await openDatabase(config);

// A brand new database gets the demo data, so a deploy is usable immediately.
if (!(await staff.count(db))) {
  await seed(db, config.seed);
  console.log('Empty database: demo data loaded.');
}

if (config.demoMode) {
  await rollDemoEvents(db);
  setInterval(() => rollDemoEvents(db).catch((err) => console.error(err)), 10 * 60_000).unref();
}

const server = createApp(db).listen(config.port, () => {
  console.log(`Door List running at ${config.baseUrl}`);
  console.log(config.databaseUrl ? 'Database: Postgres' : `Database: embedded Postgres in ${config.dataDir}`);
});

// Close the database cleanly so the embedded data directory is not left mid-write.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
    server.closeAllConnections();
  });
}
