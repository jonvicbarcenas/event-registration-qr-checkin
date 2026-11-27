import { html } from './html.js';

const link = (href, label, current) =>
  html`<a href="${href}" ${current === href ? html`aria-current="page"` : ''}>${label}</a>`;

function staffNav(user, current) {
  const organizer = user.role === 'organizer';
  return html`<nav class="staffbar" aria-label="Staff">
    <div class="wrap">
      <div class="staffbar-links">
        ${organizer ? link('/staff/dashboard', 'Dashboard', current) : ''}
        ${link('/staff/checkin', 'Check-in', current)}
        ${organizer ? link('/staff/users', 'Staff', current) : ''}
        ${organizer ? link('/staff/audit', 'Audit log', current) : ''}
      </div>
      <span class="who">${user.name} (${organizer ? 'organizer' : 'door staff'})</span>
    </div>
  </nav>`;
}

export function layout({ title, body, user = null, current = '', scripts = [], wide = false }) {
  // Staff screens swap the public links for staff tools, so a phone at the door
  // shows the result without scrolling past two menus.
  const staffArea = Boolean(user) && current.startsWith('/staff');
  return String(html`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#ffffff">
  <title>${title} | Door List</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preload" href="/fonts/atkinson-hyperlegible-next-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="topbar">
    <div class="wrap">
      <a class="brand" href="/">Door List</a>
      ${staffArea
        ? html`<div class="topbar-actions">
            <a href="/">Public site</a>
            <form method="post" action="/staff/logout"><button class="linklike" type="submit">Sign out</button></form>
          </div>`
        : html`<nav aria-label="Main">
            ${link('/', 'Events', current)}
            ${link('/ticket', 'My ticket', current)}
            ${link('/staff', 'Staff', current)}
          </nav>`}
    </div>
  </header>
  ${staffArea ? staffNav(user, current) : ''}
  <main id="main" class="wrap ${wide ? 'wide' : ''}">${body}</main>
  <script src="/app.js" defer></script>
  ${scripts.map((src) => html`<script src="${src}" defer></script>`)}
</body>
</html>`);
}

export const notice = (message, tone = 'info') =>
  message ? html`<p class="notice notice-${tone}" role="${tone === 'bad' ? 'alert' : 'status'}">${message}</p>` : '';

/** A labelled input with its error message next to it. */
export function field({ name, label, type = 'text', value = '', error, hint, attrs = {} }) {
  const describedBy = [error && `${name}-error`, hint && `${name}-hint`].filter(Boolean).join(' ');
  const extra = Object.entries(attrs).map(([k, v]) => html` ${k}="${v}"`);
  const common = html`id="${name}" name="${name}" ${error ? html`aria-invalid="true"` : ''} ${
    describedBy ? html`aria-describedby="${describedBy}"` : ''
  }${extra}`;
  return html`<div class="field ${error ? 'has-error' : ''}">
    <label for="${name}">${label}</label>
    ${hint ? html`<p class="hint" id="${name}-hint">${hint}</p>` : ''}
    ${type === 'textarea'
      ? html`<textarea ${common} rows="5">${value}</textarea>`
      : html`<input type="${type}" value="${value}" ${common}>`}
    ${error ? html`<p class="error" id="${name}-error">${error}</p>` : ''}
  </div>`;
}

export const errorPage = ({ status, message, user }) =>
  layout({
    title: status === 404 ? 'Not found' : 'Something went wrong',
    user,
    body: html`<h1>${status === 404 ? 'Not found' : status === 403 ? 'Not allowed' : 'Something went wrong'}</h1>
      <p>${message}</p>
      <p>${user
        ? html`<a href="/staff">Back to your staff page</a>`
        : html`<a href="/">Back to events</a>`}</p>`,
  });
