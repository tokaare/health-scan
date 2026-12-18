/**
 * body-scan.js — animated holographic full-body scan (canvas 2D, no dependencies).
 *
 * Usage:
 *   import { mountBodyScan } from './body-scan.js';
 *   const stop = mountBodyScan(document.querySelector('#scan'), { mode: 'glass' });
 *   // later: stop();
 *
 * The canvas is sized by CSS (width/height 100% of its container); the script
 * handles devicePixelRatio and resizes itself every frame if the box changes.
 *
 * Modes: 'glass' (chosen style: soft cyan→violet dots, slow pulse, halo),
 *        'holo' (bright cyan dots + sweeping scan line),
 *        'tactical' (wireframe rings + amber radar sweep).
 *
 * Respects prefers-reduced-motion: draws one still frame and stops.
 * The figure is a generic procedural human (capsules + elliptical rings).
 */

function segment(out, p0, p1, rx0, rx1, rz, step, n) {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  const len = Math.hypot(dx, dy);
  const steps = Math.max(2, Math.round(len / step));
  const nx = -dy / len, ny = dx / len; // normal to the axis in the x-y plane
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const cx = p0[0] + dx * f, cy = p0[1] + dy * f;
    const r = rx0 + (rx1 - rx0) * f;
    const ring = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const c = Math.cos(a) * r, s = Math.sin(a) * r * rz;
      ring.push([cx + nx * c, cy + ny * c, s]);
    }
    out.push({ y: cy, pts: ring });
  }
}

/** Body in metres-ish units: y = 0 at the feet, ~1.73 at the top of the head. */
function buildBody() {
  const R = [];
  const st = 0.032;
  for (let y = 1.51; y <= 1.735; y += st) { // head
    const r = Math.sqrt(Math.max(0, 0.0121 - (y - 1.62) ** 2));
    const ring = [];
    for (let k = 0; k < 22; k++) {
      const a = (k / 22) * Math.PI * 2;
      ring.push([Math.cos(a) * r * 0.88, y, Math.sin(a) * r]);
    }
    R.push({ y, pts: ring });
  }
  segment(R, [0, 1.44], [0, 1.51], 0.05, 0.048, 1, st, 14);   // neck
  segment(R, [0, 1.05], [0, 1.30], 0.15, 0.19, 0.62, st, 30); // waist → chest
  segment(R, [0, 1.30], [0, 1.43], 0.19, 0.20, 0.58, st, 30); // chest → shoulders
  segment(R, [0, 0.84], [0, 1.05], 0.17, 0.15, 0.68, st, 30); // pelvis
  for (const sd of [-1, 1]) {
    segment(R, [sd * 0.095, 0.84], [sd * 0.085, 0.46], 0.08, 0.055, 1, st, 16); // thigh
    segment(R, [sd * 0.085, 0.46], [sd * 0.08, 0.06], 0.052, 0.038, 1, st, 14); // shin
    segment(R, [sd * 0.215, 1.40], [sd * 0.31, 1.13], 0.048, 0.04, 1, st, 12);  // upper arm
    segment(R, [sd * 0.31, 1.13], [sd * 0.40, 0.88], 0.038, 0.03, 1, st, 12);   // forearm
    segment(R, [sd * 0.40, 0.88], [sd * 0.43, 0.78], 0.032, 0.02, 1, st, 10);   // hand
  }
  return R;
}

