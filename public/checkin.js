// Check-in screen: submit without reloading, keep the counter live, and scan
// with the camera. The plain form still works if this script does not.
(() => {
  const root = document.getElementById('checkin');
  if (!root) return;
  const eventId = root.dataset.event;
  const url = `/staff/checkin/${eventId}`;
  const $ = (id) => document.getElementById(id);
  const form = $('code-form');
  const input = $('code');
  const panel = $('result');
  const undoForm = $('undo-form');
  const counter = $('counter');
  const submit = form.querySelector('button[type="submit"]');
  const BAD_ICON =
    '<svg class="result-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
  let busy = false;

  const showCounts = (c) => (counter.textContent = `${c.checkedIn} / ${c.registered}`);

  function showMessage(title, detail) {
    const box = document.createElement('div');
    box.className = 'result result-bad';
    for (const [cls, text] of [['result-title', title], ['', detail]]) {
      const p = document.createElement('p');
      p.className = cls;
      p.textContent = text;
      box.append(p);
    }
    box.insertAdjacentHTML('afterbegin', BAD_ICON);
    panel.replaceChildren(box);
  }

  async function checkIn(code) {
    if (busy) return;
    busy = true;
    submit.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ code }),
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 401) return location.assign('/staff/login');
      const data = await response.json();
      if (!response.ok) return showMessage('Not checked in', data.error);
      // Server-rendered and escaped by the same template as the no-script page.
      panel.innerHTML = data.html;
      showCounts(data.counts);
      const undoable = data.kind === 'checked_in' || data.kind === 'already';
      undoForm.hidden = !undoable;
      if (undoable) undoForm.action = `/staff/registrations/${data.registrationId}/undo`;
      navigator.vibrate?.(data.tone === 'good' ? 80 : [80, 60, 80]);
    } catch {
      showMessage('No connection', 'The ticket was not confirmed as checked in. Try again.');
    } finally {
      submit.removeAttribute('aria-busy');
      busy = false;
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = input.value.trim();
    if (!code) return;
    input.value = '';
    await checkIn(code);
    input.focus();
  });

  // Other doors change the numbers too.
  setInterval(async () => {
    if (document.hidden) return;
    try {
      const response = await fetch(`${url}/counts`, { headers: { Accept: 'application/json' } });
      if (response.ok) showCounts(await response.json());
    } catch {
      /* offline for a moment; the next tick tries again */
    }
  }, 5000);

  // ---- Camera ----
  const toggle = $('camera-toggle');
  const video = $('camera-video');
  const note = $('camera-message');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const RESULT_PAUSE = 2000;
  let stream = null;
  let last = { code: '', seenAt: 0 };
  let timer = null;

  toggle.hidden = false;

  function stop(message = '') {
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.hidden = true;
    video.srcObject = null;
    toggle.textContent = 'Scan with camera';
    note.textContent = message;
  }

  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(scan, delay);
  }

  async function scan() {
    if (!stream) return;
    if (video.readyState < video.HAVE_ENOUGH_DATA) return schedule(150);
    // A smaller frame decodes much faster and is still plenty for a QR code.
    const scale = Math.min(1, 720 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    const found = window.jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' });
    if (!found?.data) return schedule(150);

    // A ticket left in front of the camera must not be scanned a second time and
    // turn green into "Already checked in". It has to leave view first.
    const sameStillThere = found.data === last.code && Date.now() - last.seenAt < 3000;
    last = { code: found.data, seenAt: Date.now() };
    if (sameStillThere) return schedule(150);

    note.textContent = 'Checking…';
    await checkIn(found.data);
    note.textContent = 'Next scan in a moment…';
    clearTimeout(timer);
    timer = setTimeout(() => {
      last.seenAt = Date.now();
      note.textContent = 'Ready. Point the camera at the next ticket.';
      scan();
    }, RESULT_PAUSE);
  }

  toggle.addEventListener('click', async () => {
    if (stream) return stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      return stop('The camera needs HTTPS and a supported browser. Type the code instead.');
    }
    note.textContent = 'Opening the camera…';
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      toggle.textContent = 'Stop camera';
      note.textContent = 'Ready. Point the camera at a ticket.';
      // Keep the picture and the result on screen together on a phone.
      toggle.parentElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
      scan();
    } catch {
      stop('Could not open the camera. Allow camera access, or type the code instead.');
    }
  });

  window.addEventListener('pagehide', () => stop());
})();
