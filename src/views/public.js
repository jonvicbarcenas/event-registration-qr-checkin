import { html, raw } from './html.js';
import { layout, field, notice } from './layout.js';
import { dateParts, formatDay, formatRange } from '../lib/time.js';
import { spotsLeft, hasEnded } from '../services/registration.js';

function availability(event) {
  if (hasEnded(event)) return html`<span class="tag tag-muted">Ended</span>`;
  if (event.status === 'closed') return html`<span class="tag tag-muted">Registration closed</span>`;
  const left = spotsLeft(event);
  if (left === 0) return html`<span class="tag tag-full">Full</span>`;
  return html`<span class="spots">${left} of ${event.capacity} spots left</span>`;
}

function eventRow(event) {
  const d = dateParts(event.starts_at);
  return html`<li class="event-row ${hasEnded(event) ? 'is-ended' : ''}">
    <a href="/events/${event.id}">
      <time class="dateblock" datetime="${event.starts_at.toISOString()}">
        <span>${d.weekday}</span><strong>${d.day}</strong><span>${d.month}</span>
      </time>
      <span class="event-info">
        <span class="event-title">${event.title}</span>
        <span>${formatDay(event.starts_at)}</span>
        <span>${formatRange(event.starts_at, event.ends_at)}</span>
        <span>${event.venue}</span>
        <span>${availability(event)}</span>
      </span>
    </a>
  </li>`;
}

export function eventListPage({ events, user }) {
  const upcoming = events.filter((e) => !hasEnded(e));
  const past = events.filter((e) => hasEnded(e)).reverse();
  return layout({
    title: 'Events',
    current: '/',
    user,
    body: html`<h1>Upcoming events</h1>
      <p class="lede">Free to attend. All times are Cebu time.</p>
      ${upcoming.length
        ? html`<ul class="event-list">${upcoming.map(eventRow)}</ul>`
        : html`<p>No upcoming events right now. Check back soon.</p>`}
      ${past.length ? html`<h2>Past events</h2><ul class="event-list">${past.map(eventRow)}</ul>` : ''}`,
  });
}

const facts = (event) => html`<dl class="facts">
  <div><dt>Date</dt><dd>${formatDay(event.starts_at)}</dd></div>
  <div><dt>Time</dt><dd>${formatRange(event.starts_at, event.ends_at)} <span class="nowrap">(Cebu time)</span></dd></div>
  <div><dt>Venue</dt><dd>${event.venue}</dd></div>
</dl>`;

function registerActions(event) {
  if (hasEnded(event) || event.status !== 'published') {
    return html`<p><button class="button" disabled>Register</button></p>
      <p>${hasEnded(event) ? 'This event has ended.' : 'Registration is closed for this event.'}</p>`;
  }
  if (spotsLeft(event) === 0) {
    return html`<p><button class="button" disabled>Register</button></p>
      <p>Every spot is taken. Join the waitlist and the organizer can move you in if one opens.</p>
      <p><a class="button button-secondary" href="/events/${event.id}/register?waitlist=1">Join the waitlist</a></p>`;
  }
  return html`<p><a class="button" href="/events/${event.id}/register">Register</a></p>`;
}

export function eventPage({ event, user }) {
  return layout({
    title: event.title,
    user,
    body: html`<p><a href="/">All events</a></p>
      <h1>${event.title}</h1>
      <p class="availability">${availability(event)}</p>
      ${facts(event)}
      <p class="description">${event.description}</p>
      ${registerActions(event)}`,
  });
}

