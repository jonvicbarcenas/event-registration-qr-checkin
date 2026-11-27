import { fromManila, manilaDate } from './time.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MOBILE = /^09\d{9}$/;
const text = (v) => (typeof v === 'string' ? v.trim() : '');

export const normalizeEmail = (v) => text(v).toLowerCase();

export function validateRegistration(body = {}) {
  const values = {
    fullName: text(body.fullName).replace(/\s+/g, ' '),
    email: normalizeEmail(body.email),
    mobile: text(body.mobile).replace(/[\s-]/g, ''),
  };
  const errors = {};

  if (!values.fullName) errors.fullName = 'Enter your full name.';
  else if (values.fullName.length > 100) errors.fullName = 'Keep your name under 100 characters.';

  if (!values.email) errors.email = 'Enter your email address.';
  else if (values.email.length > 200 || !EMAIL.test(values.email))
    errors.email = 'Enter a valid email, like maria@example.com.';

  if (!values.mobile) errors.mobile = 'Enter your mobile number.';
  else if (!MOBILE.test(values.mobile)) errors.mobile = 'Enter 11 digits starting with 09, like 09171234567.';

  return { values, errors };
}

// Rejects impossible dates such as 2026-02-31, which Date would roll over.
const isDate = (d) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const parsed = fromManila(d, '12:00');
  return !Number.isNaN(parsed.getTime()) && manilaDate(parsed) === d;
};
const isTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

export function validateEvent(body = {}) {
  const values = {};
  for (const key of ['title', 'description', 'venue', 'date', 'startTime', 'endTime', 'capacity', 'status'])
    values[key] = text(body[key]);
  const errors = {};

  if (!values.title) errors.title = 'Enter a title.';
  else if (values.title.length > 120) errors.title = 'Keep the title under 120 characters.';
  if (!values.description) errors.description = 'Enter a short description.';
  else if (values.description.length > 2000) errors.description = 'Keep the description under 2,000 characters.';
  if (!values.venue) errors.venue = 'Enter the venue.';
  else if (values.venue.length > 200) errors.venue = 'Keep the venue under 200 characters.';

  if (!isDate(values.date)) errors.date = 'Choose a date.';
  if (!isTime(values.startTime)) errors.startTime = 'Enter a start time.';
  if (!isTime(values.endTime)) errors.endTime = 'Enter an end time.';
  else if (isTime(values.startTime) && values.endTime <= values.startTime)
    errors.endTime = 'End time must be after the start time.';

  const capacity = Number(values.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100000)
    errors.capacity = 'Capacity must be a whole number, at least 1.';

  if (!['draft', 'published', 'closed'].includes(values.status)) errors.status = 'Choose a status.';

  const data = Object.keys(errors).length
    ? null
    : {
        title: values.title,
        description: values.description,
        venue: values.venue,
        startsAt: fromManila(values.date, values.startTime),
        endsAt: fromManila(values.date, values.endTime),
        capacity,
        status: values.status,
      };
  return { values, errors, data };
}
