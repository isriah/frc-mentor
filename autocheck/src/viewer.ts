import type { ProjectResult } from './project'

// A self-contained page: the field, each auto's paths, and the robot's outline moving along them,
// with the checker's findings on the timeline. No network, nothing loaded from elsewhere.

function viewData(result: ProjectResult) {
  const round = (n: number) => Math.round(n * 1000) / 1000
  return {
    field: {
      name: result.field.name,
      length: result.field.length,
      width: result.field.width,
      elements: result.field.elements.map(e => ({ name: e.name, kind: e.kind, outline: e.outline.map(p => [round(p.x), round(p.y)]) })),
      keepout: (result.field.centerKeepout ?? []).map(c => c.map(p => [round(p.x), round(p.y)])),
    },
    robot: {
      outline: result.robot.outline.map(p => [round(p.x), round(p.y)]),
      sides: result.robot.sides,
    },
    notes: result.notes,
    autos: result.autos.map(({ timeline, findings }) => {
      const samples: number[][] = []
      let last = -Infinity
      let lastPath: string | null = null
      timeline.samples.forEach((s, i) => {
        if (s.t - last >= 0.02 || s.path !== lastPath || i === timeline.samples.length - 1) {
          samples.push([round(s.t), round(s.x), round(s.y), round(s.heading), round(s.speed)])
          last = s.t
          lastPath = s.path
        }
      })
      return {
        name: timeline.auto,
        samples,
        paths: timeline.paths.map(p => ({ name: p.name, start: round(p.start), end: round(p.end) })),
        markers: timeline.markers.map(m => ({ t: round(m.t), label: m.label, kind: m.kind })),
        findings: findings.map(f => ({ ...f, t0: round(f.t0), t1: round(f.t1), at: f.at ? [round(f.at.x), round(f.at.y)] : null })),
        notes: timeline.notes,
      }
    }),
  }
}

