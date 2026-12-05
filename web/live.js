/* Northstar "Try it live": bite on the trackpad and watch the dashboard log it.
   Pressure sources, best first:
   1. Safari on a Mac with a Force Touch trackpad (webkitmouseforcechanged, webkitForce 0..3)
   2. A pen with pressure (PointerEvent.pressure)
   3. Simulated: press and hold (mouse, touch or Space) and a force typical for the food builds up
   Per-food chew counts, bite sizes and forces come from the recorded meals; nutrition from USDA. */
(() => {
const D = window.NORTHSTAR;
if (!D) return;
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const cssv = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const fmt0 = v => Math.round(v).toLocaleString('en-US');
const fmt1 = v => (Math.round(v * 10) / 10).toFixed(1);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const DAILY = {protein_g: 50, carbs_g: 275, fat_g: 78, sugar_g: 50, fiber_g: 28, sodium_mg: 2300};
const LIMITS = new Set(['fat_g', 'sodium_mg']);
const FOOD_COLOR = {drinks: 1, burger: 2, fries: 5, carrots: 3, chocolate: 4, noodles: 4, salmon: 5, pickles: 3, 'ice-cream': 1, beer: 1, pizza: 2, wings: 5, chips: 4};
const MAX_N = 200;
const NKEYS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'sugar_g', 'fiber_g', 'sodium_mg', 'alcohol_g'];

// ---------- food reference, learned from the recorded meals ----------
const FOODS = {};
D.sessions.forEach(S => Object.entries(S.foods).forEach(([k, f]) => {
  const R = FOODS[k] || (FOODS[k] = {k, f, ev: [], peaks: []});
  S.events.filter(e => e.food === k).forEach(e => {
    R.ev.push(e);
    S.chews.forEach(c => { if (!c.s && c.t >= e.t0 && c.t <= e.t1) R.peaks.push(c.f); });
  });
}));
Object.values(FOODS).forEach(R => {
  R.sip = R.ev.every(e => e.type === 'sip');
  R.grams = avg(R.ev.map(e => e.grams));
  R.chews = R.sip ? 1 : Math.max(4, Math.round(avg(R.ev.map(e => e.chews))));
  R.typical = R.sip ? 8 : Math.round(avg(R.peaks));
});
const ORDER = Object.keys(FOODS).sort((a, b) => FOODS[a].f.name.localeCompare(FOODS[b].f.name));

// mouth chemistry model (same as the replay builder)
const BASE = {temp: 35.6, pH: 7.05, na: 9, glu: 0.15, eth: 0};
const TAU_IN = {temp: 2.5, pH: 4, na: 4, glu: 3, eth: 2}, TAU_OUT = {temp: 6, pH: 85, na: 38, glu: 45, eth: 24};
function chemTarget(R) {
  const n = R.f.per100g;
  return {
    temp: clamp(BASE.temp + (R.f.temp - BASE.temp) * 0.55, 22, 47), pH: R.f.pH,
    na: Math.min(200, n.sodium_mg / 23 * 4.5), glu: n.sugar_g * 10 / 0.18 * (R.sip ? 0.5 : 0.25),
    eth: (n.alcohol_g || 0) / 0.789 * 0.9,
  };
}

// ---------- state ----------
let food = FOODS.carrots ? 'carrots' : ORDER[0];
let pressed = false, rawP = 0, N = 0, simTarget = 0, source = 'sim', forceSeen = false;
let chewPeak = 0, chewInBite = 0, biteNo = {}, bite = null, eatenBy = {}, lastChew = -1e9, feedback = null;
let totals = {}, log = [], trace = [], chem = {...BASE}, last = performance.now(), active = false;
const zero = () => Object.fromEntries(NKEYS.map(k => [k, 0]));
totals = zero();

// ---------- build static UI ----------
const pick = $('foodPick');
ORDER.forEach(k => {
  const R = FOODS[k], b = el('button', 'fp'); b.type = 'button'; b.dataset.k = k;
  const sw = el('i', 'sw'); sw.style.background = `var(--f${FOOD_COLOR[k] || 1})`;
  b.append(sw, el('span', 'n', R.f.name));
  b.onclick = () => choose(k);
  pick.append(b);
});
const MACROS = [['protein_g', 'Protein', 'g'], ['carbs_g', 'Carbs', 'g'], ['fat_g', 'Fat', 'g'], ['sugar_g', 'Total sugars', 'g'], ['fiber_g', 'Fiber', 'g'], ['sodium_mg', 'Sodium', 'mg']];
const macroEls = {};
MACROS.forEach(([k, name, u]) => {
  const r = el('div', 'mrow'); const bar = el('div', 'bar'); const fill = el('i'); bar.append(fill);
  const v = el('span', 'v'); const vn = el('span'); const vp = el('small'); v.append(vn, vp);
  if (k === 'sugar_g') r.classList.add('nodv');
  r.append(el('span', '', name), bar, v); $('liveMacros').append(r); macroEls[k] = {r, fill, vn, vp, u};
});
const TILES = [['pH', 'Acidity'], ['temp', 'Temperature'], ['na', 'Saltiness'], ['glu', 'Sweetness']];
const tileEls = {};
TILES.forEach(([id, k]) => {
  const tile = el('div', 'tile'); const v = el('div', 'v'); const vs = el('span'); const vu = el('small'); v.append(vs, vu);
  const chip = el('span', 'chip'); tile.append(el('div', 'k', k), v, chip); $('liveTiles').append(tile); tileEls[id] = {vs, vu, chip};
});
const setTile = (id, v, unit, note, alert = false) => { const x = tileEls[id]; x.vs.textContent = v; x.vu.textContent = unit; x.chip.textContent = note; x.chip.className = 'chip' + (alert ? ' alert' : ''); };

function choose(k) {
  if (bite && bite.chews) closeBite(true);
  food = k; chewInBite = 0; feedback = null;
  pick.querySelectorAll('.fp').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === k)));
  const R = FOODS[k], f = R.f;
  const facts = [`${fmt0(f.portion_g)} g portion`, `${fmt0(f.per100g.kcal * f.portion_g / 100)} kcal`];
  facts.push(R.sip ? `about ${fmt0(R.grams)} g per sip` : `about ${R.chews} chews per bite`);
  if (!R.sip) facts.push(`typical bite force ${R.typical} N`);
  $('foodFacts').replaceChildren(el('b', '', f.name), ` · ${facts.join(' · ')}`);
  drawGaugeBand();
  dirty = true;
}

