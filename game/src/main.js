// Mekong Sower — a spray-plane flight game over a flooded rice delta.
//
// You are already airborne when the page opens: chase view behind a
// little agricultural biplane, gold paddies ahead under floating target
// rings, a winding canal below for refills, egret flocks crossing your
// nose. 18 sorties x 12 gold paddies = 216 fields, 6 refits, 9 winds.
//
// Rendering is a segment-based pseudo-3D ground plane painted on one
// canvas — patchwork paddies, canal, palms, stilt houses, sampans,
// karst hills — with lit round instruments for altitude, speed and
// heading. No libraries, no images, no network.

import { SORTIES, WINDS, SKIES, FIELD_KINDS, REFITS, TARGETS_PER_SORTIE, TOTAL_PADDIES, flightNumbers } from './data.js';
import { SowerAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 1280, H = 720;
function resize() {
  W = Math.min(window.innerWidth, 1600);
  H = Math.min(window.innerHeight, 1000);
  canvas.width = W;
  canvas.height = H;
}
window.addEventListener('resize', resize);
resize();

// ---- world constants -------------------------------------------------
const SEG_LEN = 18;            // metres per ground segment
const SEG_COUNT = 360;         // segments per sortie (~6.5 km)
const DRAW_SEGS = 90;          // segments painted per frame
const ROAD_W = 2100;           // half-width of the field strip, world units
const LANE = ROAD_W * 0.62;    // one field lane in world units
const CAM_DEPTH = 0.84;        // projection depth
const SPRAY_CEILING = 38;      // spray only bites below this altitude (m)
const REFILL_CEILING = 22;     // canal scoop works below this altitude (m)
const MAX_ALT = 96;
const MIN_ALT = 5;

// ---- seeded random (same delta every visit, per sortie) --------------
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---- persistent progress ---------------------------------------------
const SAVE_KEY = 'mekong-sower-v1';
function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* private mode: play unsaved */ }
  return { coins: 60, tiers: { tank: 0, nozzle: 0, engine: 0, wing: 0, rudder: 0, bar: 0 },
           unlocked: 1, fieldsTotal: 0, bestCombo: 0 };
}
const save = loadSave();
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* unsaved */ }
}

// ---- game state --------------------------------------------------------
const audio = new SowerAudio();
const G = {
  mode: 'fly',            // fly | shop | done
  paused: false,
  sortieIndex: 0,
  segments: [],
  targets: [],            // {seg, lane, coverage, done}
  flocks: [],             // egret flocks {z, x, alt, vx, hit}
  z: 0,                   // player distance along sortie (m)
  x: 0,                   // lateral position, lanes (-1.9..1.9)
  alt: 30,                // metres
  speed: 46,              // m/s
  heading: 128,           // degrees, drifts with steering
  bank: 0, pitch: 0,
  tank: 100, hull: 100,
  coins: save.coins,
  combo: 0, bestComboRun: 0,
  fieldsDone: 0,
  timeLeft: 190,
  spraying: false,
  refilling: false,
  shake: 0,
  toast: '', toastT: 0,
  summary: null,
  particles: [],
  clouds: [],
  elapsed: 0,
  numbers: flightNumbers(save.tiers),
};
for (let i = 0; i < 26; i++) {
  const r = rng(7000 + i * 131);
  G.clouds.push({ x: r(), y: 0.04 + r() * 0.3, s: 0.5 + r() * 1.3, v: 0.002 + r() * 0.006 });
}

function toast(text, seconds = 2.6) {
  G.toast = text;
  G.toastT = seconds;
}

// ---- sortie generation -------------------------------------------------
// Each segment carries its field colours either side of the canal, the
// canal's lateral offset, and any objects standing on it. Targets are
// 12 gold paddies spread down the sortie, each three segments long.
function buildSortie(index) {
  const def = SORTIES[index];
  const rand = rng(20261219 + index * 7919);
  const segments = [];
  let canal = 0;
  let kindL = 0, kindR = 1;
  for (let i = 0; i < SEG_COUNT; i++) {
    canal = clamp(canal + (rand() - 0.5) * 0.22, -1.25, 1.25);
    if (rand() < 0.16) kindL = Math.floor(rand() * FIELD_KINDS.length);
    if (rand() < 0.16) kindR = Math.floor(rand() * FIELD_KINDS.length);
    const objects = [];
    const roll = rand();
    if (roll < 0.30) objects.push({ type: 'palm', x: (rand() < 0.5 ? -1 : 1) * (1.15 + rand() * 0.85), s: 0.8 + rand() * 0.7 });
    if (roll > 0.30 && roll < 0.40) objects.push({ type: 'house', x: (rand() < 0.5 ? -1 : 1) * (1.35 + rand() * 0.7), s: 0.9 + rand() * 0.6 });
    if (rand() < 0.10) objects.push({ type: 'sampan', x: canal + (rand() - 0.5) * 0.2, s: 0.8 + rand() * 0.5 });
    if (rand() < 0.07) objects.push({ type: 'buffalo', x: (rand() < 0.5 ? -1 : 1) * (0.7 + rand() * 0.9), s: 0.9 + rand() * 0.4 });
    if (i % 46 === 23) objects.push({ type: 'pylon', x: (i % 92 === 23 ? -2.35 : 2.35), s: 0.85 });
    segments.push({
      index: i, canal, kindL, kindR, objects,
      curve: Math.sin(i * 0.021 + index) * 0.6,
      target: null, runway: i >= SEG_COUNT - 16,
    });
  }
  // Twelve gold paddies, evenly spread with jitter, lanes rotating so
  // the player must keep crossing the canal and re-aiming upwind.
  const targets = [];
  const lanes = [-1, 0, 1, 0.55, -0.55, 1, -1, 0, -0.8, 0.8, 0, -0.35];
  for (let t = 0; t < TARGETS_PER_SORTIE; t++) {
    const seg = Math.floor(26 + t * ((SEG_COUNT - 70) / TARGETS_PER_SORTIE) + rand() * 8);
    const target = { seg, lane: lanes[(t + index) % lanes.length], coverage: 0, done: false, id: t };
    targets.push(target);
    for (let k = 0; k < 3; k++) if (segments[seg + k]) segments[seg + k].target = target;
  }
  // Egret flocks: white chevrons crossing at spray altitude.
  const flocks = [];
  const flockCount = Math.round(7 * def.hazards) + 3;
  for (let f = 0; f < flockCount; f++) {
    flocks.push({
      z: (40 + rand() * (SEG_COUNT - 90)) * SEG_LEN,
      x: (rand() - 0.5) * 3.2,
      alt: 14 + rand() * 30,
      vx: (rand() < 0.5 ? -1 : 1) * (0.10 + rand() * 0.16),
      hit: false, phase: rand() * 6.28,
    });
  }
  return { def, segments, targets, flocks };
}

