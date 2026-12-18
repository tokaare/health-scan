import { mountBodyScan } from './src/body-scan.js';
import { runBoot } from './boot.js';

const FILTERS = ['all', 'action', 'watch', 'good'];
const TILE_LABELS = { all: 'All markers', action: 'Needs action', watch: 'Keep an eye', good: 'All good' };

const state = { filter: 'all', data: null };
const $ = (id) => document.getElementById(id);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const pct = (x, a, b) => Math.max(0, Math.min(100, ((x - a) / (b - a)) * 100));

/** "2026-12-01" → "01.12" */
const shortDate = (iso) => {
  const [, m, d] = String(iso).split('-');
  return `${d}.${m}`;
};

function allMarkers(data) {
  return data.groups.flatMap((g) => g.markers);
}

function counts(data) {
  const c = { all: 0, action: 0, watch: 0, good: 0 };
  for (const m of allMarkers(data)) { c.all++; c[m.status]++; }
  return c;
}

/* ---------- Static parts (rendered once) ---------- */

function renderMeta(data) {
  const { meta } = data;
  const total = allMarkers(data).length;
  document.title = meta.title;
  $('subtitle').textContent = `${meta.subject} · ${meta.panels}`;
  $('orders').textContent = `Orders ${meta.orders.join(' · ')}`;
  $('draws').textContent = `Blood ${shortDate(meta.bloodDrawn)}${meta.fasted ? ', fasted' : ''} · Stool ${shortDate(meta.stoolCollected)}`;
  $('bay-count').textContent = `${total} MARKERS`;
  $('verdict-title').textContent = meta.gutVerdict.title;
  $('verdict-text').textContent = meta.gutVerdict.text;
  $('verdict-next').textContent = meta.gutVerdict.next;
  $('footnote').textContent = meta.footnote;
}

/* Scan callouts (meta.scanCallouts). Offsets are relative to the bay's horizontal centre
   (the figure is centred), so they stay on the body if the bay narrows. */
function renderCallouts(data) {
  const byName = new Map(allMarkers(data).map((m) => [m.name, m]));
  $('callouts').innerHTML = (data.meta.scanCallouts || []).map((c) => {
    const m = byName.get(c.marker);
    if (!m) return '';
    const s = m.status === 'action' ? 'action' : 'watch';
    return `
      <div class="callout-line callout-line--${s}" aria-hidden="true"
           style="left: calc(50% + ${c.line.left}px); top: ${c.top + 13}px; width: ${c.line.width}px"></div>
      <div class="callout callout--${s}" style="left: calc(50% + ${c.pill}px); top: ${c.top}px">${esc(c.short)} ${esc(m.value)}</div>`;
  }).join('');
}

function renderTiles(data) {
  const c = counts(data);
  $('tiles').innerHTML = FILTERS.map((f) => `
    <button type="button" class="tile tile--${f}" data-filter="${f}" aria-pressed="false">
      <span class="tile__count">${c[f]}</span>
      <span class="tile__label">${TILE_LABELS[f]}</span>
    </button>`).join('');
  $('tiles').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (btn) setFilter(btn.dataset.filter, true);
  });
}

function renderPriorities(data) {
  const rank = { action: 0, watch: 1 };
  const items = allMarkers(data)
    .filter((m) => m.status !== 'good')
    .sort((a, b) => rank[a.status] - rank[b.status]);
  const label = data.meta.statuses;
  $('priorities').innerHTML = items.map((m) => `
    <li class="priority s-${m.status}">
      <span class="priority__dot" role="img" aria-label="${esc(label[m.status])}"></span>
      <span class="priority__name">${esc(m.name)}</span>
      <span class="priority__note">${esc(m.note)}</span>
    </li>`).join('');
}

function rangeCell(m) {
  if (m.numericValue === null || m.numericValue === undefined) {
    return '<span class="pill pill--qual">Not detected</span>';
  }
  const lo = pct(m.normalLow, m.scaleMin, m.scaleMax);
  const hi = pct(m.normalHigh, m.scaleMin, m.scaleMax);
  const pos = pct(m.numericValue, m.scaleMin, m.scaleMax);
  const desc = `${m.value} ${m.unit}`.trim() + `, normal range ${m.normalRangeText}`;
  return `
    <div class="range" role="img" aria-label="${esc(desc)}">
      <div class="range__track"></div>
      <div class="range__band" style="left: ${lo.toFixed(1)}%; width: ${(hi - lo).toFixed(1)}%"></div>
      <div class="range__dot" style="left: ${pos.toFixed(1)}%"></div>
    </div>`;
}

