import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, person, codeFrom } from './helpers.js';

let app, meetup, workshop, clinic, visitor;

before(async () => {
  app = await startApp();
  meetup = await app.event('Cebu Dev Meetup 2026');
  workshop = await app.event('Intro to PostgreSQL Workshop');
  clinic = await app.event('Mobile UI Clinic');
  visitor = app.client();
});
after(() => app.stop());

const register = (eventId, body) => app.client().post(`/events/${eventId}/register`, body);

test('event list shows spots left, marks past events and hides drafts', async () => {
  const { text } = await visitor.get('/');
  assert.match(text, /Cebu Dev Meetup 2026/);
  assert.match(text, /18 of 30 spots left/);
  assert.match(text, /Ended/);
  assert.match(text, /8:00 AM to 11:59 PM/);
  assert.doesNotMatch(text, /Year-end Planning/);
});

test('registering gives a ticket page with a QR code and the ticket code', async () => {
  const response = await register(meetup.id, person(1));
  assert.equal(response.status, 303);
  const code = codeFrom(response.location);
  assert.match(code, /^CDM-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  const ticket = await visitor.get(response.location);
  assert.equal(ticket.status, 200);
  assert.match(ticket.text, /<svg/);
  assert.ok(ticket.text.includes(code));
  assert.match(ticket.text, /Test Person 1/);
  assert.match(ticket.text, /Ayala Center Cebu/);
});

test('ticket can be found again by code + email or mobile', async () => {
  const code = codeFrom((await register(meetup.id, person(2, { mobile: '09180000002' }))).location);
  for (const contact of ['test2@example.com', 'TEST2@Example.com', '09180000002']) {
    const found = await visitor.post('/ticket', { code: code.toLowerCase().replaceAll('-', ''), contact });
    assert.equal(found.status, 303, contact);
  }
});

test('a wrong code or contact shows "Ticket not found" and no details', async () => {
  const code = codeFrom((await register(meetup.id, person(3))).location);
  for (const form of [
    { code, contact: 'someone-else@example.com' },
    { code: 'CDM-AAAA-AAAA-AAAA', contact: 'test3@example.com' },
    { code, contact: '' },
  ]) {
    const response = await visitor.post('/ticket', form);
    assert.equal(response.status, 404);
    assert.match(response.text, /Ticket not found/);
    assert.doesNotMatch(response.text, /Test Person 3|Ayala/);
  }
  // Knowing the code is not enough to open the ticket page.
  const guessed = await visitor.get(`/t/${code}?k=wrong`);
  assert.equal(guessed.status, 404);
  assert.doesNotMatch(guessed.text, /Test Person 3/);
});

test('the same email cannot register twice for one event', async () => {
  assert.equal((await register(meetup.id, person(4))).status, 303);
  const again = await register(meetup.id, person(4, { email: 'Test4@Example.com' }));
  assert.equal(again.status, 409);
  assert.match(again.text, /already registered/);
  // Same email on another event is fine.
  assert.equal((await register(clinic.id, person(4))).status, 303);
});

test('bad email and 10-digit mobile both show errors next to the fields', async () => {
  const response = await register(meetup.id, person(5, { email: 'nope', mobile: '0917123456' }));
  assert.equal(response.status, 422);
  assert.match(response.text, /id="email-error">Enter a valid email/);
  assert.match(response.text, /id="mobile-error">Enter 11 digits/);
  const empty = await register(meetup.id, { fullName: '', email: '', mobile: '' });
  assert.match(empty.text, /id="fullName-error"/);
});

test('a full event shows "Full", disables Register, and the server enforces it', async () => {
  const page = await visitor.get(`/events/${workshop.id}`);
  assert.match(page.text, /Full/);
  assert.match(page.text, /<button class="button" disabled>Register<\/button>/);
  const forced = await register(workshop.id, person(6));
  assert.equal(forced.status, 409);
  const { n } = await app.one(
    `SELECT COUNT(*)::int AS n FROM registrations WHERE event_id = $1 AND status = 'confirmed'`,
    [workshop.id],
  );
  assert.equal(n, 3);
});

test('staff pages redirect to sign-in when signed out, on GET and POST', async () => {
  for (const url of ['/staff', '/staff/dashboard', '/staff/checkin', `/staff/events/${meetup.id}/attendees`,
    `/staff/events/${meetup.id}/export.csv`, '/staff/audit', '/staff/users']) {
    const response = await visitor.get(url);
    assert.equal(response.status, 303, url);
    assert.match(response.location, /^\/staff\/login/, url);
  }
  const post = await visitor.post(`/staff/checkin/${meetup.id}`, { code: 'x' });
  assert.match(post.location, /^\/staff\/login/);
});

test('wrong password is refused and passwords are stored hashed', async () => {
  const response = await visitor.post('/staff/login', { username: 'organizer', password: 'wrong' });
  assert.equal(response.status, 401);
  const { password_hash } = await app.one(`SELECT password_hash FROM staff_users WHERE username = 'organizer'`);
  assert.match(password_hash, /^\$2[ab]\$/);
});

test('check-in: green, then yellow with the first time, then red cases', async () => {
  const code = codeFrom((await register(meetup.id, person(7))).location);
  const door = await app.signedIn('door');

  const first = await door.scan(meetup.id, code);
  assert.equal(first.kind, 'checked_in');
  assert.equal(first.tone, 'good');
  assert.equal(first.name, 'Test Person 7');
  const row = await app.one('SELECT checked_in_at, checked_in_by FROM registrations WHERE ticket_code = $1', [code]);
  assert.ok(row.checked_in_at && row.checked_in_by);

  const second = await door.scan(meetup.id, code);
  assert.equal(second.title, 'Already checked in');
  assert.equal(second.tone, 'warn');
  assert.match(second.detail, /First checked in .* \d{1,2}:\d{2} [AP]M/);

  assert.equal((await door.scan(meetup.id, 'CDM-000001')).title, 'Invalid ticket');
  const other = codeFrom((await register(clinic.id, person(8))).location);
  assert.equal((await door.scan(meetup.id, other)).title, 'Invalid ticket');
  // A real ticket on the wrong day is not checked in.
  assert.equal((await door.scan(clinic.id, other)).kind, 'wrong_day');
});

test('check-in works without JavaScript', async () => {
  const code = codeFrom((await register(meetup.id, person(9))).location);
  const door = await app.signedIn('door');
  const response = await door.post(`/staff/checkin/${meetup.id}`, { code });
  assert.match(response.text, /result-good/);
  assert.match(response.text, /Test Person 9/);
});

test('attendee list shows totals, search and escaped names', async () => {
  await register(meetup.id, person(10, { fullName: '<script>alert(1)</script>' }));
  const organizer = await app.signedIn();
  const counts = await app.one(
    `SELECT COUNT(*) FILTER (WHERE status IN ('confirmed','checked_in'))::int AS taken,
            COUNT(*) FILTER (WHERE status = 'checked_in')::int AS inside
     FROM registrations WHERE event_id = $1`,
    [meetup.id],
  );
  const { text } = await organizer.get(`/staff/events/${meetup.id}/attendees`);
  assert.ok(text.includes(`${counts.taken} / 30</strong> registered`));
  assert.ok(text.includes(`${counts.inside} / ${counts.taken}</strong> checked in`));
  assert.ok(!text.includes('<script>alert'));

  const search = await organizer.get(`/staff/events/${meetup.id}/attendees?q=Person+7`);
  assert.match(search.text, /Test Person 7/);
  assert.doesNotMatch(search.text, /Test Person 9/);
  const percent = await organizer.get(`/staff/events/${meetup.id}/attendees?q=%25`);
  assert.match(percent.text, /No registration matches/);
});

test('cross-site form posts are refused', async () => {
  const response = await visitor.post(`/events/${meetup.id}/register`, person(11), { 'sec-fetch-site': 'cross-site' });
  assert.equal(response.status, 403);
});