// ---------- pressure input ----------
// A Force Touch trackpad keeps measuring after the click. Safari reports it as webkitForce:
//   0–1 pressing before the click · 1–2 after the click · 2–3 past the deep "force click".
// Chrome reports PointerEvent.pressure 0–1 per stage (it restarts at each click); we stitch the stages together.
// Important: never preventDefault() a mouse pointerdown in Safari, or it stops sending force updates after the click.
const pad = $('pad');
const HAS_WEBKIT_FORCE = typeof MouseEvent !== 'undefined' && 'WEBKIT_FORCE_AT_MOUSE_DOWN' in MouseEvent;
const fToN = f => MAX_N * Math.pow(clamp(f / 3, 0, 1), 1.25);   // click ≈ 50 N, deep click ≈ 120 N, hardest ≈ 200 N
const varying = p => p > 0 && p !== 0.5 && p !== 1;
let rawF = 0, stage = 0, lastPr = 0, mouseDown = false, lastForceT = 0, overPad = false;
// Northstar trackpad bridge (scripts/live_server.py): real finger pressure for Chromium browsers like Dia
const CAL_KEY = 'northstar-trackpad-max';
const bridge = {on: false, m: 0, n: 0, max: 0, calibrated: false, cal: null, base: 0};
try { const v = +localStorage.getItem(CAL_KEY); if (v > 0) { bridge.max = v; bridge.calibrated = true; } } catch (e) {}
if (location.protocol.startsWith('http') && window.EventSource) {
  const es = new EventSource('trackpad');
  es.onmessage = ev => {
    const d = JSON.parse(ev.data);
    if (!bridge.on) { bridge.on = true; source = 'bridge'; dirty = true; }
    if (d.n && !bridge.n) bridge.base = d.total;
    bridge.n = d.n;
    bridge.m = !d.n ? 0 : d.pressure > 0 ? d.pressure : Math.max(0, d.total - bridge.base) * 1000;
    if (bridge.cal) bridge.cal.max = Math.max(bridge.cal.max, bridge.m);
    else if (!bridge.calibrated) bridge.max = Math.max(bridge.max, bridge.m * 1.15);   // until calibrated, scale to the hardest press so far
  };
  es.onerror = () => { if (!bridge.on) es.close(); };   // plain static server: no bridge, keep the browser input
}
const bridgeN = () => bridge.max > 0 ? MAX_N * clamp(bridge.m / bridge.max, 0, 1) : 0;
function startPress(src) {
  if (pressed) return;
  pressed = true; chewPeak = 0;
  if (src) source = src;
  const R = FOODS[food];
  simTarget = R.sip ? 6 + Math.random() * 4 : R.typical * (0.8 + Math.random() * 0.4);
  pad.classList.add('down');
}
function endPress() {
  if (!pressed) return;
  pressed = false; pad.classList.remove('down');
  if (source === 'sim') chewPeak = Math.max(chewPeak, simTarget * 0.75);   // a quick tap still counts as a chew
  if (chewPeak >= 2) chew(chewPeak);
}
function setForce(f, src) {
  rawF = clamp(f, 0, 3); rawP = fToN(rawF) / MAX_N; source = src; forceSeen = true;
  if (!pressed && rawF > 0.2) startPress(src);
  else if (pressed && rawF < 0.08 && !mouseDown) endPress();
}
function release() {
  mouseDown = false; stage = 0; lastPr = 0;
  if (source !== 'force') { rawP = 0; rawF = 0; }
  if (source === 'force' && rawF > 0.2) {   // may still be pressing lightly after the click; Safari keeps reporting
    setTimeout(() => { if (!mouseDown && pressed && performance.now() - lastForceT > 250) { rawF = 0; rawP = 0; endPress(); } }, 320);
    return;
  }
  endPress();
}
// Safari (Force Touch)
pad.addEventListener('webkitmouseforcewillbegin', e => e.preventDefault());   // keep macOS force-click actions (Look Up) off the pad
pad.addEventListener('webkitmouseforcedown', e => e.preventDefault());
pad.addEventListener('webkitmouseforcechanged', e => {
  const f = e.webkitForce || 0; lastForceT = performance.now();
  if (forceSeen || (f > 0 && Math.abs(f - 1) > 0.02)) setForce(f, 'force');   // a plain mouse only ever reports exactly 1
});
pad.addEventListener('selectstart', e => e.preventDefault());
// Pointer events: pens, Chrome's trackpad pressure, and the simulated fallback
pad.addEventListener('pointerenter', () => { overPad = true; });
pad.addEventListener('pointerleave', () => { overPad = false; });
pad.addEventListener('pointerdown', e => {
  mouseDown = true; overPad = true; pad.focus({preventScroll: true});
  if (bridge.on && e.pointerType !== 'pen') { if (e.pointerType !== 'mouse') e.preventDefault(); return; }   // the bridge measures the press itself
  const mouse = e.pointerType === 'mouse';
  if (!(mouse && HAS_WEBKIT_FORCE)) { e.preventDefault(); try { pad.setPointerCapture(e.pointerId); } catch (err) {} }
  if (e.pointerType === 'pen' && varying(e.pressure)) { rawP = e.pressure; rawF = e.pressure * 3; startPress('pen'); return; }
  if (mouse && !HAS_WEBKIT_FORCE && varying(e.pressure)) { stage = 0; lastPr = e.pressure; setForce(1 + e.pressure, 'trackpad'); return; }
  if (source === 'force' && forceSeen) { if (!pressed) startPress('force'); return; }
  startPress('sim');
});
pad.addEventListener('pointermove', e => {
  if (!mouseDown) return;
  if (e.pointerType === 'pen' && varying(e.pressure)) { rawP = e.pressure; rawF = e.pressure * 3; return; }
  if (e.pointerType === 'mouse' && !HAS_WEBKIT_FORCE && e.buttons && varying(e.pressure)) {
    const p = e.pressure;
    if (lastPr > 0.85 && p < 0.3 && stage < 1) stage++;          // passed the deep click: pressure restarts from 0
    else if (lastPr < 0.15 && p > 0.7 && stage > 0) stage--;     // eased back below the deep click
    lastPr = p;
    if (source === 'sim') source = 'trackpad';
    setForce(1 + stage + p, 'trackpad');
  }
});
['pointerup', 'pointercancel'].forEach(t => { pad.addEventListener(t, release); window.addEventListener(t, () => { if (mouseDown) release(); }); });
pad.addEventListener('lostpointercapture', () => { if (mouseDown) release(); });
pad.addEventListener('keydown', e => { if ((e.code === 'Space' || e.key === 'Enter') && !e.repeat && !bridge.on) { e.preventDefault(); startPress('sim'); } });
pad.addEventListener('keyup', e => { if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); endPress(); } });
pad.addEventListener('contextmenu', e => e.preventDefault());

