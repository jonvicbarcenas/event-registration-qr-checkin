// npm run seed          load demo data into an empty database
// npm run seed:reset    delete all data first
import { config } from '../config.js';
import { openDatabase } from './index.js';
import { seed } from './seed-data.js';
import * as staff from '../repositories/staff.js';

const db = await openDatabase(config);
try {
  if (process.argv.includes('--reset')) {
    await db.exec('TRUNCATE audit_logs, registrations, events, sessions, staff_users RESTART IDENTITY CASCADE');
  }
  if (await staff.count(db)) {
    console.log('The database already has data. Run "npm run seed:reset" to replace it.');
  } else {
    await seed(db, config.seed);
    console.log('Demo data loaded.');
  }
} finally {
  await db.close();
}
