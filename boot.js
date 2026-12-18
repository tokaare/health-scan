/**
 * boot.js — sci-fi "medbay terminal" boot sequence + passphrase unlock.
 *
 * The results are published only as data/results.enc.json (AES-256-GCM, key from
 * PBKDF2-SHA256). The passphrase typed here is the decryption key: nothing about
 * the results is readable until it is entered. There is no password in this file.
 * Re-encrypt after editing data with: node scripts/encrypt-data.mjs
 */

const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Skippable timing ---------- */

let skipping = reduceMotion;
const wakers = new Set();
function sleep(ms) {
  if (skipping) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); wakers.delete(done); resolve(); };
    const t = setTimeout(done, ms);
    wakers.add(done);
  });
}
function skip() {
  if (skipping) return;
  skipping = true;
  [...wakers].forEach((w) => w());
}

const rand = (a, b) => a + Math.random() * (b - a);

/* ---------- Decryption ---------- */

const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function decrypt(payload, passphrase) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(payload.salt), iterations: payload.iterations },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  // AES-GCM is authenticated: a wrong passphrase throws here.
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(payload.iv) }, key, fromB64(payload.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

/* ---------- Clock in the HUD ---------- */

function startClock() {
  const el = $('boot-clock');
  const pad = (n) => String(n).padStart(2, '0');
  const tick = () => {
    const d = new Date();
    el.textContent = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} · ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };
  tick();
  return setInterval(tick, 1000);
}

/* ---------- Log lines ---------- */

// Before unlock nothing about the results is known, so these lines are generic.
const PRE_LINES = [
  { text: 'Initialising bio-telemetry core', res: 'OK' },
  { text: 'Handshake with lab node TLN-01', res: 'LINKED' },
  { text: 'Calibrating spectral hemoanalyser', res: 'OK' },
  { text: 'Rendering holographic body model', res: 'READY' },
  { text: 'Encrypted sample archive · AES-256-GCM', res: 'SEALED', tone: 'watch' },
  { text: 'Subject identity lock', res: 'ENGAGED', tone: 'watch' },
];

// After unlock: lines built from the decrypted results.
function postLines(data) {
  const markers = data.groups.flatMap((g) => g.markers);
  const c = { action: 0, watch: 0, good: 0 };
  markers.forEach((m) => { c[m.status]++; });
  const d = (iso) => iso.split('-').reverse().slice(0, 2).join('.');
  const { meta } = data;
  return [
    { text: `Decrypting archive · blood ${d(meta.bloodDrawn)} · stool ${d(meta.stoolCollected)}`, res: 'OK' },
    { text: `Syncing lab orders [${meta.orders.length}]`, res: `${meta.orders.length}/${meta.orders.length}` },
    { text: `Mapping ${markers.length} biomarkers to anatomical mesh`, res: 'OK' },
    { text: 'Gut integrity sweep', res: 'CLEAR' },
    { text: 'Running anomaly detection', res: `${c.action} ACTION · ${c.watch} WATCH`, tone: c.action ? 'action' : 'watch' },
    { text: `Subject ${meta.subject.toUpperCase()}`, res: 'VERIFIED' },
  ];
}

const t0 = performance.now();

async function printLine(line) {
  const log = $('boot-log');
  const li = document.createElement('li');
  li.className = 'boot__line';
  const stamp = ((performance.now() - t0) / 1000).toFixed(3).padStart(7, '0');
  li.innerHTML = `<span class="boot__t">[${stamp}]</span><span class="boot__txt is-typing"></span>`;
  log.appendChild(li);
  const txt = li.querySelector('.boot__txt');

  for (let i = 0; i < line.text.length && !skipping; i += 2) {
    txt.textContent = line.text.slice(0, i + 2);
    await sleep(14);
  }
  txt.textContent = line.text;
  txt.classList.remove('is-typing');

  const lead = document.createElement('span');
  lead.className = 'boot__lead';
  li.appendChild(lead);
  await sleep(rand(120, 380));

  const res = document.createElement('span');
  res.className = `boot__res${line.tone ? ` boot__res--${line.tone}` : ''}`;
  res.textContent = line.res;
  li.appendChild(res);
}

function setProgress(p) {
  $('boot-bar').style.width = `${p}%`;
  $('boot-pct').textContent = `${String(Math.round(p)).padStart(3, '0')}%`;
}

function setStatus(text, cls) {
  const s = $('boot-status');
  s.textContent = text;
  s.classList.remove('is-locked-state', 'is-granted');
  if (cls) s.classList.add(cls);
}

