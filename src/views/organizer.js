import { html } from './html.js';
import { layout, field, notice } from './layout.js';
import { formatDay, formatDateTime, formatRange, manilaDate, manilaTime } from '../lib/time.js';

const STATUS_LABEL = { draft: 'Draft', published: 'Published', closed: 'Closed' };
const REG_LABEL = {
  confirmed: { label: 'Not checked in', tone: 'muted' },
  checked_in: { label: 'Checked in', tone: 'good' },
  waitlisted: { label: 'Waitlisted', tone: 'warn' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
};

// data-label lets the same table stack into labelled rows on a phone.
const cell = (label, value, cls = '') => html`<td data-label="${label}" class="${cls}">${value}</td>`;

export function dashboardPage({ events, user, message }) {
  const now = new Date();
  const today = manilaDate(now);
  const upcoming = events.filter((e) => manilaDate(e.ends_at) >= today);
  const past = events.filter((e) => manilaDate(e.ends_at) < today).reverse();

  const table = (list) => html`<div class="table-scroll"><table class="stack counts">
    <thead><tr>
      <th>Event</th><th>Status</th><th class="num">Capacity</th><th class="num">Confirmed</th>
      <th class="num">Waitlisted</th><th class="num">Cancelled</th><th class="num">Checked in</th>
      <th class="num">No-shows</th><th>Actions</th>
    </tr></thead>
    <tbody>${list.map((e) => html`<tr>
      ${cell('Event', html`<strong>${e.title}</strong><br>${formatDay(e.starts_at)}, ${formatRange(e.starts_at, e.ends_at)}`, 'lead')}
      ${cell('Status', STATUS_LABEL[e.status])}
      ${cell('Capacity', e.capacity, 'num')}
      ${cell('Confirmed', e.taken, 'num')}
      ${cell('Waitlisted', e.waitlisted, 'num')}
      ${cell('Cancelled', e.cancelled, 'num')}
      ${cell('Checked in', e.checked_in, 'num')}
      ${cell('No-shows', e.starts_at <= now ? e.not_arrived : 'Not started', 'num')}
      ${cell('Actions', html`<span class="actions">
        <a href="/staff/events/${e.id}/attendees">Attendees</a>
        <a href="/staff/events/${e.id}/edit">Edit</a>
        <a href="/staff/checkin/${e.id}">Check in</a>
        ${e.status === 'closed' ? '' : html`<form method="post" action="/staff/events/${e.id}/close"
          data-confirm="Close ${e.title}? It will stop accepting registrations."><button class="linklike" type="submit">Close</button></form>`}
      </span>`, 'actions-cell')}
    </tr>`)}</tbody>
  </table></div>`;

  return layout({
    title: 'Dashboard',
    current: '/staff/dashboard',
    user,
    wide: true,
    body: html`<h1>Dashboard</h1>
      ${message ? notice(message, 'good') : ''}
      <p><a class="button button-inline" href="/staff/events/new">Create event</a></p>
      <h2>Upcoming and today</h2>
      ${upcoming.length ? table(upcoming) : html`<p>No upcoming events. Create one to get started.</p>`}
      <p class="hint">Confirmed includes people already checked in. No-shows are confirmed people not yet checked in, counted once the event starts.</p>
      ${past.length ? html`<details><summary>Past events (${past.length})</summary>${table(past)}</details>` : ''}`,
  });
}

export function eventFormPage({ event, values, errors = {}, user }) {
  const v = values ?? (event
    ? {
        title: event.title,
        description: event.description,
        venue: event.venue,
        date: manilaDate(event.starts_at),
        startTime: manilaTime(event.starts_at),
        endTime: manilaTime(event.ends_at),
        capacity: String(event.capacity),
        status: event.status,
      }
    : { status: 'draft', capacity: '30' });
  const input = (name, label, extra = {}) =>
    field({ name, label, value: v[name], error: errors[name], ...extra });
  const required = { required: 'required' };

  return layout({
    title: event ? 'Edit event' : 'Create event',
    user,
    current: '/staff/dashboard',
    body: html`<p><a href="/staff/dashboard">Back to dashboard</a></p>
      <h1>${event ? 'Edit event' : 'Create event'}</h1>
      ${Object.keys(errors).length ? notice('Not saved. Fix the fields marked below.', 'bad') : ''}
      <form method="post" action="${event ? `/staff/events/${event.id}/edit` : '/staff/events/new'}" novalidate>
        ${input('title', 'Title', { attrs: { ...required, maxlength: '120' } })}
        ${input('description', 'Description', { type: 'textarea', attrs: { ...required, maxlength: '2000' } })}
        ${input('venue', 'Venue', { attrs: { ...required, maxlength: '200' } })}
        ${input('date', 'Date', { type: 'date', attrs: required })}
        <div class="pair">
          ${input('startTime', 'Start time (Cebu)', { type: 'time', attrs: required })}
          ${input('endTime', 'End time (Cebu)', { type: 'time', attrs: required })}
        </div>
        ${input('capacity', 'Capacity', { type: 'number', attrs: { ...required, min: '1', step: '1' } })}
        <div class="field ${errors.status ? 'has-error' : ''}">
          <label for="status">Status</label>
          <p class="hint">Only published events appear to attendees. Closed events stop accepting registrations.</p>
          <select id="status" name="status">
            ${Object.entries(STATUS_LABEL).map(([value, label]) =>
              html`<option value="${value}" ${v.status === value ? 'selected' : ''}>${label}</option>`)}
          </select>
          ${errors.status ? html`<p class="error">${errors.status}</p>` : ''}
        </div>
        <button class="button" type="submit">Save event</button>
      </form>`,
  });
}

export function attendeesPage({ event, registrations, search, user, message, error }) {
  const rows = registrations.map((r) => {
    const s = REG_LABEL[r.status];
    return html`<tr>
      ${cell('Name', html`<strong>${r.full_name}</strong>`, 'lead')}
      ${cell('Email', r.email, 'break')}
      ${cell('Mobile', r.mobile)}
      ${cell('Ticket code', r.ticket_code, 'nowrap')}
      ${cell('Registered', formatDateTime(r.registered_at))}
      ${cell('Status', html`<span class="tag tag-${s.tone}">${s.label}</span>
        ${r.checked_in_at ? html`<br>${formatDateTime(r.checked_in_at)}` : ''}
        ${r.undone_at ? html`<br><span class="hint">Check-in undone by ${r.undone_by_name}, ${formatDateTime(r.undone_at)}</span>` : ''}`)}
      ${cell('Actions', html`<span class="actions">
        ${r.status === 'checked_in'
          ? html`<form method="post" action="/staff/registrations/${r.id}/undo" data-confirm="Undo the check-in for ${r.full_name}?">
              <button class="linklike" type="submit">Undo check-in</button></form>`
          : ''}
        ${r.status === 'confirmed' || r.status === 'waitlisted'
          ? html`<form method="post" action="/staff/registrations/${r.id}/cancel" data-confirm="Cancel the registration for ${r.full_name}?">
              <button class="linklike danger" type="submit">Cancel</button></form>`
          : ''}
      </span>`, 'actions-cell')}
    </tr>`;
  });

  return layout({
    title: `Attendees: ${event.title}`,
    current: '/staff/dashboard',
    user,
    wide: true,
    body: html`<p><a href="/staff/dashboard">Back to dashboard</a></p>
      <h1>${event.title}</h1>
      <p class="lede">${formatDay(event.starts_at)}, ${formatRange(event.starts_at, event.ends_at)}</p>
      ${message ? notice(message, 'good') : ''}
      ${error ? notice(error, 'bad') : ''}
      <p class="totals">
        <span><strong>${event.taken} / ${event.capacity}</strong> registered</span>
        <span><strong>${event.checked_in} / ${event.taken}</strong> checked in</span>
        <span><strong>${event.waitlisted}</strong> on waitlist</span>
      </p>
      <div class="toolbar">
        <form method="get" class="search" role="search">
          <label for="q">Search by name or ticket code</label>
          <input id="q" name="q" type="search" value="${search}">
          <button class="button button-inline button-secondary" type="submit">Search</button>
        </form>
        ${event.waitlisted
          ? html`<form method="post" action="/staff/events/${event.id}/promote">
              <button class="button button-inline" type="submit">Promote first on waitlist</button></form>`
          : ''}
        <a class="button button-inline button-secondary" href="/staff/events/${event.id}/export.csv">Export CSV</a>
      </div>
      ${rows.length
        ? html`<div class="table-scroll"><table class="stack">
            <thead><tr><th>Name</th><th>Email</th><th>Mobile</th><th>Ticket code</th><th>Registered</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>`
        : search
          ? html`<p>No registration matches that search. <a href="/staff/events/${event.id}/attendees">Show everyone</a></p>`
          : html`<p>Nobody has registered yet. Registrations appear here as soon as people sign up.</p>`}`,
  });
}

const ACTION_LABEL = {
  event_created: 'Created event',
  event_edited: 'Edited event',
  event_closed: 'Closed event',
  registration_cancelled: 'Cancelled registration',
  waitlist_promoted: 'Promoted from waitlist',
  check_in: 'Checked in',
  check_in_undone: 'Undid check-in',
  staff_created: 'Added staff account',
  staff_deactivated: 'Deactivated staff account',
  staff_reactivated: 'Reactivated staff account',
};

export function auditPage({ entries, user }) {
  return layout({
    title: 'Audit log',
    current: '/staff/audit',
    user,
    wide: true,
    body: html`<h1>Audit log</h1>
      <p class="lede">Newest first. The last 200 actions.</p>
      ${entries.length
        ? html`<div class="table-scroll"><table class="stack">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead>
            <tbody>${entries.map((a) => html`<tr>
              ${cell('When', formatDateTime(a.created_at), 'lead')}
              ${cell('Who', a.staff_name ?? 'Attendee')}
              ${cell('Action', ACTION_LABEL[a.action] ?? a.action)}
              ${cell('Details', a.detail)}
            </tr>`)}</tbody>
          </table></div>`
        : html`<p>Nothing recorded yet.</p>`}`,
  });
}

export function staffPage({ staff, values = {}, errors = {}, message, user }) {
  return layout({
    title: 'Staff accounts',
    current: '/staff/users',
    user,
    body: html`<h1>Staff accounts</h1>
      ${message ? notice(message, 'good') : ''}
      <ul class="staff-list">${staff.map((s) => html`<li>
        <span><strong>${s.name}</strong> (${s.username})<br>
          ${s.role === 'organizer' ? 'Organizer' : 'Door staff'}${s.active ? '' : ', deactivated'}</span>
        ${s.id === user.id ? html`<span class="hint">You</span>` : html`<form method="post" action="/staff/users/${s.id}/active">
          <input type="hidden" name="active" value="${s.active ? '0' : '1'}">
          <button class="linklike" type="submit">${s.active ? 'Deactivate' : 'Reactivate'}</button></form>`}
      </li>`)}</ul>
      <h2>Add an account</h2>
      <form method="post" action="/staff/users" novalidate>
        ${field({ name: 'name', label: 'Name', value: values.name, error: errors.name })}
        ${field({ name: 'username', label: 'Username', value: values.username, error: errors.username,
          attrs: { autocapitalize: 'none', autocomplete: 'off' } })}
        ${field({ name: 'password', label: 'Password', type: 'password', error: errors.password,
          hint: 'At least 10 characters', attrs: { autocomplete: 'new-password' } })}
        <div class="field">
          <label for="role">Role</label>
          <select id="role" name="role">
            <option value="door">Door staff (check-in only)</option>
            <option value="organizer" ${values.role === 'organizer' ? 'selected' : ''}>Organizer (manages events and staff)</option>
          </select>
        </div>
        <button class="button" type="submit">Add account</button>
      </form>`,
  });
}