// ---------- chewing → nutrition ----------
function chew(peak) {
  const R = FOODS[food], g = R.grams / R.chews, n = R.f.per100g, now = performance.now();
  if (!bite) { biteNo[food] = (biteNo[food] || 0) + 1; bite = {food, no: biteNo[food], g: 0, chews: 0, forces: [], nutr: zero(), t: new Date()}; }
  bite.g += g; bite.chews++; bite.forces.push(peak);
  NKEYS.forEach(k => { const v = (n[k] || 0) * g / 100; bite.nutr[k] += v; totals[k] += v; });
  eatenBy[food] = (eatenBy[food] || 0) + g;
  chewInBite++; lastChew = now;
  if (R.sip) feedback = ['ok', `Sip logged · about ${fmt0(g)} g`];
  else {
    const r = peak / R.typical;
    feedback = r < 0.6 ? ['soft', `Light chew, ${fmt0(peak)} N. ${R.f.name} usually takes about ${R.typical} N.`]
      : r > 1.5 ? ['hard', `Hard chew, ${fmt0(peak)} N. More than ${R.f.name.toLowerCase()} needs (about ${R.typical} N).`]
      : ['ok', `Good chew, ${fmt0(peak)} N. Right in the usual range for ${R.f.name.toLowerCase()}.`];
  }
  if (chewInBite >= R.chews) closeBite(false);
  dirty = true;
}
function closeBite(partial) {
  if (!bite) return;
  bite.partial = partial; log.unshift(bite); bite = null; chewInBite = 0;
  renderLog();
}
$('liveReset').onclick = () => {
  totals = zero(); log = []; bite = null; biteNo = {}; eatenBy = {}; chewInBite = 0; feedback = null; chem = {...BASE}; trace = [];
  renderLog(); dirty = true;
};