/* ---------- Passphrase prompt ---------- */

function askForKey(payloadPromise) {
  return new Promise((resolve) => {
    const form = $('boot-auth');
    const input = $('boot-key');
    const mask = $('boot-mask');
    const msg = $('boot-msg');
    const panel = $('boot-panel');

    setStatus('LOCKED', 'is-locked-state');
    $('boot-skip').hidden = true;
    form.hidden = false;
    input.focus();

    input.addEventListener('input', () => {
      mask.textContent = '•'.repeat(input.value.length);
      msg.textContent = '';
      msg.className = 'boot__msg';
    });

    $('boot').addEventListener('pointerdown', (e) => {
      if (e.target !== input && !input.disabled) { e.preventDefault(); input.focus(); }
    });

    let attempts = 0;
    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy || !input.value) return;
      busy = true;
      input.disabled = true;
      msg.className = 'boot__msg';
      msg.textContent = 'VERIFYING KEY…';
      setStatus('VERIFYING');

      let data = null;
      try {
        data = await decrypt(await payloadPromise, input.value);
      } catch { /* wrong key (or damaged file) */ }

      if (data) {
        msg.className = 'boot__msg is-ok';
        msg.textContent = 'ACCESS GRANTED · KEY ACCEPTED';
        setStatus('UNLOCKED', 'is-granted');
        resolve(data);
        return;
      }

      attempts++;
      setStatus('LOCKED', 'is-locked-state');
      msg.className = 'boot__msg is-error';
      msg.textContent = `ACCESS DENIED · KEY NOT RECOGNISED [${String(attempts).padStart(2, '0')}]`;
      input.disabled = false;
      input.value = '';
      mask.textContent = '';
      input.focus();
      panel.classList.remove('is-shake');
      void panel.offsetWidth;
      panel.classList.add('is-shake');
      busy = false;
    });
  });
}

/* ---------- Public ---------- */

/**
 * Runs the boot log and the passphrase prompt, decrypts the results, prints the
 * post-unlock lines, awaits render(data) and then fades the terminal away.
 * @param {string} url  encrypted results file
 * @param {(data: object) => void|Promise<void>} render
 */
export async function runBoot(url, render) {
  const boot = $('boot');
  const clock = startClock();

  const payloadPromise = fetch(url).then((res) => {
    if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
    return res.json();
  });
  payloadPromise.catch(() => {}); // handled below

  if (!window.crypto?.subtle) {
    await printLine({ text: 'Secure context required (HTTPS or localhost)', res: 'HALT', tone: 'action' });
    setStatus('HALTED', 'is-locked-state');
    $('boot-skip').hidden = true;
    return;
  }

  const onSkipKey = (e) => {
    if (['Shift', 'Meta', 'Control', 'Alt', 'Tab'].includes(e.key) || e.metaKey || e.ctrlKey) return;
    e.preventDefault(); // the skip key must not land in the passphrase field
    skip();
  };
  window.addEventListener('keydown', onSkipKey);
  boot.addEventListener('pointerdown', skip);

  for (let i = 0; i < PRE_LINES.length; i++) {
    await printLine(PRE_LINES[i]);
    setProgress(((i + 1) / PRE_LINES.length) * 50);
  }

  try {
    await payloadPromise;
  } catch (err) {
    await printLine({ text: 'Sample archive unreachable', res: 'FAULT', tone: 'action' });
    setStatus('FAULT', 'is-locked-state');
    $('boot-skip').hidden = true;
    throw err;
  }
  await sleep(300);

  window.removeEventListener('keydown', onSkipKey);
  boot.removeEventListener('pointerdown', skip);

  const data = await askForKey(payloadPromise);

  // Post-unlock lines play at full speed again, even if the first part was skipped.
  skipping = reduceMotion;
  const lines = postLines(data);
  for (let i = 0; i < lines.length; i++) {
    await printLine(lines[i]);
    setProgress(50 + ((i + 1) / lines.length) * 50);
  }
  await render(data);
  await sleep(450);

  clearInterval(clock);
  const root = document.documentElement;
  const app = $('app');
  window.scrollTo(0, 0);
  root.classList.remove('is-locked');
  root.classList.add('is-revealing');
  app.inert = false;
  boot.classList.add('is-leaving');
  app.focus({ preventScroll: true });
  setTimeout(() => {
    boot.remove();
    root.classList.remove('is-revealing');
  }, reduceMotion ? 0 : 1300);
}