function startSortie(index) {
  G.sortieIndex = clamp(index, 0, SORTIES.length - 1);
  const built = buildSortie(G.sortieIndex);
  G.segments = built.segments;
  G.targets = built.targets;
  G.flocks = built.flocks;
  G.z = 0; G.x = 0; G.alt = 30; G.bank = 0; G.pitch = 0;
  G.numbers = flightNumbers(save.tiers);
  G.speed = G.numbers.cruise;
  G.tank = G.numbers.tankMax;
  G.hull = 100;
  G.combo = 0; G.fieldsDone = 0;
  G.timeLeft = built.def.light;
  G.mode = 'fly';
  G.paused = false;
  G.summary = null;
  G.particles.length = 0;
  toast(`Sortie ${G.sortieIndex + 1}/18 — ${built.def.name} · wind: ${WINDS[built.def.wind].name}`, 3.4);
}

// ---- input -------------------------------------------------------------
const keys = new Set();
const mouse = { x: 0.5, y: 0.5, down: false, active: false };
window.addEventListener('keydown', (e) => {
  audio.ensure();
  const k = e.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  if (k === 'p') G.paused = !G.paused;
  if (k === 'm') toast(audio.toggleMute() ? 'Sound off' : 'Sound on', 1.2);
  if (k === 'r' && G.mode === 'fly') startSortie(G.sortieIndex);
  if (G.mode === 'shop') {
    if (k === 'enter') startSortie(Math.min(G.sortieIndex + 1, SORTIES.length - 1));
    const n = parseInt(k, 10);
    if (n >= 1 && n <= REFITS.length) buyRefit(n - 1);
  }
  keys.add(k);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('mousemove', (e) => {
  mouse.x = e.clientX / window.innerWidth;
  mouse.y = e.clientY / window.innerHeight;
  mouse.active = true;
});
canvas.addEventListener('mousedown', (e) => {
  audio.ensure();
  mouse.down = true;
  if (G.mode === 'shop') shopClick(e.clientX, e.clientY);
});
window.addEventListener('mouseup', () => { mouse.down = false; });
canvas.addEventListener('touchstart', (e) => {
  audio.ensure();
  const t = e.touches[0];
  mouse.x = t.clientX / window.innerWidth;
  mouse.y = t.clientY / window.innerHeight;
  mouse.active = true; mouse.down = true;
}, { passive: true });
canvas.addEventListener('touchmove', (e) => {
  const t = e.touches[0];
  mouse.x = t.clientX / window.innerWidth;
  mouse.y = t.clientY / window.innerHeight;
}, { passive: true });
canvas.addEventListener('touchend', () => { mouse.down = false; });

// ---- simulation ----------------------------------------------------------
function currentSegment() {
  return G.segments[clamp(Math.floor(G.z / SEG_LEN), 0, SEG_COUNT - 1)];
}
function nextTarget() {
  return G.targets.find((t) => !t.done && (t.seg + 3) * SEG_LEN > G.z - SEG_LEN) || null;
}

function burst(x, y, n, color, spread = 60, life = 0.7, size = 3) {
  for (let i = 0; i < n; i++) {
    G.particles.push({
      x, y,
      vx: (Math.random() - 0.5) * spread,
      vy: (Math.random() - 0.7) * spread,
      life: life * (0.5 + Math.random() * 0.8),
      maxLife: life, color, size: size * (0.6 + Math.random() * 0.9),
    });
  }
}

function damage(amount, why) {
  G.hull = Math.max(0, G.hull - amount);
  G.combo = 0;
  G.shake = Math.max(G.shake, 0.55);
  audio.thud();
  toast(why, 2.2);
  if (G.hull <= 0) endSortie('hull');
}

function endSortie(reason) {
  if (G.mode !== 'fly') return;
  const perfect = G.fieldsDone === TARGETS_PER_SORTIE;
  const bonus = perfect ? 180 + G.sortieIndex * 25 : 0;
  const hullBonus = Math.round(G.hull * 0.6);
  G.coins += bonus + hullBonus;
  save.coins = G.coins;
  save.fieldsTotal += G.fieldsDone;
  save.bestCombo = Math.max(save.bestCombo, G.bestComboRun);
  save.unlocked = Math.max(save.unlocked, Math.min(G.sortieIndex + 2, SORTIES.length));
  persist();
  G.summary = {
    reason, perfect, bonus, hullBonus,
    fields: G.fieldsDone,
    name: SORTIES[G.sortieIndex].name,
    last: G.sortieIndex === SORTIES.length - 1,
  };
  G.mode = G.summary.last && perfect ? 'done' : 'shop';
  audio.setSpray(false);
  if (perfect) audio.fanfare();
}

function buyRefit(i) {
  const refit = REFITS[i];
  const tier = save.tiers[refit.id];
  if (tier >= 3) { toast(`${refit.name} is fully fitted`, 1.6); audio.denied(); return; }
  const cost = refit.costs[tier];
  if (G.coins < cost) { toast(`Need ${cost} coins for ${refit.name}`, 1.8); audio.denied(); return; }
  G.coins -= cost;
  save.coins = G.coins;
  save.tiers[refit.id] = tier + 1;
  persist();
  G.numbers = flightNumbers(save.tiers);
  audio.buy();
  toast(`${refit.name} → tier ${tier + 2}`, 1.8);
}

function update(dt) {
  G.elapsed += dt;
  if (G.toastT > 0) G.toastT -= dt;
  G.shake = Math.max(0, G.shake - dt * 1.6);
  for (const p of G.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 26 * dt; p.life -= dt;
  }
  G.particles = G.particles.filter((p) => p.life > 0);
  if (G.mode !== 'fly' || G.paused) { audio.setEngine(0.25, G.mode === 'shop'); return; }

  const def = SORTIES[G.sortieIndex];
  const wind = WINDS[def.wind];
  const num = G.numbers;

  // Steering: keys win, mouse guides when it has moved.
  let steer = 0, climb = 0;
  if (keys.has('arrowleft') || keys.has('a')) steer -= 1;
  if (keys.has('arrowright') || keys.has('d')) steer += 1;
  if (keys.has('arrowup') || keys.has('w')) climb += 1;
  if (keys.has('arrowdown') || keys.has('s')) climb -= 1;
  if (steer === 0 && mouse.active) steer = clamp((mouse.x - 0.5) * 2.4, -1, 1);
  if (climb === 0 && mouse.active) climb = clamp((0.52 - mouse.y) * 2.2, -1, 1);

  const boosting = keys.has('shift');
  const targetSpeed = boosting ? num.boost : num.cruise;
  G.speed = lerp(G.speed, targetSpeed, dt * 1.4);
  G.x = clamp(G.x + (steer * num.turn + wind.push * num.windResist) * dt, -1.95, 1.95);
  G.alt = clamp(G.alt + climb * num.climb * dt, MIN_ALT, MAX_ALT);
  G.bank = lerp(G.bank, steer * 0.62, dt * 5);
  G.pitch = lerp(G.pitch, climb * 0.30, dt * 5);
  G.heading = (G.heading + steer * dt * 9 + wind.push * dt * 4 + 360) % 360;
  G.z += G.speed * dt;
  G.timeLeft -= dt;

  const seg = currentSegment();
  const wantSpray = keys.has(' ') || mouse.down;
  G.spraying = wantSpray && G.tank > 0;
  G.refilling = false;

  // Canal refill: skim the blue water low and the scoop drinks.
  if (Math.abs(G.x - seg.canal) < 0.34 && G.alt < REFILL_CEILING && G.tank < num.tankMax) {
    G.refilling = true;
    const before = G.tank;
    G.tank = Math.min(num.tankMax, G.tank + 42 * dt);
    if (before < num.tankMax * 0.25 && G.tank >= num.tankMax * 0.25) audio.refill();
    if (Math.random() < 0.7) {
      burst(W / 2 + (Math.random() - 0.5) * 90, planeScreenY() + 66, 2, '#bfeaf5', 90, 0.5, 3.4);
    }
  }

  // Spraying: coverage only lands low, over a gold paddy, aimed upwind.
  if (G.spraying) {
    G.tank = Math.max(0, G.tank - num.drainRate * dt);
    const aim = G.x + wind.drift * num.windResist;
    const target = seg.target;
    if (target && !target.done && G.alt < SPRAY_CEILING &&
        Math.abs(aim - target.lane) < num.sprayWidth) {
      target.coverage = Math.min(1, target.coverage + num.fillRate * dt);
      if (target.coverage >= 1) {
        target.done = true;
        G.fieldsDone++;
        G.combo++;
        G.bestComboRun = Math.max(G.bestComboRun, G.combo);
        const pay = 40 + Math.min(G.combo - 1, 8) * 6;
        G.coins += pay;
        save.coins = G.coins;
        audio.fieldDone(G.combo);
        toast(`Paddy ${G.fieldsDone}/12 green · +${pay} coins${G.combo > 1 ? ` · combo x${G.combo}` : ''}`, 2.0);
        burst(W / 2, planeScreenY() + 90, 26, '#aef2b0', 150, 0.9, 3.6);
      }
    }
    // Mist cone behind the spray bar, drifting with the wind.
    for (let i = 0; i < 6; i++) {
      G.particles.push({
        x: W / 2 + (Math.random() - 0.5) * 300 + G.bank * 60,
        y: planeScreenY() + 52 + Math.random() * 20,
        vx: wind.drift * 130 + (Math.random() - 0.5) * 30,
        vy: 58 + Math.random() * 52,
        life: 0.85, maxLife: 0.85,
        color: G.alt < SPRAY_CEILING ? '#e6f8dc' : '#eef6f2', size: 6.2,
      });
    }
  }
  audio.setSpray(G.spraying);
  audio.setEngine(clamp(G.speed / 84, 0, 1), true);

  // Egret flocks drift across; a strike costs hull and the combo.
  for (const flock of G.flocks) {
    flock.x += flock.vx * dt;
    if (flock.x > 2.6) flock.vx = -Math.abs(flock.vx);
    if (flock.x < -2.6) flock.vx = Math.abs(flock.vx);
    if (!flock.hit && Math.abs(flock.z - G.z) < 13 &&
        Math.abs(flock.x - G.x) < 0.34 && Math.abs(flock.alt - G.alt) < 9) {
      flock.hit = true;
      audio.egret();
      burst(W / 2, planeScreenY() - 10, 30, '#ffffff', 190, 1.0, 3.2);
      damage(13, 'Egret strike! Hull and combo hurt.');
    }
  }
  // Palm crowns: low flying over the rows has a price.
  for (const obj of seg.objects) {
    if (obj.type === 'palm' && !obj.hit && G.alt < 27 * obj.s &&
        Math.abs(obj.x - G.x) < 0.20) {
      obj.hit = true;
      burst(W / 2, planeScreenY() + 30, 22, '#7ec850', 160, 0.8, 3.4);
      damage(10, 'Clipped a palm crown!');
    }
  }

  if (G.timeLeft <= 0) endSortie('light');
  else if (G.z >= (SEG_COUNT - 6) * SEG_LEN) endSortie('strip');
}

function planeScreenY() {
  const t = (G.alt - MIN_ALT) / (MAX_ALT - MIN_ALT);
  return H * 0.80 - t * H * 0.36;
}

// ---- rendering -------------------------------------------------------------
const LANE_M = 46;             // one field lane, metres
function focal() { return H * 0.55; }
function horizonY() { return H * 0.42; }
function cameraAlt() { return G.alt + 16; }
function project(laneX, altM, dz) {
  const f = focal();
  return {
    x: W / 2 + (laneX - G.x) * LANE_M * f / Math.max(dz, 1),
    y: horizonY() + (cameraAlt() - altM) * f / Math.max(dz, 1),
    s: f / Math.max(dz, 1),
  };
}
function groundY(dz) { return horizonY() + cameraAlt() * focal() / Math.max(dz, 1); }

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255);
  const g = clamp(((n >> 8) & 255) + amt, 0, 255);
  const b = clamp((n & 255) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}
function poly(points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}
function band(laneA, laneB, dzNear, dzFar, fill) {
  const a = project(laneA, 0, dzNear), b = project(laneB, 0, dzNear);
  const c = project(laneB, 0, dzFar), d = project(laneA, 0, dzFar);
  poly([[a.x, a.y], [b.x, b.y], [c.x, c.y], [d.x, d.y]], fill);
}

function drawSky(sky) {
  const grad = ctx.createLinearGradient(0, 0, 0, horizonY() * 1.25);
  grad.addColorStop(0, sky.top);
  grad.addColorStop(0.55, sky.mid);
  grad.addColorStop(1, sky.low);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // Sun with a soft halo, fixed over the delta's east.
  const sunX = W * 0.79, sunY = H * 0.15;
  const halo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, H * 0.34);
  halo.addColorStop(0, 'rgba(255,244,200,0.85)');
  halo.addColorStop(0.25, 'rgba(255,230,170,0.32)');
  halo.addColorStop(1, 'rgba(255,230,170,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - H * 0.34, sunY - H * 0.34, H * 0.68, H * 0.68);
  ctx.beginPath();
  ctx.arc(sunX, sunY, H * 0.045, 0, 6.29);
  ctx.fillStyle = sky.sun;
  ctx.fill();
  // Drifting cloud puffs, kept high and light so the delta stays hero.
  ctx.fillStyle = 'rgba(255,255,255,0.52)';
  for (const cloud of G.clouds) {
    const cx = ((cloud.x + G.elapsed * cloud.v) % 1.2 - 0.1) * W;
    const cy = cloud.y * H * 0.58;
    const s = cloud.s * H * 0.028;
    ctx.beginPath();
    ctx.ellipse(cx, cy, s * 2.1, s * 0.55, 0, 0, 6.29);
    ctx.ellipse(cx - s * 0.9, cy + s * 0.18, s * 1.2, s * 0.42, 0, 0, 6.29);
    ctx.ellipse(cx + s * 1.0, cy + s * 0.15, s * 1.35, s * 0.45, 0, 0, 6.29);
    ctx.fill();
  }
  drawKarst(sky.hillFar, 0.30, 11, 0.35);
  drawKarst(sky.hillNear, 0.42, 23, 0.6);
}

// Limestone karst silhouettes on the horizon, parallax with heading.
function drawKarst(color, heightRatio, seed, parallax) {
  const rand = rng(seed * 977);
  const raw = [];
  for (let i = 0; i <= 24; i++) raw.push(0.2 + rand() * 0.8);
  const peaks = raw.map((p, i) => (raw[Math.max(0, i - 1)] + p * 2 + raw[Math.min(24, i + 1)]) / 4);
  const offset = ((G.heading * parallax * 2.2) % (W / 12));
  ctx.beginPath();
  ctx.moveTo(-W / 12, horizonY() + 2);
  for (let i = 0; i <= 24; i++) {
    const x = (i / 24) * (W + W / 6) - W / 12 - offset;
    const peakY = horizonY() - peaks[i] * H * heightRatio * 0.23;
    const shoulderY = horizonY() - peaks[i] * H * heightRatio * 0.09;
    // Rounded limestone humps rather than saw-teeth.
    ctx.quadraticCurveTo(x - W / 72, shoulderY, x, peakY);
    ctx.quadraticCurveTo(x + W / 72, shoulderY, x + W / 36, horizonY() - 2);
  }
  ctx.lineTo(W + W / 12, horizonY() + 2);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawGround(sky) {
  const base = Math.floor(G.z / SEG_LEN);
  const frac = G.z - base * SEG_LEN;
  // The delta runs to both edges of the world: a hazy field-coloured
  // base under the segment patchwork, so no sky shows below the hills.
  const groundBase = ctx.createLinearGradient(0, horizonY(), 0, H);
  groundBase.addColorStop(0, shade(sky.water, -34));
  groundBase.addColorStop(0.35, '#7fae62');
  groundBase.addColorStop(1, '#5d9450');
  ctx.fillStyle = groundBase;
  ctx.fillRect(0, horizonY(), W, H - horizonY());
  ctx.fillStyle = shade(sky.water, -18);
  ctx.fillRect(0, horizonY(), W, 3);
  for (let n = DRAW_SEGS; n >= 1; n--) {
    const seg = G.segments[base + n];
    if (!seg) continue;
    const dzNear = n * SEG_LEN - frac;
    const dzFar = dzNear + SEG_LEN;
    if (groundY(dzFar) < horizonY() + 1) continue;
    const fog = clamp(1 - dzNear / (DRAW_SEGS * SEG_LEN), 0.25, 1);
    const left = FIELD_KINDS[seg.kindL], right = FIELD_KINDS[seg.kindR];
    const mid = (seg.index % 2 === 0) ? left : right;
    const outerL = FIELD_KINDS[(seg.kindL + (seg.index >> 4)) % FIELD_KINDS.length];
    const outerR = FIELD_KINDS[(seg.kindR + 2 + (seg.index >> 4)) % FIELD_KINDS.length];
    const cells = [
      [-9, -2.6, outerL], [-2.6, -1.5, left], [-1.5, -0.5, left], [-0.5, 0.5, mid],
      [0.5, 1.5, right], [1.5, 2.6, right], [2.6, 9, outerR],
    ];
    for (const [a, b, kind] of cells) {
      const rowShade = seg.index % 2 === 0 ? 0 : -9;
      band(a, b, dzNear, dzFar, shade(kind.base, Math.round((fog - 1) * 70) + rowShade));
      // Dike line along each field edge.
      const p1 = project(a, 0, dzNear), p2 = project(a, 0, dzFar);
      ctx.strokeStyle = kind.edge;
      ctx.lineWidth = Math.max(1, p1.s * 0.55);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    }
    // The canal: blue water winding through the patchwork, green banks.
    band(seg.canal - 0.42, seg.canal + 0.42, dzNear, dzFar, '#3e7a44');
    band(seg.canal - 0.34, seg.canal + 0.34, dzNear, dzFar, shade(sky.water, -26));
    band(seg.canal - 0.20, seg.canal + 0.20, dzNear, dzFar, shade(sky.water, 16));
    band(seg.canal - 0.05, seg.canal + 0.05, dzNear, dzFar, 'rgba(255,255,255,0.35)');
    // Gold target paddy, turning green as coverage lands.
    if (seg.target) {
      const t = seg.target;
      const fill = t.done ? 'rgba(64,190,90,0.62)'
        : `rgba(255,${Math.round(190 - t.coverage * 40)},48,${0.58 + t.coverage * 0.3})`;
      band(t.lane - 0.5, t.lane + 0.5, dzNear, dzFar, fill);
      const e1 = project(t.lane - 0.5, 0, dzNear), e2 = project(t.lane - 0.5, 0, dzFar);
      const e3 = project(t.lane + 0.5, 0, dzNear), e4 = project(t.lane + 0.5, 0, dzFar);
      ctx.strokeStyle = t.done ? '#2e9e4e' : '#ffd23e';
      ctx.lineWidth = Math.max(1.5, e1.s * 0.9);
      ctx.beginPath();
      ctx.moveTo(e1.x, e1.y); ctx.lineTo(e2.x, e2.y);
      ctx.moveTo(e3.x, e3.y); ctx.lineTo(e4.x, e4.y);
      ctx.stroke();
    }
    // Grass strip runway at the end of the sortie.
    if (seg.runway) {
      band(-0.58, 0.58, dzNear, dzFar, seg.index % 2 ? '#5a625f' : '#646c69');
      band(-0.58, -0.50, dzNear, dzFar, '#f2f2e8');
      band(0.50, 0.58, dzNear, dzFar, '#f2f2e8');
      if (seg.index % 2 === 0) band(-0.045, 0.045, dzNear, dzFar, '#ffe9a8');
    }
    for (const obj of seg.objects) drawObject(obj, dzNear + SEG_LEN / 2, sky);
  }
}

function drawObject(obj, dz, sky) {
  if (dz < 27) return;   // nothing looms over the plane at camera range
  const base = project(obj.x, 0, dz);
  const s = base.s * obj.s;
  if (base.x < -160 || base.x > W + 160) return;
  if (obj.type === 'palm') {
    const hgt = 27 * s;
    ctx.strokeStyle = '#6b4a2f';
    ctx.lineWidth = Math.max(1, 1.1 * s);
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.quadraticCurveTo(base.x + 2.2 * s, base.y - hgt * 0.6, base.x + 4.4 * s, base.y - hgt);
    ctx.stroke();
    ctx.strokeStyle = '#2e8e4e';
    ctx.lineWidth = Math.max(1, 0.85 * s);
    for (let i = 0; i < 7; i++) {
      const ang = Math.PI * (0.08 + i * 0.14);
      const sway = Math.sin(G.elapsed * 1.6 + obj.x * 5 + i) * 1.4 * s;
      ctx.beginPath();
      ctx.moveTo(base.x + 4.4 * s, base.y - hgt);
      ctx.quadraticCurveTo(
        base.x + 4.4 * s + Math.cos(ang) * 8.5 * s,
        base.y - hgt - Math.sin(ang) * 5.5 * s,
        base.x + 4.4 * s + Math.cos(ang) * 13 * s + sway,
        base.y - hgt - Math.sin(ang) * 5.5 * s + 6.5 * s);
      ctx.stroke();
    }
  } else if (obj.type === 'house') {
    const wdt = 17 * s, hgt = 10 * s, leg = 6 * s;
    ctx.fillStyle = '#8a6a48';
    ctx.fillRect(base.x - wdt * 0.42, base.y - leg, wdt * 0.08, leg);
    ctx.fillRect(base.x + wdt * 0.34, base.y - leg, wdt * 0.08, leg);
    ctx.fillStyle = '#e8dcc0';
    ctx.fillRect(base.x - wdt / 2, base.y - leg - hgt, wdt, hgt);
    ctx.fillStyle = '#b85c38';
    poly([[base.x - wdt * 0.62, base.y - leg - hgt],
          [base.x, base.y - leg - hgt - 6.5 * s],
          [base.x + wdt * 0.62, base.y - leg - hgt]], '#b85c38');
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(base.x - wdt * 0.28, base.y - leg - hgt * 0.72, wdt * 0.2, hgt * 0.4);
    ctx.fillRect(base.x + wdt * 0.1, base.y - leg - hgt * 0.72, wdt * 0.2, hgt * 0.4);
  } else if (obj.type === 'sampan') {
    const wdt = 13 * s;
    poly([[base.x - wdt / 2, base.y], [base.x + wdt / 2, base.y],
          [base.x + wdt * 0.34, base.y + 2.4 * s], [base.x - wdt * 0.34, base.y + 2.4 * s]], '#7a4a2c');
    ctx.beginPath();
    ctx.arc(base.x, base.y - 0.4 * s, 4.4 * s, Math.PI, 0);
    ctx.fillStyle = '#d9b878';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(1, 0.5 * s);
    ctx.beginPath();
    ctx.moveTo(base.x - wdt * 0.7, base.y + 3.2 * s);
    ctx.lineTo(base.x + wdt * 0.7, base.y + 3.2 * s);
    ctx.stroke();
  } else if (obj.type === 'buffalo') {
    const wdt = 8.5 * s, hgt = 4.6 * s;
    ctx.fillStyle = '#4a423c';
    ctx.beginPath();
    ctx.ellipse(base.x, base.y - hgt * 0.72, wdt / 2, hgt / 2, 0, 0, 6.29);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(base.x + wdt * 0.55, base.y - hgt * 0.62, wdt * 0.2, hgt * 0.34, 0, 0, 6.29);
    ctx.fill();
    ctx.strokeStyle = '#d9cdb4';
    ctx.lineWidth = Math.max(1, 0.55 * s);
    ctx.beginPath();
    ctx.arc(base.x + wdt * 0.55, base.y - hgt * 1.02, wdt * 0.24, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    ctx.fillStyle = '#3a332e';
    ctx.fillRect(base.x - wdt * 0.36, base.y - hgt * 0.42, wdt * 0.1, hgt * 0.42);
    ctx.fillRect(base.x + wdt * 0.26, base.y - hgt * 0.42, wdt * 0.1, hgt * 0.42);
  } else if (obj.type === 'pylon') {
    const hgt = 36 * s;
    ctx.strokeStyle = '#5a646e';
    ctx.lineWidth = Math.max(1, 0.8 * s);
    ctx.beginPath();
    ctx.moveTo(base.x - 4 * s, base.y); ctx.lineTo(base.x, base.y - hgt);
    ctx.lineTo(base.x + 4 * s, base.y);
    ctx.moveTo(base.x - 7 * s, base.y - hgt * 0.92);
    ctx.lineTo(base.x + 7 * s, base.y - hgt * 0.92);
    ctx.moveTo(base.x - 5.4 * s, base.y - hgt * 0.76);
    ctx.lineTo(base.x + 5.4 * s, base.y - hgt * 0.76);
    ctx.stroke();
  }
}

// Floating gold target rings over the next paddies, with a light beacon
// down to the field and a coverage arc once spraying starts.
function drawTargetRings() {
  let shown = 0;
  for (const t of G.targets) {
    if (t.done) continue;
    const dz = (t.seg + 1.5) * SEG_LEN - G.z;
    if (dz < 14 || dz > 1150) continue;
    if (++shown > 2) break;
    const c = project(t.lane, 27, dz);
    const r = Math.max(9, 15.5 * c.s);
    const pulse = 1 + Math.sin(G.elapsed * 3.2) * 0.045;
    const foot = project(t.lane, 0, dz);
    const beam = ctx.createLinearGradient(0, c.y, 0, foot.y);
    beam.addColorStop(0, 'rgba(255,210,62,0.34)');
    beam.addColorStop(1, 'rgba(255,210,62,0.02)');
    ctx.fillStyle = beam;
    ctx.fillRect(c.x - r * 0.16, c.y, r * 0.32, foot.y - c.y);
    ctx.beginPath();
    ctx.arc(c.x, c.y, r * pulse, 0, 6.29);
    ctx.strokeStyle = 'rgba(255,176,32,0.45)';
    ctx.lineWidth = Math.max(3, r * 0.20);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c.x, c.y, r * pulse, 0, 6.29);
    ctx.strokeStyle = '#ffd23e';
    ctx.lineWidth = Math.max(2, r * 0.10);
    ctx.stroke();
    if (t.coverage > 0) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, r * 1.16, -Math.PI / 2, -Math.PI / 2 + t.coverage * 6.29);
      ctx.strokeStyle = '#54e07a';
      ctx.lineWidth = Math.max(2.5, r * 0.13);
      ctx.stroke();
    }
    if (shown === 1 && dz < 700) {
      ctx.font = `700 ${Math.max(12, r * 0.42)}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(40,30,4,0.72)';
      const label = `${Math.round(dz)} m`;
      const tw = ctx.measureText(label).width + 16;
      ctx.beginPath();
      ctx.roundRect(c.x - tw / 2, c.y - r - 30, tw, 22, 7);
      ctx.fill();
      ctx.fillStyle = '#ffd23e';
      ctx.fillText(label, c.x, c.y - r - 14);
    }
  }
}

// Egret flocks: white birds in a loose chevron, wings beating.
function drawFlocks() {
  for (const flock of G.flocks) {
    const dz = flock.z - G.z;
    if (dz < 10 || dz > 900) continue;
    const c = project(flock.x, flock.alt, dz);
    const s = c.s;
    ctx.strokeStyle = flock.hit ? 'rgba(220,220,220,0.5)' : '#ffffff';
    ctx.lineWidth = Math.max(1.2, 0.62 * s);
    ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const row = Math.ceil(i / 2);
      const side = i === 0 ? 0 : (i % 2 === 0 ? 1 : -1);
      const bx = c.x + side * row * 6.4 * s;
      const by = c.y + row * 2.6 * s + Math.sin(G.elapsed * 2 + i) * 0.8 * s;
      const flap = Math.sin(G.elapsed * 9 + flock.phase + i * 0.9) * 2.6 * s;
      const wing = 4.6 * s;
      ctx.beginPath();
      ctx.moveTo(bx - wing, by - flap);
      ctx.quadraticCurveTo(bx - wing * 0.4, by + 0.8 * s, bx, by);
      ctx.quadraticCurveTo(bx + wing * 0.4, by + 0.8 * s, bx + wing, by - flap);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + (flock.vx > 0 ? 3.4 : -3.4) * s, by + 0.4 * s);
      ctx.stroke();
    }
  }
}

// The spray biplane, seen from behind and slightly above: cream and
// teal wings, orange hopper, spray bar with nozzles under the lower
// wing, prop blur at the nose. Banks and pitches with the controls.
function drawPlane() {
  const cx = W / 2 + Math.sin(G.elapsed * 1.7) * 3;
  const cy = planeScreenY() + Math.sin(G.elapsed * 2.3) * 2.5;
  const u = Math.min(W, 1280) / 1280;         // design unit
  // Ground shadow: shrinks and fades as altitude grows.
  const shadowY = Math.min(groundY(38), H * 0.95);
  const shadowScale = clamp(1.25 - G.alt / 110, 0.35, 1.1);
  ctx.beginPath();
  ctx.ellipse(cx + G.bank * 40, shadowY, 118 * u * shadowScale, 15 * u * shadowScale, 0, 0, 6.29);
  ctx.fillStyle = `rgba(20,50,40,${0.20 * shadowScale})`;
  ctx.fill();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(G.bank * 0.55);
  ctx.scale(u, u * (1 - G.pitch * 0.16));
  // A wing seen from behind-above: dihedral lift at the tips, tapered
  // rounded ends, a lit top surface over a shaded underside.
  const wing = (y, half, thick, top, under) => {
    const lift = half * 0.085;
    poly([[-half, y - lift], [-half * 0.55, y - thick], [half * 0.55, y - thick], [half, y - lift],
          [half * 0.94, y - lift + thick * 1.15], [half * 0.5, y + thick * 0.75],
          [-half * 0.5, y + thick * 0.75], [-half * 0.94, y - lift + thick * 1.15]], under);
    poly([[-half, y - lift], [-half * 0.55, y - thick], [half * 0.55, y - thick], [half, y - lift],
          [half * 0.9, y - lift + thick * 0.42], [-half * 0.9, y - lift + thick * 0.42]], top);
  };
  // Tailplane and fin, nearest the camera and lowest in frame.
  wing(104, 104, 13, '#f4ead2', '#cdbb92');
  poly([[-8, 108], [-2, 44], [10, 108]], '#1f7a7d');
  poly([[-2, 44], [10, 108], [3, 108]], '#f07f2e');
  // Rear fuselage: broad at the tail, tapering toward the nose, with a
  // shaded right flank so the body reads as a volume, not a plank.
  poly([[-30, 108], [-24, 30], [-18, -2], [18, -2], [24, 30], [30, 108]], '#f7efdb');
  poly([[0, 108], [24, 30], [18, -2], [30, 108]], '#e0cfa6');
  poly([[-30, 108], [-24, 30], [-13, 30], [-13, 108]], '#fff8e6');
  // Orange hopper hump and teal cheatline.
  poly([[-20, 36], [-16, 6], [16, 6], [20, 36]], '#f07f2e');
  poly([[0, 36], [16, 6], [20, 36]], '#d96a24');
  ctx.fillStyle = '#1f7a7d';
  ctx.fillRect(-25, 66, 50, 8);
  // Lower wing with the spray bar and its nozzles.
  wing(44, 192, 16, '#fdf6e0', '#c3ae84');
  ctx.strokeStyle = '#3d4a4a';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-182, 66); ctx.lineTo(182, 66); ctx.stroke();
  ctx.fillStyle = '#2c3838';
  for (let i = -8; i <= 8; i++) {
    if (i === 0) continue;
    ctx.fillRect(i * 22 - 2, 66, 4, 8);
  }
  // Struts between the wings.
  ctx.strokeStyle = '#8a6a48';
  ctx.lineWidth = 4.5;
  for (const sx of [-146, -82, 82, 146]) {
    ctx.beginPath();
    ctx.moveTo(sx, 38); ctx.lineTo(sx * 0.96, -38);
    ctx.stroke();
  }
  // Upper wing, teal-tipped, with the farm name painted across it.
  wing(-44, 210, 17, '#fdf6e0', '#c3ae84');
  poly([[-210, -62], [-164, -62], [-164, -40], [-198, -40]], '#1f7a7d');
  poly([[210, -62], [164, -62], [164, -40], [198, -40]], '#1f7a7d');
  ctx.fillStyle = '#f07f2e';
  ctx.fillRect(-210, -66, 46, 5);
  ctx.fillRect(164, -66, 46, 5);
  ctx.fillStyle = 'rgba(31,122,125,0.85)';
  ctx.font = '800 20px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('M E K', -92, -47);
  ctx.fillText('O N G', 92, -47);
  // Cabane, cockpit canopy with a sky glint, pilot silhouette.
  poly([[-18, -2], [-14, -40], [14, -40], [18, -2]], '#efe2c4');
  ctx.beginPath();
  ctx.ellipse(0, -16, 15.5, 19, 0, 0, 6.29);
  ctx.fillStyle = '#274b5e';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-4.5, -20, 5.5, 8, -0.4, 0, 6.29);
  ctx.fillStyle = 'rgba(190,230,245,0.85)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -4, 6.4, 0, 6.29);
  ctx.fillStyle = '#5a3d28';
  ctx.fill();
  // Nose and prop blur ahead of the upper wing.
  poly([[-15, -38], [-9, -66], [9, -66], [15, -38]], '#e8d9b8');
  ctx.beginPath();
  ctx.ellipse(0, -70, 64, 13, 0, 0, 6.29);
  ctx.fillStyle = 'rgba(60,52,44,0.30)';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -70, 64, 13, 0, 0, 6.29);
  ctx.strokeStyle = 'rgba(60,52,44,0.5)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -70, 8, 0, 6.29);
  ctx.fillStyle = '#f07f2e';
  ctx.fill();
  // Fixed gear legs and spats.
  ctx.strokeStyle = '#3d4a4a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-16, 44); ctx.lineTo(-44, 84);
  ctx.moveTo(16, 44); ctx.lineTo(44, 84);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(-48, 90, 13, 19, 0.25, 0, 6.29);
  ctx.ellipse(48, 90, 13, 19, -0.25, 0, 6.29);
  ctx.fillStyle = '#1f7a7d';
  ctx.fill();
  ctx.restore();

  // Particles (spray mist, feathers, splashes, celebration leaves).
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1) * 0.75;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, 6.29);
    ctx.fillStyle = p.color;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---- HUD: lit instruments over the living scene ---------------------------
function panel(x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(10,28,34,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,62,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}
function gauge(cx, cy, r, label, valueText, ratio, danger) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 6.29);
  ctx.fillStyle = 'rgba(8,24,30,0.82)';
  ctx.fill();
  ctx.strokeStyle = danger ? '#ff7a5c' : 'rgba(255,210,62,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i * Math.PI * 1.5 / 10;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.80, cy + Math.sin(a) * r * 0.80);
    ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
    ctx.strokeStyle = i >= 8 ? '#ff9a7a' : '#cfe8dd';
    ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.2;
    ctx.stroke();
  }
  const na = Math.PI * 0.75 + clamp(ratio, 0, 1) * Math.PI * 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(na) * r * 0.74, cy + Math.sin(na) * r * 0.74);
  ctx.strokeStyle = '#ffd23e';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 4.5, 0, 6.29);
  ctx.fillStyle = '#ffd23e';
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#9fd8c8';
  ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(label, cx, cy + r * 0.52);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 17px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(valueText, cx, cy + r * 0.52 + 18);
}

function drawHUD() {
  const def = SORTIES[G.sortieIndex];
  const wind = WINDS[def.wind];
  // Title block, top-left: name, scale, sortie and wind.
  panel(14, 14, 404, 78);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd23e';
  ctx.font = '800 25px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('MEKONG SOWER', 28, 46);
  ctx.fillStyle = '#e8f3ee';
  ctx.font = '600 13.5px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('18 sorties · 216 paddies · 6 refits · 9 winds', 28, 67);
  ctx.fillStyle = '#9fd8c8';
  ctx.font = '600 12.5px "Segoe UI", system-ui, sans-serif';
  const driftArrow = wind.drift === 0 ? 'calm' : (wind.drift > 0 ? 'drift →' : '← drift');
  ctx.fillText(`Sortie ${G.sortieIndex + 1}/18 · ${def.name} · ${wind.name} (${driftArrow})`, 28, 85);

  // Coverage pips and daylight bar, top-centre.
  const pipW = 26, totalW = TARGETS_PER_SORTIE * pipW;
  panel(W / 2 - totalW / 2 - 16, 14, totalW + 32, 62);
  for (let i = 0; i < TARGETS_PER_SORTIE; i++) {
    const t = G.targets[i];
    const px = W / 2 - totalW / 2 + i * pipW + pipW / 2;
    ctx.beginPath();
    ctx.arc(px, 38, 9, 0, 6.29);
    ctx.fillStyle = t.done ? '#54e07a' : (t.coverage > 0 ? '#ffd23e' : 'rgba(255,255,255,0.22)');
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,62,0.7)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  const lightRatio = clamp(G.timeLeft / def.light, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.roundRect(W / 2 - totalW / 2, 56, totalW, 8, 4); ctx.fill();
  ctx.fillStyle = lightRatio < 0.18 ? '#ff7a5c' : '#ffd23e';
  ctx.beginPath(); ctx.roundRect(W / 2 - totalW / 2, 56, totalW * lightRatio, 8, 4); ctx.fill();

  // Coins and combo, top-right.
  panel(W - 216, 14, 202, 62);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffd23e';
  ctx.font = '800 24px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`${G.coins} coins`, W - 30, 44);
  ctx.fillStyle = '#9fd8c8';
  ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(G.combo > 1 ? `combo x${G.combo} · best ${save.bestCombo}` : `fields all-time ${save.fieldsTotal}/${TOTAL_PADDIES}`, W - 30, 65);

  // Round instruments, bottom-left: altitude and speed.
  gauge(84, H - 92, 62, 'ALT m', `${Math.round(G.alt)}`, G.alt / MAX_ALT, G.alt < 12);
  gauge(216, H - 92, 62, 'SPD km/h', `${Math.round(G.speed * 3.6)}`, G.speed / 92, false);

  // Heading compass tape, bottom-right, with hull beneath.
  panel(W - 292, H - 158, 278, 92);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#9fd8c8';
  ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('HEADING', W - 153, H - 138);
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  for (let d = -60; d <= 60; d += 15) {
    const heading = ((Math.round((G.heading + d) / 15) * 15) % 360 + 360) % 360;
    const px = W - 153 + d * 2.05;
    ctx.fillStyle = heading % 45 === 0 ? '#ffffff' : '#7fa8a0';
    ctx.font = heading % 45 === 0 ? '800 15px "Segoe UI", system-ui, sans-serif' : '600 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(heading % 45 === 0 ? names[heading / 45] : `${heading}`, px, H - 114);
    ctx.fillRect(px - 0.75, H - 108, 1.5, 7);
  }
  ctx.fillStyle = '#ffd23e';
  poly([[W - 153, H - 100], [W - 160, H - 90], [W - 146, H - 90]], '#ffd23e');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fd8c8';
  ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('HULL', W - 276, H - 80);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.roundRect(W - 276, H - 74, 246, 10, 5); ctx.fill();
  ctx.fillStyle = G.hull < 30 ? '#ff7a5c' : '#54e07a';
  ctx.beginPath(); ctx.roundRect(W - 276, H - 74, 246 * G.hull / 100, 10, 5); ctx.fill();

  // Tank bar and spray state, bottom-centre.
  const tankRatio = clamp(G.tank / G.numbers.tankMax, 0, 1);
  panel(W / 2 - 190, H - 74, 380, 58);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fd8c8';
  ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('SPRAY TANK', W / 2 - 172, H - 54);
  ctx.textAlign = 'right';
  ctx.fillStyle = G.refilling ? '#8fe8ff' : (G.spraying ? '#aef2b0' : '#7fa8a0');
  ctx.font = '800 12.5px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(G.refilling ? 'SCOOPING CANAL…' : G.spraying
    ? (G.alt < SPRAY_CEILING ? 'SPRAYING — ON TARGET HEIGHT' : 'TOO HIGH — DROP BELOW 38 m')
    : (tankRatio < 0.15 ? 'TANK LOW — SKIM THE CANAL' : 'HOLD SPACE TO SPRAY'), W / 2 + 172, H - 54);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 172, H - 46, 344, 14, 7); ctx.fill();
  const tankGrad = ctx.createLinearGradient(W / 2 - 172, 0, W / 2 + 172, 0);
  tankGrad.addColorStop(0, '#54c8e0');
  tankGrad.addColorStop(1, '#54e07a');
  ctx.fillStyle = tankRatio < 0.15 ? '#ff7a5c' : tankGrad;
  ctx.beginPath(); ctx.roundRect(W / 2 - 172, H - 46, 344 * tankRatio, 14, 7); ctx.fill();

  // Controls hint, one quiet line above the tank.
  ctx.textAlign = 'center';
  ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(8,24,30,0.55)';
  const hint = '←→↑↓ / mouse steer · SPACE spray · SHIFT boost · skim canal to refill · P pause · M mute';
  const hw = ctx.measureText(hint).width + 26;
  ctx.beginPath(); ctx.roundRect(W / 2 - hw / 2, H - 106, hw, 24, 8); ctx.fill();
  ctx.fillStyle = '#e8f3ee';
  ctx.fillText(hint, W / 2, H - 89);

  // Toast under the pips.
  if (G.toastT > 0 && G.toast) {
    ctx.font = '700 16px "Segoe UI", system-ui, sans-serif';
    const tw = ctx.measureText(G.toast).width + 34;
    ctx.globalAlpha = clamp(G.toastT, 0, 1);
    panel(W / 2 - tw / 2, 88, tw, 34, 9);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(G.toast, W / 2, 110);
    ctx.globalAlpha = 1;
  }
  if (G.paused) {
    ctx.fillStyle = 'rgba(6,18,24,0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 44px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('PAUSED', W / 2, H / 2);
    ctx.font = '600 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Press P to keep flying', W / 2, H / 2 + 34);
  }
}

// ---- between sorties: summary and the six refits ---------------------------
const shopRows = [];
function drawShop() {
  const s = G.summary;
  ctx.fillStyle = 'rgba(6,18,24,0.42)';
  ctx.fillRect(0, 0, W, H);
  const pw = Math.min(620, W - 48), ph = Math.min(560, H - 40);
  const px = W / 2 - pw / 2, py = H / 2 - ph / 2;
  panel(px, py, pw, ph, 18);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = '800 30px "Segoe UI", system-ui, sans-serif';
  const headline = G.mode === 'done' ? 'THE DELTA IS GREEN'
    : s.perfect ? 'PERFECT SORTIE' : s.reason === 'hull' ? 'DOWN IN THE PADDIES'
    : s.reason === 'light' ? 'THE LIGHT WENT' : 'SORTIE COMPLETE';
  ctx.fillText(headline, W / 2, py + 46);
  ctx.fillStyle = '#e8f3ee';
  ctx.font = '600 16px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`${s.name} — ${s.fields}/12 paddies green`, W / 2, py + 74);
  ctx.fillStyle = '#9fd8c8';
  ctx.font = '600 14px "Segoe UI", system-ui, sans-serif';
  const bonusLine = [
    s.bonus ? `perfect bonus +${s.bonus}` : null,
    `hull bonus +${s.hullBonus}`,
    `${G.coins} coins in hand`,
  ].filter(Boolean).join(' · ');
  ctx.fillText(bonusLine, W / 2, py + 98);
  if (G.mode === 'done') {
    ctx.fillStyle = '#e8f3ee';
    ctx.font = '600 17px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`All 18 sorties flown. ${save.fieldsTotal} of ${TOTAL_PADDIES} paddies turned green.`, W / 2, py + 150);
    ctx.fillText('Press R on the strip, or reload, to fly the campaign again.', W / 2, py + 180);
    return;
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd23e';
  ctx.font = '800 15px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('REFITS — press 1–6 or click', px + 30, py + 132);
  shopRows.length = 0;
  REFITS.forEach((refit, i) => {
    const tier = save.tiers[refit.id];
    const ry = py + 148 + i * 52;
    shopRows.push({ x: px + 22, y: ry - 6, w: pw - 44, h: 46, i });
    ctx.beginPath();
    ctx.roundRect(px + 22, ry - 6, pw - 44, 46, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,62,0.25)';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`${i + 1}. ${refit.name}`, px + 38, ry + 15);
    ctx.fillStyle = '#9fd8c8';
    ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(refit.blurb, px + 38, ry + 34);
    // Tier pips.
    for (let t = 0; t < 4; t++) {
      ctx.beginPath();
      ctx.arc(px + pw - 196 + t * 22, ry + 17, 7, 0, 6.29);
      ctx.fillStyle = t <= tier ? '#54e07a' : 'rgba(255,255,255,0.2)';
      ctx.fill();
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = tier >= 3 ? '#7fa8a0' : (G.coins >= refit.costs[tier] ? '#ffd23e' : '#ff9a7a');
    ctx.font = '800 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(tier >= 3 ? 'MAX' : `${refit.costs[tier]} coins`, px + pw - 38, ry + 22);
    ctx.textAlign = 'left';
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e8f3ee';
  ctx.font = '700 16px "Segoe UI", system-ui, sans-serif';
  const next = SORTIES[Math.min(G.sortieIndex + 1, SORTIES.length - 1)];
  ctx.fillText(`ENTER — fly sortie ${Math.min(G.sortieIndex + 2, 18)}/18: ${next.name}`, W / 2, py + ph - 22);
}
function shopClick(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const x = (clientX - rect.left) * (W / rect.width);
  const y = (clientY - rect.top) * (H / rect.height);
  for (const row of shopRows) {
    if (x >= row.x && x <= row.x + row.w && y >= row.y && y <= row.y + row.h) buyRefit(row.i);
  }
}

// ---- frame loop --------------------------------------------------------------
function render() {
  const sky = SKIES[SORTIES[G.sortieIndex].sky];
  ctx.save();
  if (G.shake > 0) {
    ctx.translate((Math.random() - 0.5) * G.shake * 16, (Math.random() - 0.5) * G.shake * 12);
  }
  drawSky(sky);
  drawGround(sky);
  drawTargetRings();
  drawFlocks();
  drawPlane();
  ctx.restore();
  drawHUD();
  if (G.mode === 'shop' || G.mode === 'done') drawShop();
}

let lastTs = performance.now();
function frame(ts) {
  const dt = clamp((ts - lastTs) / 1000, 0, 0.05);
  lastTs = ts;
  update(dt);
  render();
  requestAnimationFrame(frame);
}

// ---- screenshot staging + play-test hooks ------------------------------------
// ?shot=spray|canal|shop|storm places the plane in a real game state so
// screenshots are honest renders of the game's own code.
function stageShot(name) {
  if (name === 'cover') {
    startSortie(0);
    const t = G.targets[1];
    G.z = (t.seg - 9) * SEG_LEN;
    G.x = t.lane - 0.35; G.alt = 29;
    G.targets[0].done = true; G.targets[0].coverage = 1;
    G.fieldsDone = 1; G.combo = 1;
    mouse.active = false;
  } else if (name === 'spray') {
    startSortie(2);
    const t = G.targets[2];
    G.z = (t.seg - 4) * SEG_LEN;
    G.x = t.lane; G.alt = 24; G.tank = G.numbers.tankMax;
    t.coverage = 0.45;
    keys.add(' ');
    mouse.active = false;
  } else if (name === 'canal') {
    startSortie(5);
    G.z = 118 * SEG_LEN;
    G.x = currentSegment().canal; G.alt = 15;
    G.tank = G.numbers.tankMax * 0.3;
    G.fieldsDone = 5;
    G.targets.slice(0, 5).forEach((t) => { t.done = true; t.coverage = 1; });
    mouse.active = false;
  } else if (name === 'shop') {
    startSortie(6);
    G.z = 150 * SEG_LEN; G.alt = 34; G.x = 0.3;
    G.fieldsDone = 12; G.hull = 86; G.coins = 640; save.coins = 640;
    G.targets.forEach((t) => { t.done = true; t.coverage = 1; });
    endSortie('strip');
  } else if (name === 'storm') {
    startSortie(17);
    const t = G.targets[7];
    G.z = (t.seg - 6) * SEG_LEN;
    G.x = t.lane + 0.25; G.alt = 31;
    G.fieldsDone = 7; G.combo = 5;
    G.targets.slice(0, 7).forEach((tt) => { tt.done = true; tt.coverage = 1; });
    t.coverage = 0.3;
    keys.add(' ');
    mouse.active = false;
  }
  G.toastT = 0;
}
window.__sower = {
  state: G,
  startSortie,
  stageShot,
  buyRefit,
  version: 'mekong-sower-1',
};

startSortie(0);
const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) stageShot(shotParam);
requestAnimationFrame(frame);
