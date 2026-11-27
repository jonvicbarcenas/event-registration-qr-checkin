import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, person, codeFrom } from './helpers.js';
import { manilaDate } from '../src/lib/time.js';

let app, organizer, visitor, eventId;

before(async () => {
  app = await startApp();
  organizer = await app.signedIn();
  visitor = app.client();
});
after(() => app.stop());

const form = (overrides = {}) => ({
  title: 'Test Night',
  description: 'An event for tests.',
  venue: 'Cebu IT Park',
  date: manilaDate(new Date()),
  startTime: '00:00',
  endTime: '23:59',
  capacity: '2',
  status: 'draft',
  ...overrides,
});
const register = (n, extra) => app.client().post(`/events/${eventId}/register`, person(n, extra));
const statusOf = (code) => app.one('SELECT * FROM registrations WHERE ticket_code = $1', [code]);
const spotsText = async () => (await visitor.get(`/events/${eventId}`)).text;
const codes = {};

test('a draft is invisible until published', async () => {
  assert.equal((await organizer.post('/staff/events/new', form())).status, 303);
  eventId = (await app.event('Test Night')).id;
  assert.doesNotMatch((await visitor.get('/')).text, /Test Night/);
  assert.equal((await visitor.get(`/events/${eventId}`)).status, 404);
  assert.equal((await register(0)).status, 404);

  await organizer.post(`/staff/events/${eventId}/edit`, form({ status: 'published' }));
  assert.match((await visitor.get('/')).text, /Test Night/);
});

test('end before start and capacity below 1 are blocked', async () => {
  const backwards = await organizer.post(`/staff/events/${eventId}/edit`, form({ startTime: '15:00', endTime: '14:00' }));
  assert.equal(backwards.status, 422);
  assert.match(backwards.text, /End time must be after the start time/);
  const zero = await organizer.post(`/staff/events/${eventId}/edit`, form({ capacity: '0' }));
  assert.match(zero.text, /at least 1/);
  const impossible = await organizer.post('/staff/events/new', form({ date: '2027-02-31' }));
  assert.match(impossible.text, /Choose a date/);
});

test('capacity cannot drop below the number registered', async () => {
  codes.a = codeFrom((await register(1)).location);
  codes.b = codeFrom((await register(2)).location);
  const lowered = await organizer.post(`/staff/events/${eventId}/edit`, form({ status: 'published', capacity: '1' }));
  assert.equal(lowered.status, 422);
  assert.match(lowered.text, /2 people are already registered/);
  assert.equal((await app.event('Test Night')).capacity, 2);
});

