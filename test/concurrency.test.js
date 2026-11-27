// Simultaneous requests. The embedded database runs transactions one at a time,
// so run this against a real server as well: TEST_DATABASE_URL=... npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, person } from './helpers.js';

let app;
before(async () => {
  app = await startApp();
});
after(() => app.stop());

// Open the pool's connections first. Otherwise one request can finish while the
// others are still connecting, and the test passes without proving anything.
const warmUp = () => Promise.all(Array.from({ length: 10 }, () => app.db.query('SELECT pg_sleep(0.1)')));

test('20 people race for the last spot: exactly one gets it', async () => {
  const clinic = await app.event('Mobile UI Clinic');
  await app.db.query('UPDATE events SET capacity = 1 WHERE id = $1', [clinic.id]);
  for (let round = 0; round < 5; round++) {
    await app.db.query('DELETE FROM registrations WHERE event_id = $1', [clinic.id]);
    await warmUp();
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, n) => app.client().post(`/events/${clinic.id}/register`, person(n))),
    );
    assert.equal(responses.filter((r) => r.status === 303).length, 1);
    assert.equal(responses.filter((r) => r.status === 409).length, 19);
    const { n } = await app.one('SELECT COUNT(*)::int AS n FROM registrations WHERE event_id = $1', [clinic.id]);
    assert.equal(n, 1);
  }
});

test('the same email submitted 10 times at once registers once', async () => {
  const meetup = await app.event('Cebu Dev Meetup 2026');
  const responses = await Promise.all(
    Array.from({ length: 10 }, () => app.client().post(`/events/${meetup.id}/register`, person('same'))),
  );
  assert.equal(responses.filter((r) => r.status === 303).length, 1);
});

test('10 devices scan one ticket at once: only one says "Checked in"', async () => {
  const meetup = await app.event('Cebu Dev Meetup 2026');
  const { ticket_code } = await app.one(
    `SELECT ticket_code FROM registrations WHERE event_id = $1 AND status = 'confirmed' LIMIT 1`,
    [meetup.id],
  );
  const devices = await Promise.all(Array.from({ length: 10 }, () => app.signedIn('door')));
  const results = await Promise.all(devices.map((d) => d.scan(meetup.id, ticket_code)));
  assert.equal(results.filter((r) => r.kind === 'checked_in').length, 1);
  assert.equal(results.filter((r) => r.kind === 'already').length, 9);
});