function renderGroups(data) {
  const label = data.meta.statuses;
  $('groups').innerHTML = data.groups.map((g) => {
    const headId = `g-${g.code}`;
    const rows = g.markers.map((m) => `
      <tr class="s-${m.status}" data-status="${m.status}">
        <th scope="row">
          <div class="marker">
            <span class="marker__name">${esc(m.name)}</span>
            <span class="marker__expl">${esc(m.explanation)}</span>
            ${m.note ? `<span class="marker__note">→ ${esc(m.note)}</span>` : ''}
          </div>
        </th>
        <td class="result"><span class="result__value">${esc(m.value)}</span> <span class="result__unit">${esc(m.unit)}</span></td>
        <td class="normal">${esc(m.normalRangeText)}</td>
        <td>${rangeCell(m)}</td>
        <td><span class="pill pill--status">${esc(label[m.status])}</span></td>
      </tr>`).join('');
    const bodyId = `gb-${g.code}`;
    return `
      <section class="group" data-group="${esc(g.code)}" aria-labelledby="${headId}">
        <h2>
          <button type="button" class="group__toggle" id="${headId}" aria-expanded="true" aria-controls="${bodyId}">
            <span class="group__title"><span class="group__code">${esc(g.code)}</span>${esc(g.title)}</span>
            <span class="group__meta">
              <span class="group__sub">${esc(g.subtitle)}</span>
              <span class="group__count" data-count>${g.markers.length} markers</span>
              <span class="group__chev" aria-hidden="true"></span>
            </span>
          </button>
        </h2>
        <div class="group__body" id="${bodyId}"><div class="group__clip"><div class="group__content">
        <div class="table-wrap" role="region" aria-labelledby="${headId}" tabindex="0">
          <table class="t">
            <thead>
              <tr>
                <th scope="col" class="col-marker">MARKER</th>
                <th scope="col" class="col-result">RESULT</th>
                <th scope="col" class="col-normal">NORMAL</th>
                <th scope="col" class="col-bar">WHERE YOU STAND</th>
                <th scope="col" class="col-status">STATUS</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        </div></div></div>
      </section>`;
  }).join('');

  $('groups').addEventListener('click', (e) => {
    const btn = e.target.closest('.group__toggle');
    if (!btn) return;
    const section = btn.closest('.group');
    const expanded = btn.getAttribute('aria-expanded') === 'true';
    btn.setAttribute('aria-expanded', String(!expanded));
    section.classList.toggle('is-collapsed', expanded);
    section.querySelector('.group__body').inert = expanded; // keep hidden tables out of the tab order
  });
}

/* ---------- Filter state ---------- */

function applyFilter() {
  const f = state.filter;
  const total = allMarkers(state.data).length;
  const legend = { all: `all ${total} markers`, action: 'needs action', watch: 'keep an eye', good: 'all good' };

  for (const btn of $('tiles').querySelectorAll('[data-filter]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.filter === f));
  }
  $('filter-label').textContent = legend[f];

  for (const section of $('groups').querySelectorAll('.group')) {
    let visible = 0;
    const rows = section.querySelectorAll('tbody tr');
    for (const tr of rows) {
      const show = f === 'all' || tr.dataset.status === f;
      tr.hidden = !show;
      if (show) visible++;
    }
    // Keep the "no border on last row" rule correct while rows are hidden.
    const shown = [...rows].filter((tr) => !tr.hidden);
    rows.forEach((tr) => tr.classList.toggle('is-last', tr === shown[shown.length - 1]));
    section.hidden = visible === 0;
    section.querySelector('[data-count]').textContent =
      f === 'all' ? `${rows.length} markers` : `${visible} of ${rows.length}`;
  }

  const groups = $('groups');
  groups.classList.remove('is-fading');
  void groups.offsetWidth; // restart the cross-fade
  groups.classList.add('is-fading');
}

function setFilter(f, push) {
  if (!FILTERS.includes(f)) f = 'all';
  state.filter = f;
  if (push) {
    const hash = f === 'all' ? '' : `#${f}`;
    history.replaceState(null, '', hash || location.pathname + location.search);
  }
  applyFilter();
  // Picked from the stuck bar deep in the page: jump to the top of the filtered results.
  if (push && $('toolbar').classList.contains('is-stuck')) {
    const bar = $('toolbar').getBoundingClientRect();
    const top = $('groups').getBoundingClientRect().top + window.scrollY - bar.bottom - 16;
    if (top < window.scrollY) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
    }
  }
}

/* ---------- Sticky filter bar ----------
   When the bar sticks it switches to compact tiles. The height it loses is given back
   as margin-bottom so the content below doesn't jump. */

function setupStickyToolbar() {
  const bar = $('toolbar');
  const sentinel = $('toolbar-sentinel');
  let stuck = false;

  const apply = () => {
    bar.classList.remove('is-stuck');
    bar.style.marginBottom = '';
    if (!stuck) return;
    const full = bar.offsetHeight;
    bar.classList.add('is-stuck');
    bar.style.marginBottom = `${full - bar.offsetHeight}px`;
  };

  const top = parseFloat(getComputedStyle(bar).top) || 0;
  new IntersectionObserver(([entry]) => {
    const next = !entry.isIntersecting && entry.boundingClientRect.top < top + 1;
    if (next !== stuck) { stuck = next; apply(); }
  }, { rootMargin: `-${top + 1}px 0px 0px 0px`, threshold: 0 }).observe(sentinel);

  window.addEventListener('resize', apply);
}

const filterFromHash = () => location.hash.replace('#', '') || 'all';

/* ---------- Body scan (paused while the tab is hidden) ---------- */

function startScan() {
  const canvas = $('scan');
  let stop = mountBodyScan(canvas, { mode: 'glass' });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stop(); stop = () => {}; }
    else { stop(); stop = mountBodyScan(canvas, { mode: 'glass' }); }
  });
}

/* ---------- Boot ---------- */

function render(data) {
  state.data = data;
  renderMeta(data);
  renderCallouts(data);
  renderTiles(data);
  renderPriorities(data);
  renderGroups(data);
  setFilter(filterFromHash(), false);
  setupStickyToolbar();
  $('groups').addEventListener('animationend', () => $('groups').classList.remove('is-fading'));
  window.addEventListener('hashchange', () => setFilter(filterFromHash(), false));
}

/* The dashboard renders only after the boot screen has decrypted the results. */
startScan();
runBoot('data/results.enc.json', render).catch((err) => console.warn(err));
