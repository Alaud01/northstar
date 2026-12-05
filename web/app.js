/* Northstar dashboard — replays a recorded meal session from data/sessions.js */
(() => {
const D = window.NORTHSTAR;
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const cssv = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const fmt0 = v => Math.round(v).toLocaleString('en-US');
const fmt1 = v => (Math.round(v * 10) / 10).toFixed(1);
const fmt2 = v => v.toFixed(2);
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const DAILY = {protein_g: 50, carbs_g: 275, fat_g: 78, sugar_g: 50, fiber_g: 28, sodium_mg: 2300};
const LIMITS = new Set(['fat_g', 'sodium_mg']);   // going over is a warning; protein and fiber are goals
const NO_DV = new Set(['sugar_g']);               // the FDA 50 g value is for added sugars; we only know total sugars
// each food keeps one colour across every meal (validated categorical set --f1..--f5)
const FOOD_COLOR = {drinks: 1, burger: 2, fries: 5, carrots: 3, chocolate: 4, noodles: 4, salmon: 5, pickles: 3, 'ice-cream': 1, beer: 1, pizza: 2, wings: 5, chips: 4};
const ICON = {
  play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  sun: 'M12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10zM11 1h2v3h-2zM11 20h2v3h-2zM1 11h3v2H1zM20 11h3v2h-3zM4.2 5.6l1.4-1.4 2.1 2.1-1.4 1.4zM16.3 17.7l1.4-1.4 2.1 2.1-1.4 1.4zM4.2 18.4l2.1-2.1 1.4 1.4-2.1 2.1zM16.3 6.3l2.1-2.1 1.4 1.4-2.1 2.1z',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  vol: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z',
  mute: 'M3 9v6h4l5 5V4L7 9H3zm13.6 3l2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z',
  replay: 'M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z',
};

if (!D) { document.body.innerHTML = '<p style="padding:24px">Missing data/sessions.js. Run scripts/build_all.sh.</p>'; return; }

const audio = $('audio');
let S = null, colorVar = {}, t = 0, speed = 1, playing = false, started = false, useAudio = true, lastFrame = performance.now();
let startSec = 0, kcalSeries = [], lastLogCount = -1, hoverT = null, pinned = false, dirty = true, hasAlcohol = false;
let logExpanded = false, tracksExpanded = false, forceSeries = [], roKey = '';

// ---------- helpers ----------
const clockStr = sec => { const s = Math.floor(startSec + sec); const h = Math.floor(s / 3600) % 24, m = Math.floor(s % 3600 / 60), x = s % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`; };
const parseClock = c => { const [h, m, s] = c.split(':').map(Number); return h * 3600 + m * 60 + s; };
const idx = sec => Math.max(0, Math.min(S.series.force.length - 1, Math.floor(sec * S.series.hz)));
const color = k => `var(${colorVar[k]})`;
function upperBound(arr, sec) { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].t <= sec) lo = m + 1; else hi = m; } return lo; }
const eventAt = sec => S.events.find(e => e.t0 <= sec && sec <= e.t1) || null;
function lastEventBefore(sec) { let r = null; for (const e of S.events) if (e.t0 <= sec) r = e; return r; }
function intakeAt(sec) {
  const n = {kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, sugar_g: 0, fiber_g: 0, sodium_mg: 0, alcohol_g: 0};
  for (const e of S.events) if (e.t0 <= sec) for (const k in n) n[k] += e.nutr[k] || 0;
  return n;
}
// bite force shown everywhere = peak over the last 0.5 s, so every readout agrees
const forceAt = i => forceSeries[i] || 0;
const isDark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')) === 'dark';
const narrowUI = () => innerWidth < 600;
const amount = (v, u) => { const s = el('span', 'nw'); s.textContent = `${v} ${u}`; return s; };

// Running food recognition: combine the model's per-bite probabilities for this food so far.
function recognition(food, sec) {
  const evs = S.events.filter(e => e.food === food && e.t0 <= sec);
  const C = D.model.classes, logp = new Array(C.length).fill(0);
  evs.forEach(e => e.probs.forEach((p, j) => { logp[j] += 0.35 * Math.log(Math.max(p, 1e-4)); }));
  const mx = Math.max(...logp), ex = logp.map(v => Math.exp(v - mx)), z = ex.reduce((a, b) => a + b, 0);
  const ac = evs[0].audioClass;
  const ranked = C.map((c, j) => [D.classLabels[c], ex[j] / z, c === ac]).sort((a, b) => b[1] - a[1]);
  return {n: evs.length, type: evs[0].type, top: ranked.slice(0, 3)};
}

// ---------- theme ----------
function syncThemeIcon() {
  const dark = isDark();
  $('themeIcon').setAttribute('d', dark ? ICON.sun : ICON.moon);
  $('themeBtn').setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#040A17' : '#EEF4FA');
}
try { const saved = localStorage.getItem('northstar-theme'); document.documentElement.dataset.theme = saved === 'light' ? 'light' : 'dark'; } catch (e) { document.documentElement.dataset.theme = 'dark'; }
$('themeBtn').onclick = () => { document.documentElement.dataset.theme = isDark() ? 'light' : 'dark'; try { localStorage.setItem('northstar-theme', document.documentElement.dataset.theme); } catch (e) {} syncThemeIcon(); if (S) buildTimeline(); dirty = true; };
syncThemeIcon();

// ---------- meal picker ----------
D.sessions.forEach(s => {
  const b = el('button'); b.setAttribute('role', 'tab'); b.dataset.id = s.id;
  b.append(el('b', '', s.title), el('span', '', `${s.day} ${s.start.slice(0, 5)} · ${s.subtitle}`));
  b.setAttribute('aria-label', `${s.title}: ${s.subtitle}`);
  b.onclick = () => load(s.id);
  b.onkeydown = ev => { if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return; const bs = [...document.querySelectorAll('#sessionTabs button')], k = (bs.indexOf(b) + (ev.key === 'ArrowRight' ? 1 : -1) + bs.length) % bs.length; bs[k].focus(); bs[k].click(); };
  $('sessionTabs').append(b);
});

// ---------- sensor tiles ----------
const TILES = [
  {id: 'bites', k: 'Bites'}, {id: 'chews', k: 'Chews'}, {id: 'pH', k: 'Acidity'}, {id: 'temp', k: 'Temperature'},
  {id: 'na', k: 'Saltiness'}, {id: 'glu', k: 'Sweetness'}, {id: 'eth', k: 'Alcohol'}, {id: 'rate', k: 'Chewing pace'},
];
const tileEls = {};
TILES.forEach(d => {
  const tile = el('div', 'tile'); const v = el('div', 'v'); const vs = el('span'); const vu = el('small'); v.append(vs, vu);
  const chip = el('span', 'chip'); tile.append(el('div', 'k', d.k), v, chip); $('tiles').append(tile); tileEls[d.id] = {vs, vu, chip};
});
const setTile = (id, v, unit, note, alert = false) => { const x = tileEls[id]; x.vs.textContent = v; x.vu.textContent = unit; x.chip.textContent = note; x.chip.className = 'chip' + (alert ? ' alert' : ''); };
$('tilesMore').onclick = () => { const all = $('tiles').classList.toggle('all'); $('tilesMore').textContent = all ? 'Show fewer readings' : 'Show all 8 readings'; $('tilesMore').setAttribute('aria-expanded', String(all)); };

const MACROS = [['protein_g', 'Protein', 'g'], ['carbs_g', 'Carbs', 'g'], ['fat_g', 'Fat', 'g'], ['sugar_g', 'Sugar', 'g'], ['fiber_g', 'Fiber', 'g'], ['sodium_mg', 'Sodium', 'mg']];
const macroEls = {};
MACROS.forEach(([k, name, u]) => {
  const r = el('div', 'mrow'); const bar = el('div', 'bar'); const fill = el('i'); bar.append(fill);
  const v = el('span', 'v'); const vn = el('span'); const vp = el('small'); v.append(vn, vp);
  r.title = NO_DV.has(k) ? 'Total sugars, including natural sugars (no daily value)' : `${LIMITS.has(k) ? 'Daily limit' : 'Daily goal'}: ${DAILY[k].toLocaleString('en-US')} ${u}`;
  if (NO_DV.has(k)) r.classList.add('nodv');
  r.append(el('span', '', NO_DV.has(k) ? 'Total sugars' : name), bar, v); $('macros').append(r); macroEls[k] = {r, fill, vn, vp, u};
});

// ---------- load a meal ----------
function load(id) {
  pause();
  S = D.sessions.find(s => s.id === id) || D.sessions[0];
  document.querySelectorAll('#sessionTabs button').forEach(b => { const on = b.dataset.id === S.id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; b.setAttribute('aria-controls', 'player'); });
  $('pickerDesc').textContent = `${S.subtitle} · ${S.day} ${S.start.slice(0, 5)} · ${mmss(S.duration)} replay`;
  startSec = parseClock(S.start);
  colorVar = {}; S.order.forEach((k, i) => colorVar[k] = `--f${FOOD_COLOR[k] || i + 1}`);
  hasAlcohol = S.events.some(e => e.nutr.alcohol_g > 0);
  audio.src = S.audio; useAudio = true;
  try { audio.load(); } catch (e) { useAudio = false; }
  t = 0; started = false; lastLogCount = -1; hoverT = null; pinned = false;
  const n = S.series.force.length; kcalSeries = new Array(n).fill(0);
  const F = S.series.force, win = Math.round(S.series.hz / 2); forceSeries = new Array(n);
  for (let i = 0; i < n; i++) { let p = 0; for (let j = Math.max(0, i - win); j <= i; j++) p = Math.max(p, F[j]); forceSeries[i] = p; }
  let acc = 0, ei = 0;
  for (let i = 0; i < n; i++) { const sec = i / S.series.hz; while (ei < S.events.length && S.events[ei].t0 <= sec) acc += S.events[ei++].nutr.kcal; kcalSeries[i] = acc; }
  const ticks = $('ticks'); ticks.replaceChildren();
  S.events.forEach(e => { const i = el('i'); i.style.left = (e.t0 / S.duration * 100) + '%'; i.style.width = ((e.t1 - e.t0) / S.duration * 100) + '%'; i.style.background = color(e.food); ticks.append(i); });
  buildLegend(); buildTimeline(); buildSummary(); buildFoods();
  dirty = true;
}

// ---------- playback ----------
function setPlayIcons() {
  const end = S && !playing && t >= S.duration - 0.5;
  const d = playing ? ICON.pause : end ? ICON.replay : ICON.play, label = playing ? 'Pause meal' : end ? 'Replay meal' : 'Play meal';
  $('playIcon').setAttribute('d', d); $('miniIcon').setAttribute('d', d);
  $('playBtn').setAttribute('aria-label', label); $('miniPlay').setAttribute('aria-label', label);
}
function play() {
  if (t >= S.duration - 0.05) seek(0);
  playing = true; started = true; lastFrame = performance.now(); setPlayIcons();
  if (useAudio) { audio.playbackRate = speed; try { audio.currentTime = t; } catch (e) {} audio.play().catch(() => { useAudio = false; }); }
  dirty = true;
}
function pause() { playing = false; audio.pause(); setPlayIcons(); dirty = true; }
function seek(sec) { t = Math.max(0, Math.min(S.duration, sec)); if (t > 0) started = true; if (useAudio) { try { audio.currentTime = t; } catch (e) {} } lastLogCount = -1; setPlayIcons(); dirty = true; }
const toggle = () => playing ? pause() : play();
window.NorthstarReplay = {pause: () => { if (playing) pause(); }};
$('playBtn').onclick = toggle; $('miniPlay').onclick = toggle;
$('skipEnd').onclick = () => { pause(); seek(S.duration); };
document.addEventListener('keydown', e => {
  if (document.body.classList.contains('mode-live')) return;
  if (e.code === 'Space' && (e.target === document.body || e.target === $('track'))) { e.preventDefault(); toggle(); }
});
document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => {
  speed = +b.dataset.speed; audio.playbackRate = speed;
  document.querySelectorAll('[data-speed]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
});
function syncMute() { $('muteIcon').setAttribute('d', audio.muted ? ICON.mute : ICON.vol); $('muteBtn').setAttribute('aria-label', audio.muted ? 'Turn sound on' : 'Mute sound'); }
$('muteBtn').onclick = () => { audio.muted = !audio.muted; syncMute(); };
syncMute();
audio.addEventListener('ended', () => { t = S.duration; pause(); });
audio.addEventListener('error', () => { useAudio = false; });

// scrubber
const track = $('track');
function makeScrubber(tr) {
  const rail = tr.querySelector('.mini-rail') || tr;
  const sec = clientX => { const r = rail.getBoundingClientRect(); return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * S.duration; };
  let drag = false;
  tr.addEventListener('pointerdown', e => { drag = true; tr.setPointerCapture(e.pointerId); seek(sec(e.clientX)); });
  tr.addEventListener('pointermove', e => { if (drag) seek(sec(e.clientX)); });
  tr.addEventListener('pointerup', () => { drag = false; });
  tr.addEventListener('keydown', e => { if (e.key === 'ArrowRight') seek(t + 5); if (e.key === 'ArrowLeft') seek(t - 5); });
}
makeScrubber(track); makeScrubber($('miniTrack'));
$('miniReport').onclick = () => $('reportCard').scrollIntoView({behavior: 'smooth', block: 'start'});
$('toReport').onclick = e => { e.preventDefault(); $('reportCard').scrollIntoView({behavior: 'smooth', block: 'start'}); };

// mini player appears once the main player scrolls out of view
new IntersectionObserver(([en]) => { $('mini').hidden = en.isIntersecting; }, {rootMargin: '-60px 0px 0px 0px'}).observe($('player'));

function loop(now) {
  const dt = (now - lastFrame) / 1000; lastFrame = now;
  if (playing) {
    if (useAudio && !audio.paused) t = audio.currentTime;
    else if (!useAudio) t = Math.min(S.duration, t + dt * speed);
    if (t >= S.duration) { t = S.duration; pause(); }
    dirty = true;
  }
  if (dirty) { render(); dirty = false; }
  requestAnimationFrame(loop);
}

// ---------- per-frame render ----------
function render() {
  const i = idx(t), ser = S.series;
  const pct = t / S.duration * 100;
  $('fill').style.width = pct + '%'; $('knob').style.left = pct + '%'; $('miniFill').style.width = pct + '%';
  track.setAttribute('aria-valuenow', String(Math.round(pct))); $('miniTrack').setAttribute('aria-valuenow', String(Math.round(pct)));
  $('miniTime').textContent = `${mmss(t)} / ${mmss(S.duration)}`;
  $('clock').textContent = `${S.day} ${clockStr(t)}`;
  $('elapsed').textContent = `${mmss(t)} / ${mmss(S.duration)}`;

  // now eating
  const e = eventAt(t), last = lastEventBefore(t);
  const cur = e || (last && t - last.t1 < 7 ? last : null);
  const done = t >= S.duration - 0.5;
  let label, food, state, sw = 'var(--track)';
  if (done) { label = 'Finished'; food = 'Meal complete'; state = 'Replay it, or read the meal report.'; }
  else if (!started) { label = 'Ready'; food = `${S.title} · ${mmss(S.duration)}`; state = 'Press play to watch this meal with sound.'; }
  else if (cur) {
    const f = S.foods[cur.food], same = S.events.filter(x => x.food === cur.food), k = same.indexOf(cur) + 1;
    label = playing ? 'Now eating' : 'Paused'; food = f.name; sw = color(cur.food);
    state = e ? (e.type === 'sip' ? `Sipping · sip ${k} of ${same.length}` : `Chewing · bite ${k} of ${same.length}`) : (cur.type === 'sip' ? 'Between sips' : 'Between bites');
  } else { label = playing ? 'Listening' : 'Paused'; food = last ? 'Resting' : 'Waiting for a bite'; state = last ? 'No food in the mouth right now.' : 'The first bite is a few seconds away.'; }
  $('nowLabel').textContent = label; $('nowFood').textContent = food; $('nowSw').style.background = sw;
  $('nowSw').hidden = !(cur && started && !done);
  $('doneActions').hidden = !done; $('miniReport').hidden = !done;
  $('miniFood').textContent = started && cur && !done ? `${label} · ${food}` : `${S.title} · ${label.toLowerCase()}`;
  $('miniSw').style.background = sw;

  // food recognition
  let guess = '';
  if (cur && started && !done) {
    const r = recognition(cur.food, t), [top, second] = r.top;
    const close = top[1] - second[1] < 0.05;
    const level = close ? 'Unsure' : top[1] >= 0.7 ? 'Strong match' : top[1] >= 0.4 ? 'Likely match' : 'Unsure';
    $('idConf').textContent = level; $('idConf').className = 'conf';
    $('idSub').textContent = `Example scores from ${r.n} ${r.type}${r.n > 1 ? 's' : ''} · selected clips · 12 foods known`;
    guess = `${top[0]} ${Math.round(top[1] * 100)}%`;
    renderIdBars(r.top);
    const f = S.foods[cur.food];
    $('usdaRef').replaceChildren(document.createTextNode('Food in this replay: '), el('b', '', f.name), document.createTextNode(` · USDA #${f.fdcId} · ${portionText(f)}`));
    $('idNote').hidden = false;
  } else {
    $('idConf').textContent = ''; $('idConf').className = 'conf';
    $('idSub').textContent = done ? 'Final guess for each food in this meal. Scrub back to see any bite.' : "The model's guesses appear with the first bite.";
    renderIdBars(null); if (done) renderFinalId(); $('usdaRef').textContent = ''; $('idNote').hidden = true;
  }

  const st = guess && e && narrowUI() ? state.replace(/^(Chewing|Sipping) · b/, 'B').replace(/^Sipping · s/, 'S') : state;
  $('nowState').textContent = guess ? `${e ? st : state} · ${e ? 'model guess' : 'last guess'} ${guess}` : state;

  // sensor tiles
  if (done) { renderFinalTiles(); }
  else {
  const bites = S.events.filter(x => x.t0 <= t && x.type === 'bite').length;
  const sips = S.events.filter(x => x.t0 <= t && x.type === 'sip').length;
  const solid = S.chews.slice(0, upperBound(S.chews, t)).filter(c => !c.s);
  const rate = solid.filter(c => c.t > t - 20).length * 3;
  setTile('bites', String(bites), '', sips ? `+ ${sips} sip${sips > 1 ? 's' : ''}` : 'no sips yet');
  setTile('chews', fmt0(solid.length), '', bites ? `${(solid.length / bites).toFixed(1)} per bite` : 'none yet');
  const ph = ser.pH[i]; setTile('pH', fmt2(ph), 'pH', ph < 5.5 ? 'enamel risk' : ph < 6.6 ? 'mildly acidic' : 'neutral', ph < 5.5);
  const temp = ser.temp[i]; setTile('temp', fmt1(temp), '°C', temp > 40 ? 'hot' : temp < 32 ? 'cool' : 'normal');
  const na = ser.na[i]; setTile('na', na > 120 ? 'Very salty' : na > 40 ? 'Salty' : 'Low', '', na > 120 ? 'like chips' : na > 40 ? 'seasoned' : 'like saliva'); tileEls.na.chip.title = `${fmt0(na)} mmol/L sodium`;
  const glu = ser.glu[i]; setTile('glu', glu > 150 ? 'Very sweet' : glu > 20 ? 'Sweet' : 'Low', '', glu > 150 ? 'like soda' : glu > 20 ? 'some sugar' : 'no sugar'); tileEls.glu.chip.title = `${fmt0(glu)} mmol/L glucose`;
  const eth = ser.eth[i]; setTile('eth', eth > 0.2 ? 'Present' : 'None', '', `${fmt1(eth)}% ethanol`);
  setTile('rate', rate ? fmt0(rate) : '–', rate ? '/min' : '', rate === 0 ? 'not chewing now' : rate > 130 ? 'fast · typical 60–120' : rate < 50 ? 'slow · typical 60–120' : 'typical 60–120');
  }

  // nutrition so far
  const intake = intakeAt(t);
  $('kcalTop').textContent = fmt0(intake.kcal); $('kcalLabel').textContent = done ? 'Total eaten' : 'Eaten so far';
  updateFoods(); if (!done) updateSoFar(intake);
  $('miniKcal').replaceChildren(document.createTextNode(fmt0(intake.kcal)), el('small', '', 'kcal'));
  MACROS.forEach(([k]) => {
    const m = macroEls[k], p = intake[k] / DAILY[k] * 100;
    const lim = LIMITS.has(k);
    if (NO_DV.has(k)) { m.vn.textContent = fmt1(intake[k]) + ' g'; m.vp.textContent = 'total'; return; }
    m.fill.style.width = Math.min(100, p) + '%'; m.r.classList.toggle('over', lim && p >= 100); m.r.classList.toggle('met', !lim && p >= 100);
    m.vn.textContent = (m.u === 'mg' ? fmt0(intake[k]) : fmt1(intake[k])) + ' ' + m.u; m.vp.textContent = !lim && p >= 100 ? '✓ met' : `${fmt0(p)}%`;
  });

  let fTxt = '–';
  if (done) fTxt = `meal peak ${fmt0(Math.max(...forceSeries))} N`;
  else if (started) { const fn = forceAt(i); fTxt = fn < 5 ? '– resting' : `${fmt0(fn)} N`; if (e && e.type === 'bite') { let pk = 0; for (let j = idx(e.t0); j <= i; j++) pk = Math.max(pk, forceSeries[j]); fTxt += ` · bite peak ${fmt0(pk)} N`; } }
  $('forceNow').textContent = fTxt;
  $('chewKey').style.visibility = started ? 'visible' : 'hidden';
  $('report').hidden = !done; $('reportWait').hidden = done; $('reportHint').textContent = done ? 'whole meal' : started ? 'so far' : 'after the meal';
  $('nutriTitle').textContent = done ? 'Nutrition total' : 'Nutrition so far';
  if (TG && TG.preview === started) buildTimeline();

  drawScope();
  updateTimeline();
  renderLog();
}

function renderFinalId() {
  const box = $('idBars');
  S.order.forEach(k => {
    const last = [...S.events].reverse().find(e => e.food === k), r = recognition(k, last.t0), [nm, p] = r.top[0];
    const row = el('div', 'idrow final'); const sw = el('i', 'sw'); sw.style.background = color(k);
    const a = el('span'); a.append(sw, ` ${S.foods[k].name}`);
    row.append(a, el('span', 'g', `heard as ${nm}`), el('span', 'p', `${Math.round(p * 100)}%`)); box.append(row);
  });
}
function renderFinalTiles() {
  const bites = S.events.filter(x => x.type === 'bite'), sips = S.events.filter(x => x.type === 'sip').length;
  const solid = S.chews.filter(c => !c.s), eatSec = bites.reduce((a, e) => a + e.t1 - e.t0, 0);
  const ph = S.series.pH, minPh = Math.min(...ph), T = S.series.temp;
  setTile('bites', String(bites.length), '', sips ? `+ ${sips} sips · total` : 'total');
  setTile('chews', fmt0(solid.length), '', `${(solid.length / Math.max(1, bites.length)).toFixed(1)} per bite`);
  setTile('pH', fmt2(minPh), 'pH', 'lowest this meal', minPh < 5.5);
  setTile('temp', `${fmt0(Math.min(...T))}–${fmt0(Math.max(...T))}`, '°C', 'range this meal');
  const na = Math.max(...S.series.na), glu = Math.max(...S.series.glu), eth = Math.max(...S.series.eth);
  setTile('na', na > 120 ? 'Very salty' : na > 40 ? 'Salty' : 'Low', '', 'saltiest moment');
  setTile('glu', glu > 150 ? 'Very sweet' : glu > 20 ? 'Sweet' : 'Low', '', 'sweetest moment');
  setTile('eth', eth > 0.2 ? 'Present' : 'None', '', eth > 0.2 ? `peak ${fmt1(eth)}% ethanol` : 'none this meal');
  const pace = eatSec ? solid.length / eatSec * 60 : 0;
  setTile('rate', fmt0(pace), '/min', 'average while chewing');
}
function portionText(f) { const p = /^\d/.test(f.portionLabel) ? f.portionLabel : `1 ${f.portionLabel}`; return /\d\s?g$/.test(p) ? p : `${p}, ${fmt0(f.portion_g)} g`; }

function renderIdBars(top) {
  const box = $('idBars'); box.replaceChildren();
  if (!top) return;
  const hd = el('div', 'idrow head'); hd.append(el('span', '', 'Sounds like'), el('span'), el('span', 'p', 'score')); box.append(hd);
  top.forEach(([name, p], j) => {
    const r = el('div', 'idrow' + (j === 0 ? ' top' : '')); const bar = el('div', 'bar'); const fill = el('i'); fill.style.width = (p * 100) + '%'; bar.append(fill);
    r.append(el('span', '', name), bar, el('span', 'p', `${Math.round(p * 100)}%`)); box.append(r);
  });
}

// ---------- live scope (canvas) ----------
function fitCanvas(c, h) {
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.height = h + 'px'; }
  const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); return [ctx, w];
}
function drawScope() {
  const WIN = 10, grid = cssv('--grid'), muted = cssv('--muted'), text = cssv('--text'), trackC = cssv('--track');
  const fc = {}; for (const k in colorVar) fc[k] = cssv(colorVar[k]);
  // waveform: dots row (0-14), plot (16-82), time labels (84-98)
  const H = 98, mid = 49;
  const [ctx, w] = fitCanvas($('wave'), H);
  const x0 = t - WIN, pps = w / WIN;
  ctx.strokeStyle = grid; ctx.lineWidth = 1;
  for (let s = Math.ceil(x0); s <= t; s++) { const x = Math.round((s - x0) * pps) + .5; ctx.beginPath(); ctx.moveTo(x, 16); ctx.lineTo(x, 82); ctx.stroke(); }
  const P = S.peaks, bw = pps / P.hz; let ev = 0;
  for (let j = Math.max(0, Math.floor(x0 * P.hz)); j <= Math.floor(t * P.hz) && j < P.v.length; j++) {
    const sec = j / P.hz; while (ev < S.events.length && S.events[ev].t1 < sec) ev++;
    const e = S.events[ev] && S.events[ev].t0 <= sec ? S.events[ev] : null;
    const a = Math.max(0.6, P.v[j] / 100 * 31);
    ctx.fillStyle = e ? fc[e.food] : trackC;
    ctx.fillRect((sec - x0) * pps, mid - a, Math.max(1, bw - 0.6), a * 2);
  }
  const lo = upperBound(S.chews, x0), hi = upperBound(S.chews, t);
  ctx.fillStyle = text;
  for (let j = lo; j < hi; j++) { const c = S.chews[j]; if (c.s) continue; ctx.beginPath(); ctx.arc((c.t - x0) * pps, 7, 3, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = muted; ctx.font = '12px system-ui, sans-serif'; ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left'; ctx.fillText('10 s ago', 0, H); ctx.textAlign = 'right'; ctx.fillText('now', w, H);
  if (!started) { ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '13px system-ui, sans-serif'; ctx.fillText('Press play to hear and see each chew', w / 2, mid); }

  // bite force: axis labels in a left gutter so they never sit on the trace
  const FH = 76, base = FH - 6, top = 8, dom = 200, gut = 34;
  const [fx, fw] = fitCanvas($('force'), FH);
  const fy = v => base - Math.min(v, dom) / dom * (base - top);
  fx.strokeStyle = grid; fx.lineWidth = 1; fx.fillStyle = muted; fx.font = '12px system-ui, sans-serif'; fx.textAlign = 'right'; fx.textBaseline = 'middle';
  [0, 100, 200].forEach(v => { const y = Math.round(fy(v)) + .5; fx.beginPath(); fx.moveTo(gut, y); fx.lineTo(fw, y); fx.stroke(); fx.fillText(String(v), gut - 6, y); });
  const F = forceSeries, hz = S.series.hz, pf = (fw - gut) / WIN;
  fx.beginPath(); let st = false;
  for (let j = Math.max(0, Math.floor(x0 * hz)); j <= Math.floor(t * hz) && j < F.length; j++) {
    const x = gut + (j / hz - x0) * pf, y = fy(F[j]); if (!st) { fx.moveTo(x, y); st = true; } else fx.lineTo(x, y);
  }
  fx.strokeStyle = cssv('--primary'); fx.lineWidth = 2; fx.lineJoin = 'round'; fx.stroke();
}

// ---------- timeline (SVG built once per meal, revealed per frame) ----------
const tlBox = $('timeline');
const ALL_STRIPS = [
  {key: 'force', label: 'Bite force', unit: 'N, peak of last 0.5 s', dom: [0, 200], ticks: [0, 100, 200], f: fmt0, agg: 'max', core: true},
  {key: 'pH', label: 'Acidity', unit: 'pH', dom: [2, 8], ticks: [2, 5, 8], f: fmt2, ref: 5.5, core: true},
  {key: 'temp', label: 'Temperature', unit: '°C', dom: [20, 50], ticks: [20, 35, 50], f: fmt1},
  {key: 'na', label: 'Saltiness', unit: '', dom: [0, 200], ticks: [0], f: v => v > 120 ? 'Very salty' : v > 40 ? 'Salty' : 'Low', levels: [[120, 'very salty ↑']], sqrt: true, core: true},
  {key: 'glu', label: 'Sweetness', unit: '', dom: [0, 350], ticks: [0], f: v => v > 150 ? 'Very sweet' : v > 20 ? 'Sweet' : 'Low', levels: [[150, 'very sweet ↑']], sqrt: true},
  {key: 'eth', label: 'Alcohol', unit: '%', dom: [0, 5], ticks: [0, 2.5, 5], f: fmt1, alcohol: true},
  {key: 'kcal', label: 'Calories so far', unit: 'kcal', dom: [0, 2000], ticks: [0, 1000, 2000], f: fmt0, core: true},
];
let STRIPS = ALL_STRIPS, TG = null;
const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
const svgText = (attrs, s) => { const e = svgEl('text', attrs); e.textContent = s; return e; };
const seriesVal = (key, i) => key === 'kcal' ? kcalSeries[i] : key === 'force' ? forceAt(i) : S.series[key][i];

function buildLegend() {
  const lg = $('foodLegend'); lg.replaceChildren();
  S.order.forEach(k => { const s = el('span'); const sw = el('i', 'sw'); sw.style.background = color(k); s.append(sw, S.foods[k].name); lg.append(s); });
  const r = el('span'); r.id = 'phLegend'; r.append(el('i', 'dash'), 'Enamel risk below pH 5.5'); lg.append(r);
}
$('tracksMore').onclick = () => { tracksExpanded = !tracksExpanded; buildTimeline(); dirty = true; };
function buildTimeline() {
  const box = $('timeline'); box.querySelector('svg')?.remove();
  const W = Math.max(300, box.clientWidth), narrow = W < 560;
  const avail = ALL_STRIPS.filter(s => !s.alcohol || hasAlcohol);
  const preview = !started;
  STRIPS = preview ? [] : narrow && !tracksExpanded ? avail.filter(s => s.core) : avail;
  $('tracksMore').hidden = !narrow || preview;
  if ($('phLegend')) $('phLegend').hidden = preview || narrow;
  $('tracksMore').textContent = tracksExpanded ? 'Show fewer tracks' : `Show all ${avail.length} tracks`;
  $('tracksMore').setAttribute('aria-expanded', String(tracksExpanded));
  const G = {ml: narrow ? 34 : 44, mr: 6, top: 2, band: 14, h: narrow ? 42 : 48, gap: 34, axis: 22};
  const pw = W - G.ml - G.mr;
  const total = S.events.reduce((a, e) => a + e.nutr.kcal, 0);
  const kc = ALL_STRIPS.find(s => s.key === 'kcal'); kc.dom = [0, Math.max(500, Math.ceil(total / 500) * 500)]; kc.ticks = [0, kc.dom[1] / 2, kc.dom[1]];
  const y0 = i => G.top + G.band + G.gap + i * (G.h + G.gap);
  const H = (STRIPS.length ? y0(STRIPS.length - 1) + G.h : G.top + G.band) + G.axis;
  const x = sec => G.ml + pw * sec / S.duration;
  const svg = svgEl('svg', {viewBox: `0 0 ${W} ${H}`, height: H, 'font-family': 'system-ui,-apple-system,Segoe UI,sans-serif', role: 'img', 'aria-label': 'Meal timeline of sensor readings'});
  const defs = svgEl('defs', {}); const cp = svgEl('clipPath', {id: 'reveal'}); const rr = svgEl('rect', {x: 0, y: 0, width: G.ml, height: H}); cp.append(rr); defs.append(cp); svg.append(defs);
  const data = svgEl('g', preview ? {} : {'clip-path': 'url(#reveal)'});
  svg.append(svgEl('rect', {x: G.ml, y: G.top, width: pw, height: G.band, rx: 4, fill: 'var(--track)'}));
  for (const e of S.events) data.append(svgEl('rect', {x: x(e.t0) + 1, y: G.top, width: Math.max(3, x(e.t1) - x(e.t0) - 2), height: G.band, rx: 3, fill: color(e.food)}));
  svg.append(svgText({x: G.ml - 6, y: G.top + 11, 'text-anchor': 'end', 'font-size': 12, fill: 'var(--muted)'}, 'Food'));
  const valueText = [];
  STRIPS.forEach((s, si) => {
    const top = y0(si), bot = top + G.h;
    const frac = v => (Math.min(Math.max(v, s.dom[0]), s.dom[1]) - s.dom[0]) / (s.dom[1] - s.dom[0]);
    const sy = v => bot - (s.sqrt ? Math.sqrt(frac(v)) : frac(v)) * G.h;   // sqrt keeps low thresholds readable
    const title = svgText({x: G.ml, y: top - 12, 'font-size': 13, 'font-weight': 600, fill: 'var(--text)'}, s.label);
    const unit = narrow && s.key === 'force' ? 'N' : s.unit;
    const tu = svgEl('tspan', {fill: 'var(--muted)', 'font-weight': 400, 'font-size': 12}); tu.textContent = unit ? `  ${unit}` : ''; title.append(tu);
    svg.append(title);
    const tv = svgText({x: G.ml + pw, y: top - 12, 'text-anchor': 'end', 'font-size': 13, 'font-weight': 600, fill: 'var(--text)', style: 'font-variant-numeric:tabular-nums'}, '');
    svg.append(tv); valueText.push(tv);
    s.ticks.forEach(tk => {
      svg.append(svgEl('line', {x1: G.ml, x2: G.ml + pw, y1: sy(tk), y2: sy(tk), stroke: tk === s.dom[0] ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1}));
      if (!s.levels) svg.append(svgText({x: G.ml - 6, y: sy(tk) + 4, 'text-anchor': 'end', 'font-size': 12, fill: 'var(--muted)', style: 'font-variant-numeric:tabular-nums'}, tk >= 1000 ? (tk / 1000) + 'k' : String(tk)));
    });
    (s.levels || []).forEach(([lv, name]) => {
      svg.append(svgEl('line', {x1: G.ml, x2: G.ml + pw, y1: sy(lv), y2: sy(lv), stroke: 'var(--axis)', 'stroke-width': 1, 'stroke-dasharray': '2 4'}));
      svg.append(svgText({x: G.ml + pw - 4, y: sy(lv) - 3, 'text-anchor': 'end', 'font-size': 12, fill: 'var(--muted)'}, name));
    });
    if (s.ref !== undefined) svg.append(svgEl('line', {x1: G.ml, x2: G.ml + pw, y1: sy(s.ref), y2: sy(s.ref), stroke: 'var(--lemon-text)', 'stroke-width': 1.2, 'stroke-dasharray': '4 4'}));
    const arr = s.key === 'kcal' ? kcalSeries : s.key === 'force' ? forceSeries : S.series[s.key], hz = S.series.hz, n = arr.length, step = Math.max(1, Math.floor(n / pw));
    let d = '';
    for (let j = 0; j < n; j += step) {
      let v = arr[j]; if (s.agg === 'max') for (let q = j + 1; q < Math.min(n, j + step); q++) v = Math.max(v, arr[q]);
      d += (d ? 'L' : 'M') + x(j / hz).toFixed(1) + ' ' + sy(v).toFixed(1);
    }
    data.append(svgEl('path', {d, fill: 'none', stroke: 'var(--primary)', 'stroke-width': s.agg === 'max' ? 1.2 : 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'}));
    s._sy = sy;
  });
  svg.append(data);
  const ay = (STRIPS.length ? y0(STRIPS.length - 1) + G.h : G.top + G.band) + 17;
  const every = narrow ? 60 : 30;
  for (let sec = (every - startSec % every) % every; sec <= S.duration - 8; sec += every) {
    const c = clockStr(sec); svg.append(svgText({x: x(sec), y: ay, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--muted)', style: 'font-variant-numeric:tabular-nums'}, c.endsWith(':00') ? c.slice(0, 5) : c.slice(0, 5) + ':30'));
  }
  const ph = svgEl('line', {y1: G.top, y2: ay - 13, stroke: 'var(--text)', 'stroke-width': 1, 'stroke-opacity': .5}); svg.append(ph);
  const hl = svgEl('line', {y1: G.top, y2: ay - 13, stroke: 'var(--muted)', 'stroke-width': 1, visibility: 'hidden'}); svg.append(hl);
  const dots = STRIPS.map(() => { const c = svgEl('circle', {r: 4.5, fill: 'var(--primary)', stroke: 'var(--bg)', 'stroke-width': 2, visibility: 'hidden'}); svg.append(c); return c; });
  if (preview) ph.setAttribute('visibility', 'hidden');
  box.prepend(svg);
  TG = {G, pw, x, rr, ph, hl, dots, valueText, preview}; roKey = '';
}
function updateTimeline() {
  if (!TG) return;
  const ro = $('readout');
  tlBox.setAttribute('aria-label', TG.preview ? 'Meal food plan. Press Enter or Right arrow to start 5 seconds in.' : 'Meal timeline. Use left and right arrows to inspect, Enter to jump there.');
  if (TG.preview) {
    const n = ALL_STRIPS.filter(s => !s.alcohol || hasAlcohol).length;
    if (roKey !== 'pre') { roKey = 'pre'; ro.replaceChildren(el('span', '', `This is the meal's food plan. Press play, or click or tap the plan to jump in. ${n} sensor tracks then draw in here on one clock.`)); }
    return;
  }
  const px = TG.x(t);
  TG.rr.setAttribute('width', px); TG.ph.setAttribute('x1', px); TG.ph.setAttribute('x2', px);
  TG.ph.setAttribute('visibility', t >= S.duration - 0.5 ? 'hidden' : 'visible');
  const showHover = hoverT !== null && hoverT <= t, ahead = pinned && hoverT !== null && hoverT > t;
  const at = showHover ? hoverT : t, i = idx(at);
  STRIPS.forEach((s, si) => {
    const v = seriesVal(s.key, i);
    TG.valueText[si].textContent = started ? s.f(v) : '';
    const d = TG.dots[si];
    if (showHover) { d.setAttribute('cx', TG.x(hoverT)); d.setAttribute('cy', s._sy(v)); d.setAttribute('visibility', 'visible'); }
    else d.setAttribute('visibility', 'hidden');
  });
  if (showHover) { TG.hl.setAttribute('x1', TG.x(hoverT)); TG.hl.setAttribute('x2', TG.x(hoverT)); TG.hl.setAttribute('visibility', 'visible'); }
  else TG.hl.setAttribute('visibility', 'hidden');
  // readout under the chart; rebuilt only when its content changes so the button stays put
  const key = ahead ? 'a' + hoverT : showHover ? 'h' + hoverT : 'n' + clockStr(t);
  if (key === roKey) return; roKey = key;
  if (ahead) {
    const msg = el('span'); msg.append(el('b', '', clockStr(hoverT)), ' has not played yet. Jump there to see its readings.');
    const jump = el('button', 'btn', 'Jump here'); jump.onclick = ev => { ev.stopPropagation(); seek(hoverT); hoverT = null; pinned = false; };
    ro.replaceChildren(msg, jump);
  } else if (showHover) {
    const e = eventAt(hoverT), msg = el('span'); msg.append('Values at ', el('b', '', clockStr(hoverT)), ` · ${e ? S.foods[e.food].name : 'no food'}`);
    const jump = el('button', 'btn', 'Jump here'); jump.onclick = ev => { ev.stopPropagation(); seek(hoverT); hoverT = null; pinned = false; };
    ro.replaceChildren(msg, jump);
  } else {
    const msg = el('span'); msg.append('Values at ', el('b', '', clockStr(t)), ' (now). ', matchMedia('(hover: hover)').matches ? 'Hover to inspect, click to jump, or use the arrow keys.' : 'Tap the chart to inspect a moment. Dashed line = enamel risk.');
    ro.replaceChildren(msg);
  }
}
const tAt = clientX => { const r = tlBox.getBoundingClientRect(); return (clientX - r.left - TG.G.ml) / TG.pw * S.duration; };
tlBox.addEventListener('pointermove', ev => { if (ev.pointerType !== 'mouse') return; const sec = tAt(ev.clientX); hoverT = sec >= 0 && sec <= t ? sec : null; dirty = true; });
tlBox.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse' && !pinned) { hoverT = null; dirty = true; } });
tlBox.addEventListener('click', ev => {
  const sec = tAt(ev.clientX); if (sec < 0 || sec > S.duration) return;
  if (TG.preview || ev.pointerType === 'mouse' || (ev.pointerType === undefined && matchMedia('(hover: hover)').matches)) { seek(sec); hoverT = null; }
  else { hoverT = sec; pinned = true; dirty = true; }   // touch: tap pins that moment
});
tlBox.addEventListener('keydown', ev => {
  if (!TG) return;
  if (TG.preview) { if (ev.key === 'ArrowRight' || ev.key === 'Enter') { ev.preventDefault(); seek(5); } return; }
  const base = hoverT === null ? t : hoverT;
  if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); hoverT = Math.max(0, Math.min(t, base + (ev.key === 'ArrowRight' ? 1 : -1) * (ev.shiftKey ? 10 : 2))); pinned = true; dirty = true; }
  else if (ev.key === 'Enter' && hoverT !== null) { ev.preventDefault(); seek(hoverT); hoverT = null; pinned = false; }
  else if (ev.key === 'Escape') { hoverT = null; pinned = false; dirty = true; }
});
let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S) { buildTimeline(); dirty = true; } }, 120); });

