# Door List: event registration with QR check-in

Organizers create events with a set capacity, attendees register and get a QR
ticket, and door staff check them in by scanning or typing the code.

**Level reached:** Levels 1 and 2 complete. Level 3 items 13, 14 and 16 are done.
Items 12 (camera scanning) and 17 (deployment) are in place but still to be
confirmed on a real phone, and item 15 (email) is built but not yet tested against
a sandbox inbox.

**Deployed link:** https://event-registration-qr-checkin.vercel.app

## Tech stack

Node.js 22 or 24 and Express 5, server-rendered HTML, PostgreSQL. Without a database
URL it uses [PGlite](https://pglite.dev) (Postgres inside the Node process), so
nothing else has to be installed. Libraries: `qrcode` (make QR), `jsQR` (camera
scan, in `public/vendor`), `bcryptjs`, `nodemailer`, `helmet`, `express-rate-limit`.

## Run it

```bash
npm install
npm start
```

Open http://localhost:3000. An empty database is seeded on first start.

| Command | What it does |
|---|---|
| `npm run dev` | Start and restart on file changes |
| `npm run seed` | Load demo data into an empty database |
| `npm run seed:reset` | Delete everything and load demo data again |
| `npm test` | Run the tests |

Stop the server before seeding when using the embedded database.

To use your own Postgres, copy `.env.example` to `.env` and set `DATABASE_URL`.
The schema in `db/migrations/` is applied on startup.

## Demo staff logins

| Role | Username | Password | Can do |
|---|---|---|---|
| Organizer | `organizer` | `organizer-demo-2026` | Everything |
| Door staff | `door` | `door-demo-2026` | Check in and undo a check-in |

These are demo credentials. Set `SEED_ORGANIZER_PASSWORD` and
`SEED_DOOR_PASSWORD` before the first start to use different ones.

## Demo data

| Event | State | Use it to test |
|---|---|---|
| Cebu Dev Meetup 2026 | Today, 12 of 30 taken | Register, check in |
| Intro to PostgreSQL Workshop | Today, full, 2 waitlisted | "Full", waitlist, promotion |
| Mobile UI Clinic | In 14 days | Wrong-event and wrong-day scans |
| Git Basics Night | Past | "Ended" |
| Year-end Planning | Draft | Hidden from attendees |

Check-in only works on the event day. So that you can test on any date, the
seeded events move forward to today (`DEMO_MODE=true`). Events you create or edit
are never moved.

## How it is organised

```
src/routes        HTTP only: read input, call a service, render
src/services      booking rules, check-in, auth, email
src/repositories  parameterized SQL, nothing else
src/views         HTML templates that escape every value by default
src/lib           Cebu time, ticket codes, validation, CSV
db/migrations     schema
public            CSS and the two browser scripts
test              end-to-end tests over HTTP
```

## Data model

| Table | Columns |
|---|---|
| `events` | id, title, description, venue, starts_at, ends_at, capacity, status (draft/published/closed), code_prefix, is_demo, created_at |
| `registrations` | id, event_id, full_name, email, mobile, ticket_code (unique), status (confirmed/checked_in/waitlisted/cancelled), registered_at, checked_in_at, checked_in_by, cancelled_at, undone_at, undone_by |
| `staff_users` | id, name, username (unique), password_hash, role (organizer/door), active, created_at |
| `audit_logs` | id, staff_user_id (empty when the attendee acted), action, target_type, target_id, detail, created_at |
| `sessions` | token_hash, staff_user_id, expires_at |

Spot counts are computed from `registrations`, never stored, so they cannot drift.
Times are `timestamptz` and shown in Asia/Manila.

## Race conditions (item 13)

**Last spot.** Registration runs in one transaction that first locks the event
row (`SELECT ... FOR UPDATE`), then counts taken spots, then inserts. A second
request for the same event waits for the first to commit and sees the new count.
Cancel, promote and capacity edits take the same lock.

**Duplicate email.** A partial unique index on `(event_id, email)` for
non-cancelled rows, so the database itself refuses it.

**Double scan.** Check-in is one statement:
`UPDATE ... WHERE ticket_code = $1 AND event_id = $2 AND status = 'confirmed'`.
Only one of two simultaneous scans can match; the other reads the new status and
shows "Already checked in".

`test/concurrency.test.js` fires 20 requests at one spot (5 rounds) and 10 scans
at one ticket. The embedded database runs transactions one at a time, so run it
against a real server for a meaningful result:

```bash
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/scratch npm test
```

The tests **wipe** that database. With the event lock removed, the last-spot test
fails (10 people get the one spot); with it, exactly one does.

## Security (item 14)

- Ticket codes are 12 random characters (about 59 bits), for example
  `CDM-7K3P-9QXM-2HTR`. The QR holds exactly that code.
- A ticket page URL also needs an HMAC signature, so a photo of someone's QR does
  not reveal their details.
- Rate limits: ticket lookup 10/min, check-in 120/min, registration 20/min,
  failed sign-ins 10 per 10 minutes.
- Passwords are hashed with bcrypt. Session tokens are stored hashed, in
  HttpOnly, SameSite=Lax cookies. Cross-site form posts are refused.
- Staff pages are checked on the server for sign-in and role.
- All SQL is parameterized. CSV cells are protected against formula injection.

## Email (item 15)

Sent after registration, after joining the waitlist (without a QR), and after
promotion. Set `SMTP_URL`, or `MAILTRAP_API_TOKEN` and `MAILTRAP_INBOX_ID`. With
neither, each message is saved as an `.eml` file in `.data/outbox/`. A mail
failure is logged and does not undo the registration.

## Deploy (item 17)

**Vercel.** Import the repository, add a Postgres database from the Marketplace
(for example Neon) with the variable prefix `DATABASE`, set `APP_SECRET` to a long
random value, and redeploy. The public address and proxy setting are detected.
`app.js` is the entry point. The tables and demo data are created on first start.

On Vercel each running instance counts rate limits separately, so the limits are
looser than on a single server.

**A single server** (Railway, Render, a VPS): run `npm start` with
`NODE_ENV=production`, `DATABASE_URL`, `APP_SECRET`, `BASE_URL` and `TRUST_PROXY=1`.

## Design notes

- One typeface, [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/),
  chosen because door staff read codes and names in bad light.
- One accent colour. Green, amber and red mean ticket status and nothing else,
  and every status is also written out with a symbol.
- Rules instead of card grids, no gradients. The ticket is the one decorative object.
- Tables become labelled blocks on phones. Controls are at least 44px tall.

## Choices worth knowing

- A freed spot is open to anyone until staff promote the first waitlisted person,
  because the brief says only confirmed and checked-in registrations use capacity.
  A new visitor could take it first.
- Door staff can undo a check-in (mistakes happen at the door). It is logged.
- Cancelled events are not a status; close an event to stop registrations.

## Known limitations

- The event form takes one date, so an event cannot run past midnight.
- Rate limits are kept in memory: they reset on restart and are per instance.
- The attendee list and audit log are not paginated.
- Email is sent once, with no retry queue.
- There is no password reset; an organizer adds a new account instead.

## Acceptance checklist

"Auto" means covered by `npm test`, which passes 34 of 34 on both the embedded
database and PostgreSQL 19. Items marked **To verify** still need a real device
or account.

### Level 1

| Check | Result | How |
|---|---|---|
| Register on a phone-sized screen and see a ticket with a QR | Pass | Browser at 375px |
| Scanning the QR shows the same ticket code | Pass | Decoded with jsQR. Confirm once with a phone app |
| Refresh, then find the ticket again with code + email | Pass | Auto |
| Wrong code or email shows "Ticket not found", no details | Pass | Auto |
| Same email twice for one event is blocked | Pass | Auto |
| Bad email and 10-digit mobile both show errors | Pass | Auto, browser |
| Full event shows "Full" with Register disabled | Pass | Auto |
| Staff page while signed out goes to sign-in | Pass | Auto |
| Valid ticket: green "Checked in" with name | Pass | Auto, browser |
| Same ticket again: yellow "Already checked in" with first time | Pass | Auto, browser |
| Made-up code and other event's code: "Invalid ticket" | Pass | Auto |
| Attendee list totals are correct | Pass | Auto |

### Level 2

| Check | Result | How |
|---|---|---|
| Draft hidden, then visible once published | Pass | Auto |
| End time before start time is blocked | Pass | Auto |
| Capacity below number registered is blocked | Pass | Auto |
| Fill an event, join the waitlist, see position | Pass | Auto |
| Waitlisted scan: "On waitlist — not confirmed" | Pass | Auto |
| Cancel frees a spot; scan shows "Cancelled" | Pass | Auto |
| Promoted person can check in | Pass | Auto |
| Cancelling a checked-in registration is blocked | Pass | Auto |
| Undo allows check-in again and is recorded | Pass | Auto |
| Dashboard counts match; CSV opens correctly in Excel | **To verify** | Counts and CSV format pass Auto. Not yet opened in Excel |

### Level 3

| Check | Result | How |
|---|---|---|
| Camera scan from another phone, then ready for the next | **To verify** | Passes with a simulated camera in a browser |
| Two registrations for the last spot: only one | Pass | Auto on PostgreSQL |
| Two devices, same ticket: only one "Checked in" | Pass | Auto on PostgreSQL |
| Sequential or edited code is never valid | Pass | Auto |
| Emails arrive in the sandbox inbox with QR or link | **To verify** | Message content passes Auto; no sandbox account connected |
| Door staff cannot create or edit events; organizer can | Pass | Auto |
| Deployed link works on a phone over HTTPS, with camera | **To verify** | Pages load over HTTPS. Camera not yet tried on a phone |
