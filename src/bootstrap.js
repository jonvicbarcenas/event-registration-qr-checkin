// Start-up shared by the long-running server and the Vercel function.
import { config } from './config.js';
import { openDatabase } from './db/index.js';
import { seed } from './db/seed-data.js';
import { rollDemoEvents } from './services/events.js';

const ROLL_EVERY = 10 * 60_000;

export async function bootstrap() {
  const db = await openDatabase(config);
  // A brand new database gets the demo data, so a deploy is usable at once.
  if (await seed(db, config.seed)) console.log('Empty database: demo data loaded.');

  // Checked as requests arrive: a serverless function has no reliable timer.
  let rolledAt = 0;
  async function keepDemoCurrent() {
    if (!config.demoMode || Date.now() - rolledAt < ROLL_EVERY) return;
    rolledAt = Date.now();
    await rollDemoEvents(db);
  }
  await keepDemoCurrent();

  return { db, keepDemoCurrent };
}
