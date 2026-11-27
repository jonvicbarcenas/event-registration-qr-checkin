import { config } from './config.js';
import { bootstrap } from './bootstrap.js';
import { createApp } from './create-app.js';

const { db, keepDemoCurrent } = await bootstrap();
setInterval(() => keepDemoCurrent().catch((err) => console.error(err)), 10 * 60_000).unref();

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