// ---------- bite log ----------
const LOG_PREVIEW = 5;
$('logMore').onclick = () => { logExpanded = !logExpanded; lastLogCount = -1; dirty = true; };
function renderLog() {
  const done = S.events.filter(e => e.t0 <= t);
  if (done.length === lastLogCount) return;
  const isNew = done.length === lastLogCount + 1; lastLogCount = done.length;
  const list = $('biteLog'); list.replaceChildren();
  $('logCount').textContent = done.length ? `${done.length} logged` : '';
  const more = $('logMore');
  if (!done.length) { list.append(el('li', 'empty', 'Each bite and sip is logged here with its calories and macros.')); more.hidden = true; return; }
  const rows = [...done].reverse();
  const shown = logExpanded ? rows : rows.slice(0, LOG_PREVIEW);
  shown.forEach((e, j) => {
    const f = S.foods[e.food], same = S.events.filter(x => x.food === e.food), k = same.indexOf(e) + 1;
    const li = el('li', j === 0 && isNew ? 'new' : '');
    const sw = el('i', 'sw'); sw.style.background = color(e.food);
    const parts = e.type === 'sip'
      ? [clockStr(e.t0), `${fmt0(e.grams)} g`, `${fmt1(e.nutr.sugar_g)} g sugar`]
      : [clockStr(e.t0), `${fmt0(e.grams)} g`, `${e.chews} chews`, `protein ${fmt1(e.nutr.protein_g)} g`, `carbs ${fmt1(e.nutr.carbs_g)} g`, `fat ${fmt1(e.nutr.fat_g)} g`];
    const meta = el('span', 'meta'); parts.forEach((x, q) => { if (q) meta.append(' · '); meta.append(el('span', 'nw', x)); });
    li.append(sw, el('span', 'f', `${f.name} · ${e.type} ${k}`), el('span', 'kc', `${fmt0(e.nutr.kcal)} kcal`), meta);
    list.append(li);
  });
  more.hidden = rows.length <= LOG_PREVIEW;
  more.textContent = logExpanded ? 'Show latest 5 only' : `Show all ${rows.length} entries`;
  more.setAttribute('aria-expanded', String(logExpanded));
}