export function mountBodyScan(canvas, { mode = 'glass' } = {}) {
  const rings = buildBody();
  const g = canvas.getContext('2d');
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let raf = 0;

  function draw(t) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    const ang = t * (mode === 'glass' ? 0.00025 : 0.0004); // glass ≈ 25 s per turn
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const S = Math.min((H * 0.84) / 1.8, (W * 0.9) / 1.0);
    const cx = W / 2, base = H * 0.93;
    const scanY = (Math.sin(t * 0.0009) * 0.5 + 0.5) * 1.8;
    const proj = (p) => {
      const x = p[0] * ca + p[2] * sa, z = -p[0] * sa + p[2] * ca;
      const k = 3 / (3 + z);
      return [cx + x * S * k, base - p[1] * S, z];
    };

    if (mode === 'glass') { // soft halo behind the figure
      const hg = g.createRadialGradient(cx, H * 0.48, 10, cx, H * 0.48, H * 0.5);
      hg.addColorStop(0, `rgba(120,140,255,${0.16 + 0.06 * Math.sin(t * 0.002)})`);
      hg.addColorStop(1, 'rgba(120,140,255,0)');
      g.fillStyle = hg;
      g.fillRect(0, 0, W, H);
    }
    if (mode === 'tactical') { // radar at the feet
      g.save(); g.translate(cx, base + 4); g.scale(1, 0.28);
      g.strokeStyle = 'rgba(56,214,245,0.35)'; g.lineWidth = 1;
      for (const f of [0.55, 0.38, 0.22]) { g.beginPath(); g.arc(0, 0, W * f * 0.6, 0, Math.PI * 2); g.stroke(); }
      const sw = t * 0.002;
      g.strokeStyle = 'rgba(255,182,72,0.85)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(sw) * W * 0.33, Math.sin(sw) * W * 0.33); g.stroke();
      g.restore();
    }

    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i];
      const near = Math.max(0, 1 - Math.abs(ring.y - scanY) / 0.08);
      const P = ring.pts;
      if (mode === 'tactical') {
        if (i % 2) continue;
        g.beginPath();
        for (let k = 0; k <= P.length; k++) {
          const q = proj(P[k % P.length]);
          if (k === 0) g.moveTo(q[0], q[1]); else g.lineTo(q[0], q[1]);
        }
        g.strokeStyle = near > 0 ? `rgba(255,214,140,${0.35 + near * 0.6})` : 'rgba(56,214,245,0.42)';
        g.lineWidth = 1; g.stroke();
        continue;
      }
      for (let k = 0; k < P.length; k++) {
        const q = proj(P[k]);
        const depth = 0.45 + 0.55 * (1 - (q[2] + 0.25) / 0.5);
        if (mode === 'glass') {
          const mix = ring.y / 1.8; // cyan at the feet → violet at the head
          const r = Math.round(90 + 80 * mix), gg = Math.round(200 - 60 * mix);
          const a = (0.3 + 0.35 * depth) * (0.8 + 0.2 * Math.sin(t * 0.002 + ring.y * 4));
          g.fillStyle = `rgba(${r},${gg},255,${a.toFixed(3)})`;
          g.fillRect(q[0] - 1, q[1] - 1, 2, 2);
        } else {
          const a2 = Math.min(1, 0.25 + 0.5 * depth + near * 0.6);
          g.fillStyle = near > 0.3 ? `rgba(235,250,255,${a2})` : `rgba(70,225,255,${a2.toFixed(3)})`;
          const s = near > 0.3 ? 2.2 : 1.5;
          g.fillRect(q[0] - s / 2, q[1] - s / 2, s, s);
        }
      }
    }
    if (mode !== 'glass') { // horizontal scan line
      const sy = base - scanY * S;
      const col = mode === 'tactical' ? '255,182,72' : '120,235,255';
      const lg = g.createLinearGradient(0, sy - 14, 0, sy + 14);
      lg.addColorStop(0, `rgba(${col},0)`); lg.addColorStop(0.5, `rgba(${col},0.35)`); lg.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = lg; g.fillRect(W * 0.06, sy - 14, W * 0.88, 28);
      g.fillStyle = `rgba(${col},0.9)`; g.fillRect(W * 0.06, sy - 0.5, W * 0.88, 1);
    }
    g.globalCompositeOperation = 'source-over';
  }

  if (reduce) {
    requestAnimationFrame(() => draw(0));
    return () => {};
  }
  const loop = (t) => { draw(t || 0); raf = requestAnimationFrame(loop); };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}