export function viewerHtml(result: ProjectResult): string {
  const data = JSON.stringify(viewData(result)).replace(/</g, '\\u003c')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Auto check</title>
<style>
:root {
  --bg: #f6f7f9; --panel: #ffffff; --ink: #1d2128; --ink-2: #5b6370; --line: #d9dde3;
  --carpet: #e9ebee; --solid: #59616d; --drivable: #b9c3cf; --overhead: #8a96a6; --keepout: #c4372c;
  --path: #2f6fd6; --robot: #1d2128; --error: #c4372c; --warning: #c27c0e; --info: #5b6370; --accent: #2f6fd6;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #111418; --panel: #1a1e24; --ink: #e8eaed; --ink-2: #9aa3ae; --line: #2c323b;
    --carpet: #22272e; --solid: #8a94a3; --drivable: #3b4552; --overhead: #6b7788; --keepout: #e2574c;
    --path: #6aa0ff; --robot: #f1f3f5; --error: #ef6a5f; --warning: #e7a440; --info: #9aa3ae; --accent: #6aa0ff;
  }
}
:root[data-theme="dark"] {
  --bg: #111418; --panel: #1a1e24; --ink: #e8eaed; --ink-2: #9aa3ae; --line: #2c323b;
  --carpet: #22272e; --solid: #8a94a3; --drivable: #3b4552; --overhead: #6b7788; --keepout: #e2574c;
  --path: #6aa0ff; --robot: #f1f3f5; --error: #ef6a5f; --warning: #e7a440; --info: #9aa3ae; --accent: #6aa0ff;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 1200px; margin: 0 auto; padding: 16px; }
header { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-bottom: 12px; }
h1 { font-size: 18px; margin: 0; }
select, button { font: inherit; color: var(--ink); background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 4px 10px; }
button { cursor: pointer; }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.summary { color: var(--ink-2); }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px; }
canvas { display: block; width: 100%; height: auto; border-radius: 6px; touch-action: none; }
.controls { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin-top: 10px; }
.track { position: relative; flex: 1 1 260px; height: 28px; }
.track input { position: absolute; inset: 0; width: 100%; margin: 0; background: transparent; }
.bands { position: absolute; left: 0; right: 0; top: 11px; height: 6px; border-radius: 3px; background: var(--line); overflow: hidden; pointer-events: none; }
.bands span { position: absolute; top: 0; bottom: 0; min-width: 3px; }
.readout { font-variant-numeric: tabular-nums; color: var(--ink-2); min-width: 15ch; }
.layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
@media (min-width: 960px) { .layout { grid-template-columns: minmax(0, 1fr) 360px; } }
.findings { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.findings button { width: 100%; text-align: left; border-radius: 8px; padding: 8px 10px; display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; }
.findings button:hover { border-color: var(--ink-2); }
.badge { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .03em; padding: 1px 6px; border-radius: 4px; color: #fff; align-self: start; }
.badge.error { background: var(--error); } .badge.warning { background: var(--warning); } .badge.info { background: var(--info); }
.where { grid-column: 2; color: var(--ink-2); font-size: 12px; }
h2 { font-size: 14px; margin: 0 0 8px; }
.notes { color: var(--ink-2); font-size: 12px; margin: 8px 0 0; padding-left: 18px; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 14px; color: var(--ink-2); font-size: 12px; margin-top: 8px; }
.legend i { display: inline-block; width: 12px; height: 12px; border-radius: 2px; vertical-align: -2px; margin-right: 4px; }
.now { color: var(--ink-2); margin-top: 6px; min-height: 1.4em; }
</style>
</head>
<body>
<main>
  <header>
    <h1>Auto check</h1>
    <label>Auto <select id="auto" aria-label="Auto"></select></label>
    <span class="summary" id="summary"></span>
  </header>
  <div class="layout">
    <section class="card" aria-label="Field">
      <canvas id="field" role="img" aria-label="Top-down field with the robot's path"></canvas>
      <div class="controls">
        <button id="play" aria-label="Play">Play</button>
        <select id="speed" aria-label="Playback speed"><option value="0.25">0.25x</option><option value="0.5">0.5x</option><option value="1" selected>1x</option><option value="2">2x</option></select>
        <div class="track"><div class="bands" id="bands"></div><input id="time" type="range" min="0" max="1" step="0.01" value="0" aria-label="Time"></div>
        <span class="readout" id="readout"></span>
      </div>
      <div class="now" id="now"></div>
      <div class="legend">
        <span><i style="background:var(--solid)"></i>solid</span>
        <span><i style="background:var(--drivable)"></i>drive over</span>
        <span><i style="border:2px dashed var(--overhead)"></i>drive under</span>
        <span><i style="background:var(--path)"></i>path</span>
        <span>Robot turns <b style="color:var(--warning)">amber</b> or <b style="color:var(--error)">red</b> during a finding. The thick edge is the front.</span>
      </div>
    </section>
    <aside class="card" aria-label="Findings">
      <h2 id="findings-title">Findings</h2>
      <ul class="findings" id="findings"></ul>
      <ul class="notes" id="notes"></ul>
    </aside>
  </div>
</main>
<script>
const DATA = ${data};
const $ = id => document.getElementById(id);
const canvas = $('field'), ctx = canvas.getContext('2d');
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let auto = DATA.autos[0], t = 0, playing = false, last = 0;

for (const [i, a] of DATA.autos.entries()) {
  const errors = a.findings.filter(f => f.severity === 'error').length, warnings = a.findings.filter(f => f.severity === 'warning').length;
  const o = document.createElement('option'); o.value = i;
  o.textContent = a.name + (errors ? ' — ' + errors + ' error' + (errors > 1 ? 's' : '') : warnings ? ' — ' + warnings + ' warning' + (warnings > 1 ? 's' : '') : '');
  $('auto').append(o);
}
$('auto').onchange = () => { auto = DATA.autos[+$('auto').value]; t = 0; playing = false; setup(); };

const end = () => auto.samples.length ? auto.samples[auto.samples.length - 1][0] : 0;
function pose(time) {
  const s = auto.samples; if (!s.length) return null;
  let lo = 0, hi = s.length - 1;
  if (time <= s[0][0]) return s[0]; if (time >= s[hi][0]) return s[hi];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid][0] <= time) lo = mid; else hi = mid; }
  const a = s[lo], b = s[hi], f = b[0] > a[0] ? (time - a[0]) / (b[0] - a[0]) : 0;
  let dh = b[3] - a[3]; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
  return [time, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + dh * f, a[4] + (b[4] - a[4]) * f];
}
function activeFinding(time) {
  const live = auto.findings.filter(f => f.severity !== 'info' && time >= f.t0 - 0.02 && time <= f.t1 + 0.02);
  return live.find(f => f.severity === 'error') || live[0] || null;
}

