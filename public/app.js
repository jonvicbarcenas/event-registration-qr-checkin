// Ask before actions that are hard to undo. Inline handlers are blocked by CSP.
document.addEventListener('submit', (event) => {
  const message = event.target.dataset.confirm;
  if (message && !window.confirm(message)) event.preventDefault();
});