// ---------- meal report (shown once the meal ends) ----------
function buildSummary() {
  const tot = intakeAt(S.duration + 1);
  const bites = S.events.filter(e => e.type === 'bite'), sips = S.events.filter(e => e.type === 'sip');
  const solid = S.chews.filter(c => !c.s);
  const acidSec = S.series.pH.filter(v => v < 5.5).length / S.series.hz;
  const stats = [
    ['Calories', fmt0(tot.kcal), 'kcal'], ['Protein', fmt1(tot.protein_g), 'g'], ['Carbs', fmt1(tot.carbs_g), 'g'], ['Fat', fmt1(tot.fat_g), 'g'],
    ['Sugars', fmt1(tot.sugar_g), 'g'], ['Sodium', fmt0(tot.sodium_mg), 'mg'], ['Bites', String(bites.length), sips.length ? `+ ${sips.length} sips` : ''], ['Chews per bite', (solid.length / Math.max(1, bites.length)).toFixed(1), ''],
  ];
  const st = $('stats'); st.replaceChildren();
  stats.forEach(([k, v, u]) => { const s = el('div', 'stat'); const vv = el('div', 'v', v); if (u) vv.append(el('small', '', u)); s.append(el('div', 'k', k), vv); st.append(s); });

  const sumBy = key => k => S.events.filter(e => e.food === k).reduce((a, e) => a + e.nutr[key], 0);
  const naTop = [...S.order].sort((a, b) => sumBy('sodium_mg')(b) - sumBy('sodium_mg')(a))[0];
  const acidBy = {}; S.series.pH.forEach((v, j) => { if (v >= 5.5) return; const e = lastEventBefore(j / S.series.hz); if (e) acidBy[e.food] = (acidBy[e.food] || 0) + 1; });
  const acidFood = Object.keys(acidBy).sort((a, b) => acidBy[b] - acidBy[a])[0];
  const avgForce = k => { const ev = S.events.filter(e => e.food === k && e.type === 'bite'); const cs = solid.filter(c => ev.some(e => c.t >= e.t0 && c.t <= e.t1)); return cs.length ? cs.reduce((a, c) => a + c.f, 0) / cs.length : 0; };
  const hard = S.order.filter(k => S.events.some(e => e.food === k && e.type === 'bite')).sort((a, b) => avgForce(b) - avgForce(a))[0];
  const cpb = solid.length / Math.max(1, bites.length);
  const naPct = tot.sodium_mg / DAILY.sodium_mg * 100, sugPct = tot.sugar_g / DAILY.sugar_g * 100;
  const dur = s => s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`;
  const name = k => S.foods[k].name.toLowerCase();
  const ins = [];
  ins.push(naPct >= 100
    ? ['alert', '!', 'Over the daily sodium limit:', ` ${fmt0(tot.sodium_mg)} mg, ${fmt0(naPct)}% of 2,300 mg in one meal. Most came from ${name(naTop)}.`]
    : ['info', 'i', `${fmt0(tot.sodium_mg)} mg sodium:`, ` ${fmt0(naPct)}% of the daily limit in one meal. Most came from ${name(naTop)}.`]);
  ins.push(acidSec > 30
    ? ['alert', '!', `${dur(acidSec)} below pH 5.5 in total (modelled):`, ` the level where enamel starts to soften, mostly after ${name(acidFood)}. General advice is to wait 30 minutes before brushing.`]
    : ['good', '✓', 'Low acid exposure (modelled):', ' pH stayed above 5.5 for almost the whole meal.']);
  ins.push(['info', 'i', `${fmt1(tot.sugar_g)} g total sugars:`, ` about ${Math.max(1, Math.round(tot.sugar_g / 4))} teaspoon${Math.round(tot.sugar_g / 4) > 1 ? 's' : ''}, natural and added together.`]);
  if (tot.alcohol_g > 0) ins.push(['info', 'i', `${fmt1(tot.alcohol_g)} g alcohol:`, ` about ${(tot.alcohol_g / 14).toFixed(1)} standard drink.`]);
  ins.push(['info', 'i', `${cpb.toFixed(1)} chews per bite.`, ` ${S.foods[hard].name} took the most bite force (about ${fmt0(avgForce(hard))} N on average, estimated).`]);
  const box = $('insights'); box.replaceChildren();
  ins.forEach(([cls, icon, strong, rest]) => { const li = el('li'); const tx = el('div'); tx.append(el('b', '', strong), document.createTextNode(rest)); li.append(el('span', 'ic ' + cls, icon), tx); box.append(li); });
}

let foodRows = [], foodKey = '';
function updateFoods() {
  const key = foodRows.map(r => r.evs.filter(e => e.t0 <= t).length).join(',');
  if (key === foodKey) return; foodKey = key;
  foodRows.forEach(r => {
    const n = r.evs.filter(e => e.t0 <= t).length, all = r.evs.length;
    r.fill.style.width = (n / all * 100) + '%';
    r.prog.textContent = n === all ? `All ${all} ${r.unit}s logged` : `${n} of ${all} ${r.unit}s logged`;
  });
}
function updateSoFar(intake) {
  if (!started) { if (soFarKey !== 'none') { soFarKey = 'none'; $('soFar').replaceChildren(); } return; }
  const evs = S.events.filter(e => e.t0 <= t);
  const acid = S.series.pH.slice(0, idx(t) + 1).filter(v => v < 5.5).length / S.series.hz;
  const by = {}; evs.forEach(e => by[e.food] = (by[e.food] || 0) + e.nutr.kcal);
  const top = Object.keys(by).sort((a, b) => by[b] - by[a])[0];
  const rows = [['Elapsed meal time', mmss(t)], ['Bites and sips', String(evs.length)], ['Below pH 5.5 (modelled)', acid >= 1 ? mmss(acid) : '0:00'], ['Most calories', top ? S.foods[top].name : '–']];
  const key = rows.map(r => r[1]).join('|'); if (key === soFarKey) return; soFarKey = key;
  $('soFar').replaceChildren(...rows.map(([k, v]) => { const d = el('div', 'sf'); d.append(el('span', '', k), el('b', '', v)); return d; }));
}
let soFarKey = '';
function buildFoods() {
  const list = $('foodList'); list.replaceChildren(); foodRows = []; foodKey = '';
  const rows = S.order.map(k => { const f = S.foods[k], g = f.portion_g / 100, n = f.per100g; return {k, f, g, n, kcal: n.kcal * g}; });
  const max = Math.max(...rows.map(r => r.kcal));
  rows.forEach(({k, f, g, n, kcal}) => {
    const li = el('li');
    const top = el('div', 'top'); const sw = el('i', 'sw'); sw.style.background = color(k); top.append(sw, el('span', '', f.name));
    const kl = el('div', 'kline'); kl.append(el('b', '', `${fmt0(kcal)} kcal`), ' per whole portion');
    const bar = el('div', 'bar'); const fill = el('i'); fill.style.background = color(k); bar.append(fill);
    const evs = S.events.filter(e => e.food === k), prog = el('div', 'prog');
    foodRows.push({fill, prog, evs, unit: evs[0].type});
    const m = el('div', 'm');
    [['Protein', fmt1(n.protein_g * g), 'g'], ['Carbs', fmt1(n.carbs_g * g), 'g'], ['Fat', fmt1(n.fat_g * g), 'g'], ['Sodium', fmt0(n.sodium_mg * g), 'mg']].forEach(([a, v, u]) => {
      const s = el('span', 'nw'); s.append(`${a} `, el('b', '', `${v} ${u}`)); m.append(s);
    });
    li.append(top, kl, m, el('div', 'usda', `${portionText(f)} · USDA #${f.fdcId}`), bar, prog);
    li.title = f.fdcDescription;
    list.append(li);
  });
}