// ---------- rendering ----------
let dirty = true;
function drawGaugeBand() {
  const R = FOODS[food], lo = R.sip ? 0 : R.typical * 0.6, hi = R.sip ? 15 : Math.min(MAX_N, R.typical * 1.5);
  const b = $('gBand'); b.style.left = (lo / MAX_N * 100) + '%'; b.style.width = ((hi - lo) / MAX_N * 100) + '%';
  b.style.background = `var(--f${FOOD_COLOR[food] || 1})`;
  $('gBandLabel').textContent = R.sip ? 'sip range' : `usual for ${R.f.name.toLowerCase()}`;
  $('gBandLabel').style.left = (lo / MAX_N * 100) + '%';
}
function sourceText() {
  if (source === 'bridge') return ['live', 'Trackpad sensor · real pressure'];
  if (source === 'force' || source === 'trackpad') return ['live', 'Force Touch · real pressure'];
  if (source === 'pen') return ['live', 'Pen · real pressure'];
  return ['sim', 'Simulated pressure'];
}
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!$('live').hidden) {
    const R = FOODS[food];
    if (bridge.on) source = 'bridge';
    if (bridge.cal && now > bridge.cal.until) {
      if (bridge.cal.max > 0) { bridge.max = bridge.cal.max; bridge.calibrated = true; try { localStorage.setItem(CAL_KEY, String(bridge.max)); } catch (e) {} }
      bridge.cal = null; dirty = true;
    }
    const bN = source === 'bridge' && !bridge.cal && (overPad || document.activeElement === pad) ? bridgeN() : 0;
    if (source === 'bridge') { if (!pressed && bN > 15) startPress('bridge'); else if (pressed && bN < 7) endPress(); }
    const target = source === 'bridge' ? bN : !pressed ? 0 : source === 'sim' ? simTarget : rawP * MAX_N;
    const tau = source === 'bridge' ? 0.025 : pressed ? (source === 'sim' ? 0.09 : 0.03) : 0.05;
    N += (target - N) * (1 - Math.exp(-dt / tau));
    if (N < 0.3 && !pressed) N = 0;
    if (pressed) chewPeak = Math.max(chewPeak, N);
    trace.push([now, N]); while (trace.length && trace[0][0] < now - 10000) trace.shift();
    active = pressed || now - lastChew < 2500;
    const tg = active ? chemTarget(R) : null;
    for (const k in BASE) {
      const has = tg && (k !== 'eth' || tg.eth > 0), goal = has ? tg[k] : BASE[k], tau2 = has ? TAU_IN[k] : TAU_OUT[k];
      chem[k] += (goal - chem[k]) * (1 - Math.exp(-dt / tau2));
    }
    render(R);
  }
  requestAnimationFrame(frame);
}
function render(R) {
  $('padN').textContent = fmt0(N);
  $('gFill').style.width = clamp(N / MAX_N * 100, 0, 100) + '%';
  $('padLabel').textContent = pressed ? (R.sip ? 'Sipping…' : 'Biting…') : (R.sip ? 'Press to sip' : 'Press to chew');
  const [cls, txt] = sourceText(); const chip = $('inputMode'); chip.textContent = txt; chip.className = 'mode-tag ' + cls;
  const real = source === 'force' || source === 'trackpad';
  $('gMarks').hidden = !real;
  $('padRaw').hidden = !real && source !== 'bridge';
  $('calRow').hidden = source !== 'bridge';
  if (source === 'bridge') {
    $('padRaw').textContent = bridge.cal
      ? `Calibrating: press as hard as you comfortably can… ${Math.max(0, (bridge.cal.until - performance.now()) / 1000).toFixed(1)} s`
      : `Trackpad sensor ${bridge.m.toFixed(bridge.m < 10 ? 2 : 0)} · ${bridge.n ? bridge.n + ' finger' + (bridge.n > 1 ? 's' : '') : 'no finger'} · ${bridge.calibrated ? 'calibrated' : 'not calibrated yet'}`;
    $('calBtn').textContent = bridge.cal ? 'Calibrating…' : bridge.calibrated ? 'Recalibrate' : 'Calibrate';
  } else if (real) $('padRaw').textContent = `Trackpad ${rawF.toFixed(2)} of 3 · ${rawF < 0.05 ? 'not pressing' : rawF < 1 ? 'before the click' : rawF < 2 ? 'past the click' : 'past the deep click'}`;
  $('padHelp').textContent = source === 'bridge'
    ? 'Rest a finger on the trackpad with the pointer over this pad, then press down. Press harder for a stronger bite; each press is one chew. Calibrate once so your hardest press reads 200 N.'
    : source === 'sim' && /Chrom/.test(navigator.userAgent) && /Mac/.test(navigator.platform)
    ? 'Press and hold here (or hold Space); each press is one chew. Chromium browsers like Dia only report the click, not force. For real pressure, start the demo with scripts/live_server.py on this Mac.'
    : source === 'sim'
    ? `Press and hold here${matchMedia('(hover: hover)').matches ? ' (or hold Space)' : ''}. Each press is one chew. For real pressure, open this page in Safari on a Mac with a Force Touch trackpad.`
    : `Each press is one chew. Keep pressing past the click for more force: the click is about ${fmt0(fToN(1))} N, a deep click about ${fmt0(fToN(2))} N, and pressing harder still reaches ${MAX_N} N.`;
  drawTrace(R);
  if (!dirty && !active) return;
  dirty = false;
  // bite progress
  const n = R.chews;
  $('biteTitle').textContent = R.sip ? `Sip ${(biteNo[food] || 0) + 1}` : `Bite ${(biteNo[food] || 0) + (bite ? 0 : 1)} · chew ${chewInBite} of ${n}`;
  const segs = $('biteSegs');
  if (segs.childElementCount !== n) { segs.replaceChildren(...Array.from({length: n}, () => el('i'))); }
  [...segs.children].forEach((s, j) => { s.className = j < chewInBite ? 'on' : ''; s.style.background = j < chewInBite ? `var(--f${FOOD_COLOR[food] || 1})` : ''; });
  segs.hidden = R.sip;
  const eaten = eatenBy[food] || 0, por = R.f.portion_g;
  $('portionTxt').textContent = `${fmt0(eaten)} g of ${fmt0(por)} g portion`;
  $('portionPct').textContent = eaten >= por ? 'portion finished' : `${fmt0(eaten / por * 100)}%`;
  $('portionFill').style.width = clamp(eaten / por * 100, 0, 100) + '%';
  $('portionFill').style.background = `var(--f${FOOD_COLOR[food] || 1})`;
  const fb = $('biteFeedback');
  if (feedback) { fb.textContent = feedback[1]; fb.className = 'feedback ' + feedback[0]; }
  else { fb.textContent = R.sip ? 'Press the pad to take a sip.' : `Press the pad to chew. ${n} chews make one bite of ${R.f.name.toLowerCase()}.`; fb.className = 'feedback'; }
  // nutrition
  $('liveKcal').textContent = fmt0(totals.kcal);
  $('liveReset').hidden = totals.kcal === 0 && !log.length;
  MACROS.forEach(([k]) => {
    const m = macroEls[k], v = totals[k], p = v / DAILY[k] * 100, lim = LIMITS.has(k);
    m.vn.textContent = (m.u === 'mg' ? fmt0(v) : fmt1(v)) + ' ' + m.u;
    if (k === 'sugar_g') { m.vp.textContent = 'total'; return; }
    m.fill.style.width = Math.min(100, p) + '%'; m.vp.textContent = !lim && p >= 100 ? '✓ met' : `${fmt0(p)}%`;
    m.r.classList.toggle('over', lim && p >= 100); m.r.classList.toggle('met', !lim && p >= 100);
  });
  // mouth readings (modelled)
  const ph = chem.pH, t = chem.temp, na = chem.na, glu = chem.glu;
  setTile('pH', ph.toFixed(2), 'pH', ph < 5.5 ? 'enamel risk' : ph < 6.6 ? 'mildly acidic' : 'neutral', ph < 5.5);
  setTile('temp', fmt1(t), '°C', t > 40 ? 'hot' : t < 32 ? 'cool' : 'normal');
  setTile('na', na > 120 ? 'Very salty' : na > 40 ? 'Salty' : 'Low', '', na > 120 ? 'like chips' : na > 40 ? 'seasoned' : 'like saliva');
  setTile('glu', glu > 150 ? 'Very sweet' : glu > 20 ? 'Sweet' : 'Low', '', glu > 150 ? 'like soda' : glu > 20 ? 'some sugar' : 'no sugar');
}
function drawTrace(R) {
  const c = $('liveTrace'), H = 120, dpr = window.devicePixelRatio || 1, w = c.clientWidth;
  if (!w) return;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(H * dpr); c.style.height = H + 'px'; }
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, H);
  const gut = 34, top = 8, base = H - 22, fy = v => base - clamp(v, 0, MAX_N) / MAX_N * (base - top), now = performance.now();
  const col = cssv(`--f${FOOD_COLOR[food] || 1}`);
  // usual range band
  const lo = R.sip ? 0 : R.typical * 0.6, hi = R.sip ? 15 : Math.min(MAX_N, R.typical * 1.5);
  x.globalAlpha = 0.14; x.fillStyle = col; x.fillRect(gut, fy(hi), w - gut, fy(lo) - fy(hi)); x.globalAlpha = 1;
  x.strokeStyle = cssv('--grid'); x.lineWidth = 1; x.fillStyle = cssv('--muted'); x.font = '12px system-ui, sans-serif'; x.textAlign = 'right'; x.textBaseline = 'middle';
  [0, 100, 200].forEach(v => { const y = Math.round(fy(v)) + .5; x.beginPath(); x.moveTo(gut, y); x.lineTo(w, y); x.stroke(); x.fillText(String(v), gut - 6, y); });
  x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.fillText('10 s ago', gut, H - 4); x.textAlign = 'right'; x.fillText('now', w, H - 4);
  x.beginPath(); let st = false;
  for (const [t, v] of trace) { const px = gut + (w - gut) * (1 - (now - t) / 10000); const py = fy(v); if (!st) { x.moveTo(px, py); st = true; } else x.lineTo(px, py); }
  x.strokeStyle = col; x.lineWidth = 2; x.lineJoin = 'round'; x.stroke();
}
function renderLog() {
  const list = $('liveLog'); list.replaceChildren();
  $('liveCount').textContent = log.length ? `${log.length} logged` : '';
  if (!log.length) { list.append(el('li', 'empty', 'Finished bites and sips appear here with their calories.')); return; }
  log.slice(0, 6).forEach((b, j) => {
    const R = FOODS[b.food], li = el('li', j === 0 ? 'new' : '');
    const sw = el('i', 'sw'); sw.style.background = `var(--f${FOOD_COLOR[b.food] || 1})`;
    const kind = R.sip ? 'sip' : 'bite';
    const parts = [b.t.toLocaleTimeString('en-GB'), `${fmt0(b.g)} g`];
    if (!R.sip) parts.push(`${b.chews} chew${b.chews > 1 ? 's' : ''}`, `avg ${fmt0(avg(b.forces))} N`);
    parts.push(`protein ${fmt1(b.nutr.protein_g)} g`, `carbs ${fmt1(b.nutr.carbs_g)} g`, `fat ${fmt1(b.nutr.fat_g)} g`);
    const meta = el('span', 'meta'); parts.forEach((p, q) => { if (q) meta.append(' · '); meta.append(el('span', 'nw', p)); });
    li.append(sw, el('span', 'f', `${R.f.name} · ${kind} ${b.no}${b.partial ? ' (partial)' : ''}`), el('span', 'kc', `${fmt0(b.nutr.kcal)} kcal`), meta);
    list.append(li);
  });
}