test('a full event offers the waitlist and shows the position', async () => {
  const first = await register(3, { intent: 'waitlist' });
  const second = await register(4, { intent: 'waitlist' });
  codes.waitA = codeFrom(first.location);
  codes.waitB = codeFrom(second.location);
  const ticket = await visitor.get(second.location);
  assert.match(ticket.text, /You are #2 on the waitlist/);
  assert.doesNotMatch(ticket.text, /<svg/);
});

test('a waitlisted ticket does not check in', async () => {
  const result = await organizer.scan(eventId, codes.waitA);
  assert.equal(result.title, 'On waitlist — not confirmed');
  assert.equal(result.tone, 'bad');
});

test('cancelling frees one spot and the ticket scans as "Cancelled"', async () => {
  assert.match(await spotsText(), /Full/);
  const wrong = await visitor.post('/ticket/cancel', { code: codes.a, contact: 'other@example.com' });
  assert.equal(wrong.status, 404);
  assert.equal((await statusOf(codes.a)).status, 'confirmed');

  const response = await visitor.post('/ticket/cancel', { code: codes.a, contact: 'test1@example.com' });
  assert.equal(response.status, 303);
  assert.match(await spotsText(), /1 of 2 spots left/);
  assert.equal((await organizer.scan(eventId, codes.a)).title, 'Cancelled');
});

test('promoting confirms the first in line, who can then check in', async () => {
  const response = await organizer.post(`/staff/events/${eventId}/promote`);
  assert.equal(response.status, 303);
  assert.equal((await statusOf(codes.waitA)).status, 'confirmed');
  assert.equal((await statusOf(codes.waitB)).status, 'waitlisted');
  assert.equal((await organizer.scan(eventId, codes.waitA)).kind, 'checked_in');

  const full = await organizer.post(`/staff/events/${eventId}/promote`);
  assert.equal(full.status, 409);
  assert.match(full.text, /no open spot/);
});

test('a checked-in registration cannot be cancelled by anyone', async () => {
  const reg = await statusOf(codes.waitA);
  const byStaff = await organizer.post(`/staff/registrations/${reg.id}/cancel`);
  assert.equal(byStaff.status, 409);
  assert.match(byStaff.text, /already checked in/);
  const byAttendee = await visitor.post('/ticket/cancel', { code: codes.waitA, contact: 'test3@example.com' });
  assert.equal(byAttendee.status, 409);
  assert.equal((await statusOf(codes.waitA)).status, 'checked_in');
});

test('undo lets the ticket be used again and records who and when', async () => {
  const reg = await statusOf(codes.waitA);
  assert.equal((await organizer.post(`/staff/registrations/${reg.id}/undo`)).status, 303);
  const undone = await statusOf(codes.waitA);
  assert.ok(undone.undone_at && undone.undone_by);
  const entry = await app.one(
    `SELECT * FROM audit_logs WHERE action = 'check_in_undone' AND target_id = $1`,
    [reg.id],
  );
  assert.ok(entry.staff_user_id && entry.created_at);
  assert.equal((await organizer.scan(eventId, codes.waitA)).kind, 'checked_in');
});

test('a cancelled email can register again', async () => {
  const again = await register(1, { intent: 'waitlist' });
  assert.equal(again.status, 303);
});

test('dashboard counts match the database and CSV is Excel-friendly', async () => {
  await app.client().post(`/events/${eventId}/register`, person(9, { fullName: '=HYPERLINK("x")', intent: 'waitlist' }));
  const dashboard = (await organizer.get('/staff/dashboard')).text;
  const row = dashboard.slice(dashboard.indexOf('<strong>Test Night'), dashboard.indexOf('Attendees</a>', dashboard.indexOf('<strong>Test Night')));
  const value = (label) => row.match(new RegExp(`data-label="${label}" class="num">([^<]*)<`))?.[1];
  assert.deepEqual(
    ['Capacity', 'Confirmed', 'Waitlisted', 'Cancelled', 'Checked in', 'No-shows'].map(value),
    ['2', '2', '3', '1', '1', '1'],
  );

  const csv = await organizer.get(`/staff/events/${eventId}/export.csv`);
  assert.deepEqual([...csv.bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.match(csv.headers.get('content-disposition'), /attachment/);
  assert.match(csv.text, /="09171234567"/);
  assert.match(csv.text, /"'=HYPERLINK\(""x""\)"/);
  assert.equal(csv.text.trim().split('\r\n').length, 1 + 6);
});

test('closed events stop accepting registrations', async () => {
  await organizer.post(`/staff/events/${eventId}/close`);
  const response = await register(20);
  assert.equal(response.status, 409);
  assert.match(response.text, /Registration is closed/);
  assert.doesNotMatch((await visitor.get('/')).text, /Test Night/);
});

test('door staff can check in but cannot manage anything', async () => {
  const door = await app.signedIn('door');
  assert.equal((await door.get(`/staff/checkin/${eventId}`)).status, 200);
  for (const url of ['/staff/dashboard', '/staff/events/new', `/staff/events/${eventId}/edit`,
    `/staff/events/${eventId}/attendees`, '/staff/users', '/staff/audit']) {
    assert.equal((await door.get(url)).status, 403, url);
  }
  assert.equal((await door.post('/staff/events/new', form())).status, 403);
  assert.equal((await door.post(`/staff/events/${eventId}/promote`)).status, 403);
});

test('deactivating a staff account ends its session', async () => {
  const door = await app.signedIn('door');
  const { id } = await app.one(`SELECT id FROM staff_users WHERE username = 'door'`);
  await organizer.post(`/staff/users/${id}/active`, { active: '0' });
  assert.equal((await door.get('/staff/checkin')).status, 303);
});

test('audit log records the key actions', async () => {
  const { rows } = await app.db.query('SELECT DISTINCT action FROM audit_logs');
  const actions = rows.map((r) => r.action);
  for (const action of ['event_created', 'event_edited', 'registration_cancelled', 'waitlist_promoted',
    'check_in', 'check_in_undone']) {
    assert.ok(actions.includes(action), action);
  }
  assert.match((await organizer.get('/staff/audit')).text, /Demo Organizer/);
});

test('confirmation and promotion emails carry the QR and a ticket link', async () => {
  await new Promise((resolve) => setTimeout(resolve, 500));
  const mails = app.outbox().map((m) => m.replace(/=\r?\n/g, '').replaceAll('=3D', '='));
  const confirmation = mails.find((m) => m.includes('Subject: Your ticket for Test Night'));
  const promotion = mails.find((m) => m.includes('Subject: A spot opened'));
  for (const mail of [confirmation, promotion]) {
    assert.ok(mail);
    assert.match(mail, /Content-Type: image\/png/);
    assert.match(mail, /\/t\/[A-Z]{3}-/);
  }
});