// ---------- static: model + footer ----------
(() => {
  const m = D.model, ab = m.accuracy_by_bites || {};
  [[`${m.classes.length} foods`, 'recognised from chewing sound alone'],
   [`${Math.round(m.top3 * 100)}%`, 'of single bites have the right food in the top 3 guesses'],
   [`${Math.round((ab['8'] || m.accuracy) * 100)}%`, 'right food named first after 8 bites, on recordings it never heard'],
   [fmt0(m.clips), 'real chewing recordings used to train and test it']].forEach(([v, d]) => {
    const s = el('div', 'stat'); s.append(el('div', 'v', v), el('div', 'd', d)); $('modelCard').append(s);
  });
  $('footer').textContent = 'Demo data: chewing sounds from the Eating Sound Collection (public domain, Kaggle). Nutrition from USDA FoodData Central. Temperature, acidity, saltiness, sweetness and alcohol readings are modelled from each food’s USDA profile. Daily guides: FDA Daily Values.';
})();

// deep link: index.html#s=dinner&t=60
const H = Object.fromEntries(new URLSearchParams((location.hash || '').slice(1)));
const init = Object.assign({}, window.NORTHSTAR_START || {}, H);
load(init.s || D.sessions[0].id);
if (init.t) seek(+init.t);
requestAnimationFrame(loop);
})();