// ---------- mode switch ----------
function setMode(live) {
  document.body.classList.toggle('mode-live', live);
  const chip = document.querySelector('.mode-chip'); if (chip) chip.textContent = live ? 'Live mode' : 'Replay mode';
  $('replayView').hidden = live; $('live').hidden = !live;
  $('modeReplay').setAttribute('aria-selected', String(!live)); $('modeLive').setAttribute('aria-selected', String(live));
  $('modeReplay').tabIndex = live ? -1 : 0; $('modeLive').tabIndex = live ? 0 : -1;
  if (live && window.NorthstarReplay) window.NorthstarReplay.pause();
  try { history.replaceState(null, '', live ? '#live' : location.pathname); } catch (e) {}
  dirty = true;
  if (!live) window.dispatchEvent(new Event('resize'));   // replay charts re-measure after being hidden
}
$('modeReplay').onclick = () => setMode(false);
$('modeLive').onclick = () => setMode(true);
[$('modeReplay'), $('modeLive')].forEach(b => b.addEventListener('keydown', e => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const other = b === $('modeReplay') ? $('modeLive') : $('modeReplay'); other.focus(); other.click();
}));

$('calBtn').onclick = () => { bridge.cal = {until: performance.now() + 3000, max: 0}; dirty = true; };
$('gClick').style.left = (fToN(1) / MAX_N * 100) + '%'; $('gDeep').style.left = (fToN(2) / MAX_N * 100) + '%';
choose(food); renderLog();
if (/(^|[#&])live\b/.test(location.hash)) setMode(true);
requestAnimationFrame(frame);
})();