let scale = 1;
function resize() {
  const w = canvas.parentElement.clientWidth - 24, ratio = window.devicePixelRatio || 1;
  scale = w / DATA.field.length;
  canvas.width = Math.round(w * ratio); canvas.height = Math.round(DATA.field.width * scale * ratio);
  canvas.style.height = (DATA.field.width * scale) + 'px';
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  draw();
}
const X = x => x * scale, Y = y => (DATA.field.width - y) * scale;
function poly(points) { ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))); ctx.closePath(); }

function draw() {
  const W = DATA.field.length * scale, H = DATA.field.width * scale;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = css('--carpet'); ctx.fillRect(0, 0, W, H);
  for (const c of DATA.field.keepout) { poly(c); ctx.fillStyle = css('--drivable'); ctx.fill(); }
  for (const e of DATA.field.elements) {
    poly(e.outline);
    if (e.kind === 'solid') { ctx.fillStyle = css('--solid'); ctx.fill(); }
    else if (e.kind === 'drivable') { ctx.fillStyle = css('--drivable'); ctx.fill(); }
    else if (e.kind === 'keepout') { ctx.globalAlpha = .25; ctx.fillStyle = css('--keepout'); ctx.fill(); ctx.globalAlpha = 1; }
    else { ctx.setLineDash([6, 4]); ctx.strokeStyle = css('--overhead'); ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]); }
  }
  ctx.strokeStyle = css('--solid'); ctx.lineWidth = 2; ctx.strokeRect(1, 1, W - 2, H - 2);
  // Paths
  ctx.strokeStyle = css('--path'); ctx.lineWidth = 2; ctx.globalAlpha = .55; ctx.beginPath();
  for (const s of auto.samples) { if (s === auto.samples[0]) ctx.moveTo(X(s[1]), Y(s[2])); else ctx.lineTo(X(s[1]), Y(s[2])); }
  ctx.stroke(); ctx.globalAlpha = 1;
  // Finding spots
  for (const f of auto.findings) {
    if (!f.at || f.severity === 'info') continue;
    ctx.beginPath(); ctx.arc(X(f.at[0]), Y(f.at[1]), 4, 0, 2 * Math.PI);
    ctx.fillStyle = css(f.severity === 'error' ? '--error' : '--warning'); ctx.fill();
  }
  // Robot
  const p = pose(t); if (!p) return;
  const finding = activeFinding(t);
  const color = finding ? css(finding.severity === 'error' ? '--error' : '--warning') : css('--robot');
  const c = Math.cos(p[3]), s = Math.sin(p[3]);
  const corners = DATA.robot.outline.map(([x, y]) => [p[1] + x * c - y * s, p[2] + x * s + y * c]);
  poly(corners); ctx.globalAlpha = .18; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1;
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  // Front edge (corners 1 and 2 are front-right and front-left of the rectangle) and heading arrow
  ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(X(corners[1][0]), Y(corners[1][1])); ctx.lineTo(X(corners[2][0]), Y(corners[2][1])); ctx.stroke();
  const tip = [p[1] + 0.6 * c, p[2] + 0.6 * s];
  ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(p[1]), Y(p[2])); ctx.lineTo(X(tip[0]), Y(tip[1])); ctx.stroke();
}

