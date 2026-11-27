// Small behaviours shared by every page. Inline handlers are blocked by CSP.

// Ask before actions that are hard to undo, then stop a second submit while the
// first is on its way. A script that handles the form itself cancels the event,
// so those forms are left alone.
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (event.defaultPrevented || form.method !== 'post') return;
  if (form.dataset.sending || (form.dataset.confirm && !window.confirm(form.dataset.confirm))) {
    event.preventDefault();
    return;
  }
  form.dataset.sending = 'true';
  event.submitter?.setAttribute('aria-busy', 'true');
});

// Coming back with the Back button restores the old page; unlock its forms.
window.addEventListener('pageshow', () => {
  for (const form of document.querySelectorAll('form[data-sending]')) delete form.dataset.sending;
  for (const button of document.querySelectorAll('button[aria-busy]')) button.removeAttribute('aria-busy');
});

// After a rejected form, start at the first field that needs fixing.
document.querySelector('[aria-invalid="true"]')?.focus();
