import { html, raw } from './html.js';
import { layout, field, notice } from './layout.js';
import { formatDay, formatRange, isEventDay, manilaDate } from '../lib/time.js';

export function loginPage({ message, username = '', next = '' }) {
  return layout({
    title: 'Staff sign in',
    current: '/staff',
    body: html`<h1>Staff sign in</h1>
      ${message ? notice(message, 'bad') : ''}
      <form method="post" action="/staff/login">
        <input type="hidden" name="next" value="${next}">
        ${field({ name: 'username', label: 'Username', value: username,
          attrs: { required: 'required', autocomplete: 'username', autocapitalize: 'none' } })}
        ${field({ name: 'password', label: 'Password', type: 'password',
          attrs: { required: 'required', autocomplete: 'current-password' } })}
        <button class="button" type="submit">Sign in</button>
      </form>`,
  });
}

export function chooseEventPage({ events, user }) {
  const today = events.filter((e) => isEventDay(e));
  const todayDate = manilaDate(new Date());
  const upcoming = events.filter((e) => !isEventDay(e) && manilaDate(e.starts_at) > todayDate);
  const past = events.filter((e) => !isEventDay(e) && manilaDate(e.ends_at) < todayDate).reverse();
  const row = (e) => html`<li><a href="/staff/checkin/${e.id}">
    <span class="event-title">${e.title}</span>
    <span>${formatDay(e.starts_at)}, ${formatRange(e.starts_at, e.ends_at)}</span>
    <span>${e.taken ? `${e.checked_in} of ${e.taken} checked in` : 'Nobody registered'}</span>
  </a></li>`;
  return layout({
    title: 'Check-in',
    current: '/staff/checkin',
    user,
    body: html`<h1>Choose an event to check in</h1>
      <h2>Today</h2>
      ${today.length
        ? html`<ul class="pick-list">${today.map(row)}</ul>`
        : html`<p>No events today. Tickets can only be checked in on the day of their event.
            ${user.role === 'organizer' ? html`<a href="/staff/dashboard">Open the dashboard</a>` : ''}</p>`}
      ${upcoming.length ? html`<h2>Coming up</h2><ul class="pick-list">${upcoming.map(row)}</ul>` : ''}
      ${past.length ? html`<details><summary>Past events (${past.length})</summary><ul class="pick-list">${past.map(row)}</ul></details>` : ''}`,
  });
}

// Drawn icons, one stroke weight. The title next to them always says the same in words.
const ICONS = {
  good: 'M5 13l4.5 4.5L19 7',
  warn: 'M12 5v9M12 18.5v.5',
  bad: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
};
const icon = (tone) => raw(
  `<svg class="result-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${ICONS[tone]}"/></svg>`,
);

export function resultPanel(result) {
  if (!result) return '';
  return html`<div class="result result-${result.tone}">
    ${icon(result.tone)}
    <p class="result-title">${result.title}</p>
    ${result.name ? html`<p class="result-name">${result.name}</p>` : ''}
    <p>${result.detail}</p>
  </div>`;
}

export function checkinPage({ event, result, user }) {
  const undoable = result && (result.kind === 'checked_in' || result.kind === 'already');
  return layout({
    title: `Check-in: ${event.title}`,
    current: '/staff/checkin',
    user,
    scripts: ['/vendor/jsQR.js', '/checkin.js'],
    body: html`<p><a href="/staff/checkin">Change event</a></p>
      <h1>${event.title}</h1>
      <p class="counter"><strong id="counter">${event.checked_in} / ${event.taken}</strong> checked in</p>
      ${isEventDay(event) ? '' : notice(`This event is on ${formatDay(event.starts_at)}. Tickets can only be checked in that day.`, 'warn')}

      <div id="checkin" data-event="${event.id}">
        <div class="camera">
          <button id="camera-toggle" class="button button-secondary" type="button" hidden>Scan with camera</button>
          <p id="camera-message" class="hint" role="status"></p>
          <video id="camera-video" playsinline muted hidden></video>
        </div>

        <div id="result" role="status" aria-live="assertive">${resultPanel(result)}</div>

        <form id="undo-form" method="post" action="${undoable ? `/staff/registrations/${result.registrationId}/undo` : ''}"
          data-confirm="Undo this check-in?" ${undoable ? '' : 'hidden'}>
          <input type="hidden" name="from" value="checkin">
          <button class="linklike" type="submit">Undo this check-in</button>
        </form>

        <form id="code-form" method="post" action="/staff/checkin/${event.id}">
          <div class="field">
            <label for="code">Ticket code</label>
            <p class="hint" id="code-hint">Type it, or use a USB or phone scanner that types the code.</p>
            <input id="code" name="code" required autofocus autocomplete="off" autocapitalize="characters"
              spellcheck="false" aria-describedby="code-hint">
          </div>
          <button class="button" type="submit">Check in</button>
        </form>
      </div>`,
  });
}
