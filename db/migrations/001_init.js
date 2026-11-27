// Imported as code, not read from disk, so serverless bundlers always ship it.
export default `
CREATE TABLE staff_users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('organizer', 'door')),
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash    TEXT PRIMARY KEY,
  staff_user_id INTEGER NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  expires_at    TIMESTAMPTZ NOT NULL
);

CREATE TABLE events (
  id          SERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  description TEXT NOT NULL,
  venue       TEXT NOT NULL,
  starts_at   TIMESTAMPTZ NOT NULL,
  ends_at     TIMESTAMPTZ NOT NULL,
  capacity    INTEGER NOT NULL CHECK (capacity >= 1),
  status      TEXT NOT NULL CHECK (status IN ('draft', 'published', 'closed')),
  code_prefix TEXT NOT NULL,
  is_demo     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE TABLE registrations (
  id             SERIAL PRIMARY KEY,
  event_id       INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  full_name      TEXT NOT NULL,
  email          TEXT NOT NULL,
  mobile         TEXT NOT NULL,
  ticket_code    TEXT NOT NULL UNIQUE,
  status         TEXT NOT NULL CHECK (status IN ('confirmed', 'checked_in', 'waitlisted', 'cancelled')),
  registered_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  checked_in_at  TIMESTAMPTZ,
  checked_in_by  INTEGER REFERENCES staff_users(id),
  cancelled_at   TIMESTAMPTZ,
  undone_at      TIMESTAMPTZ,
  undone_by      INTEGER REFERENCES staff_users(id)
);

-- One active registration per email per event. Cancelled rows do not block re-registering.
CREATE UNIQUE INDEX registrations_one_active_per_email
  ON registrations (event_id, email) WHERE status <> 'cancelled';

CREATE INDEX registrations_event_status ON registrations (event_id, status);

CREATE TABLE audit_logs (
  id            SERIAL PRIMARY KEY,
  staff_user_id INTEGER REFERENCES staff_users(id),  -- NULL when the attendee did it
  action        TEXT NOT NULL,
  target_type   TEXT NOT NULL,
  target_id     INTEGER NOT NULL,
  detail        TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;