export function registerPage({ event, values = {}, errors = {}, message, duplicate, waitlist, user }) {
  const label = waitlist ? 'Join the waitlist' : 'Register';
  return layout({
    title: `${label}: ${event.title}`,
    user,
    body: html`<p><a href="/events/${event.id}">Back to event</a></p>
      <h1>${label}</h1>
      <p class="lede">${event.title}, ${formatDay(event.starts_at)}</p>
      ${message ? notice(message, 'bad') : ''}
      ${duplicate
        ? notice(html`This email is already registered for this event. <a href="/ticket">Find your ticket</a> with your ticket code.`, 'bad')
        : ''}
      ${waitlist ? notice('The event is full. A waitlist place is not a ticket yet.') : ''}
      <form method="post" action="/events/${event.id}/register" novalidate>
        <input type="hidden" name="intent" value="${waitlist ? 'waitlist' : 'register'}">
        ${field({ name: 'fullName', label: 'Full name', value: values.fullName, error: errors.fullName,
          attrs: { autocomplete: 'name', required: 'required', maxlength: '100' } })}
        ${field({ name: 'email', label: 'Email', type: 'email', value: values.email, error: errors.email,
          attrs: { autocomplete: 'email', required: 'required', maxlength: '200' } })}
        ${field({ name: 'mobile', label: 'Mobile number', type: 'tel', value: values.mobile, error: errors.mobile,
          hint: '11 digits, like 09171234567',
          attrs: { autocomplete: 'tel-national', inputmode: 'numeric', required: 'required', maxlength: '15' } })}
        <button class="button" type="submit">${label}</button>
      </form>`,
  });
}

export function lookupPage({ message, values = {}, user }) {
  return layout({
    title: 'Find my ticket',
    current: '/ticket',
    user,
    body: html`<h1>Find my ticket</h1>
      <p class="lede">Enter your ticket code and the email or mobile number you registered with.</p>
      ${message ? notice(message, 'bad') : ''}
      <form method="post" action="/ticket">
        ${field({ name: 'code', label: 'Ticket code', value: values.code,
          attrs: { required: 'required', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' } })}
        ${field({ name: 'contact', label: 'Email or mobile number', value: values.contact,
          attrs: { required: 'required', autocomplete: 'email' } })}
        <button class="button" type="submit">Find ticket</button>
      </form>`,
  });
}

const STATUS = {
  confirmed: { label: 'Confirmed', tone: 'good' },
  checked_in: { label: 'Checked in', tone: 'good' },
  waitlisted: { label: 'On waitlist, not confirmed', tone: 'warn' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
};

export function ticketPage({ event, registration, qrSvg, position, message, error, user }) {
  const status = STATUS[registration.status];
  const cancellable = registration.status === 'confirmed' || registration.status === 'waitlisted';
  return layout({
    title: 'Your ticket',
    user,
    body: html`${message ? notice(message, 'good') : ''}
      ${error ? notice(error, 'bad') : ''}
      <article class="ticket">
        <div class="ticket-head">
          <h1>${event.title}</h1>
          ${facts(event)}
        </div>
        <div class="ticket-stub">
          <p class="ticket-name">${registration.full_name}</p>
          <p><span class="tag tag-${status.tone}">${status.label}</span></p>
          ${qrSvg ? html`<div class="qr" role="img" aria-label="QR code containing your ticket code">${raw(qrSvg)}</div>` : ''}
          ${registration.status === 'waitlisted'
            ? html`<p class="position">You are #${position} on the waitlist</p>
                <p>There is no QR ticket until the organizer confirms your spot.</p>`
            : ''}
          ${registration.status === 'cancelled' ? html`<p>This ticket no longer admits anyone.</p>` : ''}
          <p class="code-label">Ticket code</p>
          <p class="code">${registration.ticket_code}</p>
        </div>
      </article>
      <p>Keep your ticket code. With your email, it brings this page back from <a href="/ticket">My ticket</a>.</p>
      ${cancellable
        ? html`<details class="cancel">
            <summary>Cancel my registration</summary>
            <p>This gives up your ${registration.status === 'waitlisted' ? 'waitlist place' : 'spot'}. Enter your email to confirm.</p>
            <form method="post" action="/ticket/cancel">
              <input type="hidden" name="code" value="${registration.ticket_code}">
              ${field({ name: 'contact', label: 'Your email', type: 'email', attrs: { required: 'required', autocomplete: 'email' } })}
              <button class="button button-danger" type="submit">Cancel registration</button>
            </form>
          </details>`
        : ''}`,
  });
}