function update() {
  $('time').value = t;
  const p = pose(t), finding = activeFinding(t);
  const current = auto.paths.find(x => t >= x.start - 1e-6 && t <= x.end + 1e-6);
  const markers = auto.markers.filter(m => m.kind !== 'path' && Math.abs(m.t - t) < 0.15).map(m => m.label);
  $('readout').textContent = t.toFixed(2) + ' s / ' + end().toFixed(2) + ' s';
  $('now').textContent = p ? (current ? current.name : 'stopped') + ' · ' + p[4].toFixed(1) + ' m/s · heading ' + Math.round(p[3] * 180 / Math.PI) + '°' +
    (markers.length ? ' · ' + markers.join(', ') : '') + (finding ? ' · ' + finding.message : '') : '';
  draw();
}

function setup() {
  $('time').max = end(); $('time').step = 0.01;
  const bands = $('bands'); bands.replaceChildren();
  for (const f of auto.findings) {
    if (f.severity === 'info' || end() === 0) continue;
    const b = document.createElement('span');
    b.style.left = (f.t0 / end() * 100) + '%'; b.style.width = (Math.max(f.t1 - f.t0, 0) / end() * 100) + '%';
    b.style.background = css(f.severity === 'error' ? '--error' : '--warning'); bands.append(b);
  }
  const errors = auto.findings.filter(f => f.severity === 'error').length, warnings = auto.findings.filter(f => f.severity === 'warning').length;
  $('summary').textContent = auto.paths.length + ' path' + (auto.paths.length === 1 ? '' : 's') + ', ' + end().toFixed(1) + ' s of driving · ' +
    (errors + warnings ? errors + ' error' + (errors === 1 ? '' : 's') + ', ' + warnings + ' warning' + (warnings === 1 ? '' : 's') : 'no problems found');
  const list = $('findings'); list.replaceChildren();
  $('findings-title').textContent = auto.findings.length ? 'Findings' : 'No findings';
  for (const f of auto.findings) {
    const li = document.createElement('li'), b = document.createElement('button');
    b.innerHTML = '<span class="badge ' + f.severity + '"></span><span class="msg"></span><span class="where"></span>';
    b.querySelector('.badge').textContent = f.severity === 'warning' ? 'warn' : f.severity;
    b.querySelector('.msg').textContent = f.message;
    b.querySelector('.where').textContent = (f.path || 'between paths') + ' · ' + f.t0.toFixed(2) + ' s';
    b.onclick = () => { playing = false; $('play').textContent = 'Play'; t = f.t0; update(); };
    li.append(b); list.append(li);
  }
  const notes = $('notes'); notes.replaceChildren();
  for (const n of [...auto.notes, ...DATA.notes]) { const li = document.createElement('li'); li.textContent = n; notes.append(li); }
  $('play').textContent = 'Play';
  update();
}

$('time').oninput = () => { t = +$('time').value; playing = false; $('play').textContent = 'Play'; update(); };
$('play').onclick = () => { if (t >= end()) t = 0; playing = !playing; $('play').textContent = playing ? 'Pause' : 'Play'; last = performance.now(); requestAnimationFrame(tick); };
function tick(now) {
  if (!playing) return;
  t = Math.min(end(), t + (now - last) / 1000 * +$('speed').value); last = now;
  if (t >= end()) { playing = false; $('play').textContent = 'Play'; }
  update(); if (playing) requestAnimationFrame(tick);
}
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
  if (e.key === ' ') { e.preventDefault(); $('play').click(); }
  if (e.key === 'ArrowRight') { t = Math.min(end(), t + 0.05); update(); }
  if (e.key === 'ArrowLeft') { t = Math.max(0, t - 0.05); update(); }
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
window.addEventListener('resize', resize);
setup(); resize();
</script>
</body>
</html>
`
}
