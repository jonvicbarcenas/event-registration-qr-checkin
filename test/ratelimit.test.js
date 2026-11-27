process.env.RATE_LIMITS = 'on';
const { test, before, after } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { startApp } = await import('./helpers.js');

let app;
before(async () => {
  app = await startApp();
});
after(() => app.stop());

test('ticket lookup is rate limited', async () => {
  const client = app.client();
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await client.post('/ticket', { code: 'CDM-000001', contact: 'a@b.co' })).status);
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(404));
  assert.deepEqual(statuses.slice(10), [429, 429]);
});

test('check-in is rate limited', async () => {
  const door = await app.signedIn('door');
  const meetup = await app.event('Cebu Dev Meetup 2026');
  let last;
  for (let i = 0; i < 121; i++) last = await door.post(`/staff/checkin/${meetup.id}`, { code: 'CDM-000001' });
  assert.equal(last.status, 429);
});
