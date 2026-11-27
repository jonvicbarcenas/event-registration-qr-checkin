// Starts the real app on a random port with a throwaway database.
// Set TEST_DATABASE_URL to run against a Postgres server (its tables are wiped).
import { mkdtempSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const outbox = mkdtempSync(path.join(tmpdir(), 'doorlist-mail-'));
process.env.APP_SECRET ??= 'test-secret';
process.env.RATE_LIMITS ??= 'off';
process.env.MAIL_OUTBOX_DIR = outbox;
delete process.env.SMTP_URL;
delete process.env.MAILTRAP_API_TOKEN;

const { openDatabase } = await import('../src/db/index.js');
const { seed } = await import('../src/db/seed-data.js');
const { createApp } = await import('../src/create-app.js');

export const passwords = { organizerPassword: 'organizer-test-pass', doorPassword: 'door-test-pass' };

export async function startApp() {
  const url = process.env.TEST_DATABASE_URL;
  const db = await openDatabase({ databaseUrl: url, dataDir: 'memory://' });
  if (url) await db.exec('TRUNCATE audit_logs, registrations, events, sessions, staff_users RESTART IDENTITY CASCADE');
  await seed(db, passwords);
  const server = createApp(db).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;

  const one = async (sql, params) => (await db.query(sql, params)).rows[0];

  return {
    db,
    base,
    one,
    outbox: () =>
      existsSync(outbox) ? readdirSync(outbox).map((f) => readFileSync(path.join(outbox, f), 'utf8')) : [],
    event: (title) => one('SELECT * FROM events WHERE title = $1', [title]),
    client: () => client(base),
    async signedIn(username = 'organizer') {
      const c = client(base);
      const password = username === 'organizer' ? passwords.organizerPassword : passwords.doorPassword;
      await c.post('/staff/login', { username, password });
      return c;
    },
    async stop() {
      server.closeAllConnections();
      server.close();
      await db.close();
    },
  };
}

// A tiny browser: keeps the session cookie and does not follow redirects.
function client(base) {
  let cookie = '';
  async function request(url, { method = 'GET', form, json, headers = {} } = {}) {
    const response = await fetch(base + url, {
      method,
      redirect: 'manual',
      headers: {
        ...(cookie && { cookie }),
        ...(json && { 'content-type': 'application/json', accept: 'application/json' }),
        ...headers,
      },
      body: form ? new URLSearchParams(form) : json ? JSON.stringify(json) : undefined,
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const bytes = Buffer.from(await response.arrayBuffer());
    return {
      status: response.status,
      location: response.headers.get('location'),
      headers: response.headers,
      bytes,
      text: bytes.toString('utf8'),
      get json() {
        return JSON.parse(bytes.toString('utf8'));
      },
    };
  }
  return {
    request,
    get: (url, headers) => request(url, { headers }),
    post: (url, form = {}, headers) => request(url, { method: 'POST', form, headers }),
    scan: async (eventId, code) =>
      (await request(`/staff/checkin/${eventId}`, { method: 'POST', json: { code } })).json,
  };
}

export const person = (n, overrides = {}) => ({
  fullName: `Test Person ${n}`,
  email: `test${n}@example.com`,
  mobile: '09171234567',
  intent: 'register',
  ...overrides,
});

export const codeFrom = (location) => decodeURIComponent(location.match(/\/t\/([^?]+)/)[1]);
