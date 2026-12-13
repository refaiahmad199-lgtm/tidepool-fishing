'use strict';
/* Tidepool Fishing — a one-day fishing game.
   Cast from the pier, hook what swims below, fight it in without snapping the
   line, sell every catch into the day log, spend coins on bait / line / rod,
   and hit the coin quota before the sun goes down. Pure canvas, no assets. */

var W = 1280, H = 480, SCENE_W = 936, PANEL_X = 936;
var SURFACE = 152, FLOOR = 448;
var QUOTA = 350, DAY_SECONDS = 150;

/* ---------- seeded rng (deterministic screenshot mode + fair spawns) ---- */
var params = new URLSearchParams(location.search);
var shotMode = params.get('shot');
var seed = parseInt(params.get('seed') || '7', 10) || 7;
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
var rng = mulberry32(seed * 2654435761 % 4294967296);
function rand(a, b) { return a + rng() * (b - a); }
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }

/* ---------- species: shape, home depth, temper, price ------------------ */
var SPECIES = [
  { id: 'sunfish', name: 'Sunfish',     shape: 'round',   depth: [178, 238], speed: 26, strength: 0.55,
    kg: [0.3, 0.9],  price: 26,  weight: 30, body: '#f2a541', belly: '#ffe3ae', fin: '#d97b2f', pattern: 'bands' },
  { id: 'perch',   name: 'Perch',       shape: 'perch',   depth: [205, 300], speed: 38, strength: 0.8,
    kg: [0.5, 1.6],  price: 34,  weight: 26, body: '#7fae4c', belly: '#eef3c8', fin: '#e0643c', pattern: 'stripes' },
  { id: 'trout',   name: 'Rainbow Trout', shape: 'sleek', depth: [225, 330], speed: 62, strength: 1.15,
    kg: [0.8, 2.6],  price: 46,  weight: 20, body: '#5f8fa8', belly: '#f4e8d8', fin: '#c65b7c', pattern: 'spots' },
  { id: 'bass',    name: 'Largemouth Bass', shape: 'bass', depth: [280, 395], speed: 44, strength: 1.7,
    kg: [1.6, 4.8],  price: 52,  weight: 14, body: '#4e7d46', belly: '#e8ecc9', fin: '#38592f', pattern: 'lateral' },
  { id: 'catfish', name: 'Catfish',     shape: 'cat',     depth: [368, 428], speed: 20, strength: 2.1,
    kg: [2.5, 7.5],  price: 44,  weight: 7,  body: '#5b5f7a', belly: '#c9cbd8', fin: '#42465e', pattern: 'plain' },
  { id: 'koi',     name: 'Golden Koi',  shape: 'koi',     depth: [300, 410], speed: 34, strength: 2.5,
    kg: [2.0, 5.5],  price: 95,  weight: 3,  body: '#f6b73c', belly: '#fff3d6', fin: '#e8892b', pattern: 'koi' }
];
function pickSpecies() {
  var total = 0, i;
  for (i = 0; i < SPECIES.length; i++) total += SPECIES[i].weight;
  var r = rng() * total;
  for (i = 0; i < SPECIES.length; i++) { r -= SPECIES[i].weight; if (r <= 0) return SPECIES[i]; }
  return SPECIES[0];
}

/* ---------- shop -------------------------------------------------------- */
var SHOP = [
  { id: 'bait', name: 'Shiny Bait',  desc: 'fish notice you sooner, rarer bites',
    prices: [40, 90, 170], max: 3 },
  { id: 'line', name: 'Braided Line', desc: 'tension limit up, fewer snaps',
    prices: [50, 110, 200], max: 3 },
  { id: 'rod',  name: 'Carbon Rod',  desc: 'casts farther, reels faster',
    prices: [60, 130, 230], max: 3 }
];

/* ---------- game state --------------------------------------------------- */
var cv = document.getElementById('game');
var ctx = cv.getContext('2d');

var G = null;
function newGame() {
  G = {
    state: 'aim',            // aim charge cast wait bite fight caught over
    t: 0, timeLeft: DAY_SECONDS, coins: 0, casts: 0, caught: 0, snapped: 0,
    log: [], levels: { bait: 0, line: 0, rod: 0 },
    aimX: 620, power: 0, powerDir: 1, holding: false,
    bobber: null, hookFish: null, biteTimer: 0, nibble: 0,
    fight: null, catchCard: null, message: '', messageT: 0,
    fishes: [], particles: [], ripples: [], won: false, shopFlash: -1
  };
  for (var i = 0; i < 9; i++) G.fishes.push(spawnFish(true));
}
function spawnFish(anywhere) {
  var sp = pickSpecies();
  var dir = rng() < 0.5 ? -1 : 1;
  var kg = rand(sp.kg[0], sp.kg[1]);
  return {
    sp: sp, kg: kg,
    x: anywhere ? rand(280, 900) : (dir > 0 ? 250 : 920),
    y: rand(sp.depth[0], sp.depth[1]),
    dir: dir, phase: rand(0, 6.28), dart: 0, dartT: rand(1, 4),
    len: 34 + kg * 13, interested: 0
  };
}
function say(msg, secs) { G.message = msg; G.messageT = secs || 2.4; }

/* ---------- tiny WebAudio bleeps (optional, created on first input) ----- */
var AC = null;
function beep(freq, dur, type, gain, slide) {
  try {
    if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    var o = AC.createOscillator(), g = AC.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, AC.currentTime + dur);
    g.gain.setValueAtTime(gain || 0.06, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
    o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
  } catch (e) { /* silence is fine */ }
}
function splashSound(big) { beep(big ? 320 : 520, 0.18, 'triangle', 0.05, 90); }

/* ---------- input -------------------------------------------------------- */
var keys = {};
function canvasPos(e) {
  var r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
cv.addEventListener('mousemove', function (e) {
  var p = canvasPos(e);
  if (p.x < SCENE_W) G.aimX = clamp(p.x, 300, 905);
});
cv.addEventListener('mousedown', function (e) {
  var p = canvasPos(e);
  if (p.x >= PANEL_X) { clickShop(p.x, p.y); return; }
  pressDown();
});
window.addEventListener('mouseup', function () { pressUp(); });
window.addEventListener('keydown', function (e) {
  if (e.repeat) return;
  keys[e.key] = true;
  if (e.key === ' ') { e.preventDefault(); pressDown(); }
  if (e.key === '1') buy(0);
  if (e.key === '2') buy(1);
  if (e.key === '3') buy(2);
  if (e.key === 'r' || e.key === 'R') { newGame(); say('A new day on the pier. Quota: ' + QUOTA + ' coins before sunset!'); }
});
window.addEventListener('keyup', function (e) {
  keys[e.key] = false;
  if (e.key === ' ') pressUp();
});

function pressDown() {
  if (!G || shotMode) return;
  G.holding = true;
  if (G.state === 'aim') { G.state = 'charge'; G.power = 0; G.powerDir = 1; }
  else if (G.state === 'bite') hookIt();
  else if (G.state === 'caught') dismissCard();
}
function pressUp() {
  if (!G || shotMode) return;
  G.holding = false;
  if (G.state === 'charge') castNow();
}
function clickShop(x, y) {
  for (var i = 0; i < SHOP.length; i++) {
    var r = shopRowRect(i);
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { buy(i); return; }
  }
}
function buy(i) {
  if (!G || G.state === 'over') return;
  var item = SHOP[i], lvl = G.levels[item.id];
  if (lvl >= item.max) { say(item.name + ' is already top tier.'); return; }
  var price = item.prices[lvl];
  if (G.coins < price) { say('Need ' + price + ' coins for ' + item.name + ' — keep fishing!'); beep(180, 0.15, 'square', 0.04); return; }
  G.coins -= price; G.levels[item.id]++; G.shopFlash = i;
  say(item.name + ' upgraded to Lv ' + G.levels[item.id] + '!');
  beep(880, 0.12, 'triangle', 0.06, 1320);
}

/* ---------- core actions ------------------------------------------------- */
function rodTip() {
  var bend = 0;
  if (G.state === 'fight' && G.fight) bend = G.fight.tension / 100 * 46;
  if (G.state === 'charge') bend = -G.power * 0.22;
  return { x: 238 + bend * 0.55, y: 54 + bend };
}
function castNow() {
  var reach = 330 + G.levels.rod * 60;
  var targetX = clamp(240 + (G.aimX - 240) * (0.35 + 0.65 * G.power / 100) + reach * 0.12 * G.power / 100, 300, 912);
  var tip = rodTip();
  G.bobber = { x: tip.x, y: tip.y, tx: targetX, t: 0, dur: 0.55 + G.power / 160, landed: false, sink: 0 };
  G.state = 'cast'; G.casts++;
  beep(500, 0.22, 'sine', 0.035, 980);
}
function hookIt() {
  var f = G.hookFish;
  if (!f) return;
  G.state = 'fight';
  G.fight = {
    fish: f, dist: clamp(f.x - 205, 180, 720), tension: 34,
    surgeT: rand(1.2, 2.2), surging: 0, warn: 0, reelClick: 0
  };
  f.hooked = true;
  splashAt(f.x, SURFACE, 16);
  splashSound(true);
  say('Hooked a ' + f.sp.name + '! Hold to reel — ease off when it surges!', 3);
}
function landFish() {
  var f = G.fight.fish;
  var value = Math.round(f.kg * f.sp.price * rand(0.92, 1.12));
  G.coins += value; G.caught++;
  G.log.unshift({ name: f.sp.name, kg: f.kg, value: value, sp: f.sp });
  if (G.log.length > 7) G.log.pop();
  G.catchCard = { fish: f, value: value, t: 0 };
  G.state = 'caught'; G.fight = null; G.bobber = null; G.hookFish = null;
  removeFish(f); G.fishes.push(spawnFish(false));
  beep(1046, 0.14, 'triangle', 0.07); setTimeout(function () { beep(1568, 0.2, 'triangle', 0.07); }, 110);
  if (G.coins >= QUOTA && !G.won) { G.won = true; }
}
function loseFish(why) {
  var f = G.fight ? G.fight.fish : G.hookFish;
  if (f) { f.hooked = false; f.x = clamp(f.x + 160, 300, 915); }
  if (why === 'snap') { G.snapped++; say('SNAP! The line gave out. A stronger line would hold that one.', 3); beep(1400, 0.1, 'square', 0.05, 300); }
  else say('It shook the hook and slipped away...', 2.6);
  G.fight = null; G.bobber = null; G.hookFish = null; G.state = 'aim';
}
function dismissCard() {
  G.catchCard = null;
  if (G.won) { G.state = 'over'; return; }
  G.state = 'aim';
  say(G.coins >= QUOTA ? 'Quota smashed!' : 'Cast again — ' + (QUOTA - G.coins) + ' coins to quota.');
}
function removeFish(f) {
  var i = G.fishes.indexOf(f);
  if (i >= 0) G.fishes.splice(i, 1);
}
function splashAt(x, y, n) {
  for (var i = 0; i < n; i++) {
    G.particles.push({ x: x + rand(-8, 8), y: y, vx: rand(-70, 70), vy: rand(-190, -60),
      life: rand(0.35, 0.8), r: rand(1.5, 3.6) });
  }
  G.ripples.push({ x: x, y: y + 3, r: 6, life: 1 });
}

/* ---------- update ------------------------------------------------------- */
function update(dt) {
  G.t += dt;
  if (G.messageT > 0) G.messageT -= dt;
  if (G.shopFlash >= 0) G.shopFlash -= dt * 0.7;
  if (G.state !== 'over' && !shotMode) {
    G.timeLeft -= dt;
    if (G.timeLeft <= 0) {
      G.timeLeft = 0; G.state = 'over';
      say(G.coins >= QUOTA ? 'Sunset — and the quota is yours!' : 'Sunset. The quota slipped away today.');
    }
  }
  if (keys['ArrowLeft']) G.aimX = clamp(G.aimX - 340 * dt, 300, 905);
  if (keys['ArrowRight']) G.aimX = clamp(G.aimX + 340 * dt, 300, 905);

  updateFishes(dt);

  if (G.state === 'charge') {
    G.power += G.powerDir * dt * 115;
    if (G.power >= 100) { G.power = 100; G.powerDir = -1; }
    if (G.power <= 0) { G.power = 0; G.powerDir = 1; }
  } else if (G.state === 'cast' && G.bobber) {
    var b = G.bobber;
    b.t += dt / b.dur;
    var tip = rodTip();
    var k = Math.min(b.t, 1);
    b.x = lerp(tip.x, b.tx, k);
    b.y = lerp(tip.y, SURFACE + 2, k) - Math.sin(k * Math.PI) * (95 + G.power * 0.55);
    if (b.t >= 1 && !b.landed) {
      b.landed = true; b.y = SURFACE + 2;
      splashAt(b.x, SURFACE, 10); splashSound(false);
      G.state = 'wait'; G.nibble = rand(1.6, 4.2) / (1 + G.levels.bait * 0.45);
    }
  } else if (G.state === 'wait' && G.bobber) {
    G.bobber.sink = Math.max(0, G.bobber.sink - dt * 6);
    var near = nearestFish(G.bobber.x);
    if (near) {
      near.interested = 1;
      var attract = 150 + G.levels.bait * 55;
      if (Math.abs(near.x - G.bobber.x) < attract) {
        G.nibble -= dt * (1.6 - Math.abs(near.x - G.bobber.x) / attract);
        if (G.nibble < 0.55 && rng() < dt * 2.2) { G.bobber.sink = 5; G.ripples.push({ x: G.bobber.x, y: SURFACE + 3, r: 4, life: 0.7 }); }
        if (G.nibble <= 0) {
          G.hookFish = near; G.state = 'bite'; G.biteTimer = 0.95;
          G.bobber.sink = 13; splashAt(G.bobber.x, SURFACE, 7);
          beep(1568, 0.12, 'square', 0.05);
        }
      }
    }
  } else if (G.state === 'bite') {
    G.biteTimer -= dt;
    if (G.bobber) G.bobber.sink = 13 + Math.sin(G.t * 26) * 3;
    if (G.biteTimer <= 0) {
      say('Too slow — it spat the bait out. Press the instant you see !', 2.6);
      G.hookFish = null; G.bobber = null; G.state = 'aim';
    }
  } else if (G.state === 'fight' && G.fight) {
    updateFight(dt);
  } else if (G.state === 'caught' && G.catchCard) {
    G.catchCard.t += dt;
  }

  for (var i = G.particles.length - 1; i >= 0; i--) {
    var p = G.particles[i];
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 620 * dt;
    if (p.life <= 0 || p.y > SURFACE + 6) G.particles.splice(i, 1);
  }
  for (var j = G.ripples.length - 1; j >= 0; j--) {
    var r = G.ripples[j];
    r.life -= dt * 0.9; r.r += dt * 46;
    if (r.life <= 0) G.ripples.splice(j, 1);
  }
}
function nearestFish(x) {
  var best = null, bd = 1e9;
  for (var i = 0; i < G.fishes.length; i++) {
    var f = G.fishes[i];
    if (f.hooked) continue;
    var d = Math.abs(f.x - x) + Math.abs(f.y - 240) * 0.35;
    if (d < bd) { bd = d; best = f; }
  }
  return best;
}
function updateFishes(dt) {
  for (var i = 0; i < G.fishes.length; i++) {
    var f = G.fishes[i];
    f.phase += dt * (2.2 + f.sp.speed * 0.045);
    if (f.hooked) continue;
    f.dartT -= dt;
    if (f.dartT <= 0) { f.dart = (f.sp.id === 'trout' || f.sp.id === 'bass') ? rand(0.5, 1) : rand(0, 0.3); f.dartT = rand(1.4, 4.5); }
    f.dart = Math.max(0, f.dart - dt * 1.4);
    var sp = f.sp.speed * (1 + f.dart * 2.4);
    if (G.state === 'wait' && G.bobber && f.interested > 0) {
      var dx = G.bobber.x - f.x;
      if (Math.abs(dx) > 26) { f.dir = dx > 0 ? 1 : -1; f.x += f.dir * sp * 0.85 * dt; }
      f.y += clamp((SURFACE + 46) - f.y, -30 * dt, 30 * dt);
    } else {
      f.x += f.dir * sp * dt;
      var homeY = (f.sp.depth[0] + f.sp.depth[1]) / 2 + Math.sin(f.phase * 0.35 + f.x * 0.004) * (f.sp.depth[1] - f.sp.depth[0]) * 0.32;
      f.y += clamp(homeY - f.y, -22 * dt, 22 * dt);
    }
    f.interested = Math.max(0, f.interested - dt * 0.5);
    if (f.x < 262) { f.x = 262; f.dir = 1; }
    if (f.x > 918) { f.x = 918; f.dir = -1; }
    f.y = clamp(f.y, SURFACE + 26, FLOOR - 14);
  }
}
function updateFight(dt) {
  var ft = G.fight, f = ft.fish;
  var limit = 100 + G.levels.line * 16;
  ft.surgeT -= dt;
  if (ft.surgeT <= 0 && ft.surging <= 0 && ft.warn <= 0) ft.warn = 0.55;
  if (ft.warn > 0) {
    ft.warn -= dt;
    if (ft.warn <= 0) { ft.surging = rand(0.7, 1.25); ft.surgeT = rand(1.5, 2.8) / f.sp.strength; }
  }
  var surge = ft.surging > 0;
  if (surge) ft.surging -= dt;
  var reelSpeed = 118 + G.levels.rod * 26;
  if (G.holding) {
    ft.dist -= reelSpeed * dt * (surge ? 0.25 : 1);
    ft.tension += dt * (surge ? 62 : 26) * f.sp.strength * (0.7 + f.kg * 0.12);
    ft.reelClick -= dt;
    if (ft.reelClick <= 0) { ft.reelClick = 0.09; beep(2400, 0.02, 'square', 0.012); }
  } else {
    ft.tension -= dt * 46;
  }
  if (surge) {
    ft.dist += dt * 92 * f.sp.strength;
    ft.tension += dt * 13 * f.sp.strength;
  } else if (!G.holding) {
    ft.dist += dt * 16 * f.sp.strength;
  }
  ft.tension = clamp(ft.tension, 4, limit + 30);
  f.x = 205 + ft.dist;
  f.y = clamp(lerp(f.y, SURFACE + 34 + Math.sin(G.t * 7) * 12, dt * 2.2), SURFACE + 18, FLOOR - 20);
  f.dir = 1;
  if (rng() < dt * (surge ? 14 : 5)) splashAt(f.x - f.len * 0.3, SURFACE, 3);
  if (ft.tension >= limit) { loseFish('snap'); return; }
  if (ft.dist > 745) { loseFish('escape'); return; }
  if (ft.dist <= 66) landFish();
}

/* ---------- drawing helpers ---------------------------------------------- */
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align, weight) {
  ctx.font = (weight || 'bold') + ' ' + size + 'px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function dayFrac() { return clamp(1 - G.timeLeft / DAY_SECONDS, 0, 1); }

/* ---------- scene -------------------------------------------------------- */
function drawSky() {
  var f = dayFrac();
  var g = ctx.createLinearGradient(0, 0, 0, SURFACE);
  g.addColorStop(0, f > 0.75 ? '#3a4a7d' : '#7ec8e8');
  g.addColorStop(0.62, f > 0.75 ? '#c96f5a' : '#bfe6f2');
  g.addColorStop(1, f > 0.75 ? '#f2a65a' : '#fdf3d0');
  ctx.fillStyle = g; ctx.fillRect(0, 0, SCENE_W, SURFACE);
  var sunX = lerp(120, 850, f), sunY = 118 - Math.sin(f * Math.PI) * 82;
  var sg = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 74);
  sg.addColorStop(0, 'rgba(255,236,170,0.95)');
  sg.addColorStop(0.35, 'rgba(255,205,110,0.55)');
  sg.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sunX, sunY, 74, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#fff2c4'; ctx.beginPath(); ctx.arc(sunX, sunY, 21, 0, 6.29); ctx.fill();
  // clouds
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  cloud(210 + Math.sin(G.t * 0.05) * 8, 42, 1); cloud(560, 30, 0.75); cloud(800, 58, 0.9);
  // distant hills + lighthouse
  ctx.fillStyle = 'rgba(70,110,130,0.55)';
  ctx.beginPath(); ctx.moveTo(0, SURFACE);
  ctx.quadraticCurveTo(180, 92, 360, SURFACE); ctx.quadraticCurveTo(560, 104, 740, SURFACE);
  ctx.quadraticCurveTo(850, 112, SCENE_W, SURFACE); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5d7d8c';
  ctx.beginPath(); ctx.moveTo(858, SURFACE); ctx.lineTo(884, 116); ctx.lineTo(926, 116); ctx.lineTo(SCENE_W, SURFACE); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f4f1e6'; ctx.fillRect(893, 66, 17, 52);
  ctx.fillStyle = '#d9534f'; ctx.fillRect(893, 78, 17, 11); ctx.fillRect(893, 98, 17, 11);
  ctx.fillStyle = '#33414e'; ctx.beginPath(); ctx.moveTo(890, 66); ctx.lineTo(901, 54); ctx.lineTo(913, 66); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffe9a3'; ctx.fillRect(897, 58, 9, 8);
}
function cloud(x, y, s) {
  ctx.beginPath();
  ctx.arc(x, y, 17 * s, 0, 6.29); ctx.arc(x + 22 * s, y + 3 * s, 13 * s, 0, 6.29);
  ctx.arc(x - 22 * s, y + 4 * s, 12 * s, 0, 6.29); ctx.arc(x + 4 * s, y - 8 * s, 13 * s, 0, 6.29);
  ctx.fill();
}
function drawWater() {
  var g = ctx.createLinearGradient(0, SURFACE, 0, H);
  g.addColorStop(0, '#2e9db8'); g.addColorStop(0.35, '#1d7d9e');
  g.addColorStop(0.75, '#12597e'); g.addColorStop(1, '#0b3d63');
  ctx.fillStyle = g; ctx.fillRect(0, SURFACE, SCENE_W, H - SURFACE);
  // sun rays
  ctx.save(); ctx.globalAlpha = 0.10; ctx.fillStyle = '#fff6cf';
  for (var i = 0; i < 6; i++) {
    var rx = 300 + i * 115 + Math.sin(G.t * 0.4 + i) * 14;
    ctx.beginPath(); ctx.moveTo(rx, SURFACE); ctx.lineTo(rx + 34, SURFACE);
    ctx.lineTo(rx - 46, FLOOR); ctx.lineTo(rx - 96, FLOOR); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // sandy floor, rocks, weed
  ctx.fillStyle = '#c9b183';
  ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(0, FLOOR + 8);
  for (var x = 0; x <= SCENE_W; x += 60) ctx.lineTo(x, FLOOR + Math.sin(x * 0.02) * 5);
  ctx.lineTo(SCENE_W, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(90,110,120,0.9)';
  rock(330, FLOOR + 4, 46); rock(660, FLOOR + 8, 60); rock(880, FLOOR + 2, 40); rock(120, FLOOR + 10, 54);
  for (var wI = 0; wI < 14; wI++) weed(268 + wI * 50 + (wI % 3) * 12, FLOOR + 6, 34 + (wI * 37) % 44, wI);
  // bubbles
  ctx.fillStyle = 'rgba(220,245,255,0.5)';
  for (var bI = 0; bI < 22; bI++) {
    var bx = 260 + (bI * 173) % 660, by = FLOOR - ((G.t * (14 + bI % 5 * 4) + bI * 61) % 270);
    ctx.beginPath(); ctx.arc(bx + Math.sin(G.t * 2 + bI) * 3, by, 1.6 + (bI % 3), 0, 6.29); ctx.fill();
  }
}
function rock(x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x - s / 2, y); ctx.quadraticCurveTo(x - s / 3, y - s * 0.55, x, y - s * 0.5);
  ctx.quadraticCurveTo(x + s / 3, y - s * 0.6, x + s / 2, y); ctx.closePath(); ctx.fill();
}
function weed(x, y, h, i) {
  ctx.strokeStyle = i % 2 ? '#2e8b6e' : '#3aa87c'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  for (var k = -1; k <= 1; k++) {
    ctx.beginPath(); ctx.moveTo(x + k * 6, y);
    ctx.quadraticCurveTo(x + k * 6 + Math.sin(G.t * 1.3 + i + k) * 7, y - h * 0.6,
      x + k * 9 + Math.sin(G.t * 1.3 + i * 2 + k) * 11, y - h);
    ctx.stroke();
  }
}
function drawSurface() {
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (var x = 0; x <= SCENE_W; x += 8) {
    var y = SURFACE + Math.sin(x * 0.045 + G.t * 2.4) * 2.2;
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,246,200,0.5)';
  for (var i = 0; i < 26; i++) {
    var sx = 250 + (i * 137 + Math.floor(G.t * 3) * 17) % 670;
    ctx.fillRect(sx, SURFACE + 4 + (i % 4) * 3, 9, 1.8);
  }
  for (var j = 0; j < G.ripples.length; j++) {
    var r = G.ripples[j];
    ctx.strokeStyle = 'rgba(255,255,255,' + (r.life * 0.65) + ')'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.24, 0, 0, 6.29); ctx.stroke();
  }
}
function drawPier() {
  // posts
  ctx.fillStyle = '#6b4a2e';
  ctx.fillRect(28, SURFACE - 4, 14, 190); ctx.fillRect(120, SURFACE - 4, 14, 215); ctx.fillRect(206, SURFACE - 4, 14, 180);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(28, SURFACE + 60, 14, 130); ctx.fillRect(120, SURFACE + 60, 14, 155); ctx.fillRect(206, SURFACE + 60, 14, 120);
  // deck planks
  for (var i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#9a6b40' : '#a97747';
    ctx.fillRect(i * 31, SURFACE - 14, 29, 13);
  }
  ctx.fillStyle = '#7c552f'; ctx.fillRect(0, SURFACE - 3, 248, 5);
  // bucket + crate
  ctx.fillStyle = '#c8543f'; ctx.beginPath();
  ctx.moveTo(36, SURFACE - 40); ctx.lineTo(66, SURFACE - 40); ctx.lineTo(62, SURFACE - 14); ctx.lineTo(40, SURFACE - 14); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8fd0e8'; ctx.fillRect(38, SURFACE - 40, 26, 5);
  ctx.strokeStyle = '#5d3d20'; ctx.lineWidth = 3; ctx.strokeRect(76, SURFACE - 42, 34, 28);
  ctx.fillStyle = '#b98a55'; ctx.fillRect(76, SURFACE - 42, 34, 28);
  ctx.strokeRect(76, SURFACE - 42, 34, 28);
  ctx.beginPath(); ctx.moveTo(76, SURFACE - 42); ctx.lineTo(110, SURFACE - 14);
  ctx.moveTo(110, SURFACE - 42); ctx.lineTo(76, SURFACE - 14); ctx.stroke();
}
function drawAngler() {
  var baseY = SURFACE - 14, x = 152;
  var lean = G.state === 'fight' ? -7 : (G.state === 'charge' ? -G.power * 0.08 : Math.sin(G.t * 1.4) * 1.5);
  ctx.save(); ctx.translate(x, baseY); ctx.rotate(lean * Math.PI / 180);
  // legs + boots
  ctx.strokeStyle = '#33506b'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(-9, -4); ctx.moveTo(2, -34); ctx.lineTo(13, -4); ctx.stroke();
  ctx.fillStyle = '#26313d'; ctx.fillRect(-17, -7, 15, 7); ctx.fillRect(7, -7, 16, 7);
  // jacket
  ctx.fillStyle = '#e8a13a';
  ctx.beginPath(); ctx.moveTo(-13, -34); ctx.quadraticCurveTo(-16, -66, -6, -76);
  ctx.lineTo(12, -76); ctx.quadraticCurveTo(18, -58, 14, -34); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c47f24'; ctx.fillRect(-13, -40, 28, 6);
  // head + hat
  ctx.fillStyle = '#f2c49b'; ctx.beginPath(); ctx.arc(3, -88, 12, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#3f6d4e'; ctx.beginPath(); ctx.ellipse(3, -97, 19, 5.5, 0, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(3, -97, 11, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#26313d'; ctx.beginPath(); ctx.arc(10, -88, 1.9, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#b5764a'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(9, -82, 4.5, 0.25, 2.2); ctx.stroke();
  // arms to rod grip
  ctx.strokeStyle = '#e8a13a'; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(8, -68); ctx.lineTo(30, -54); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4, -62); ctx.lineTo(24, -44); ctx.stroke();
  ctx.fillStyle = '#f2c49b';
  ctx.beginPath(); ctx.arc(31, -53, 4.6, 0, 6.29); ctx.arc(25, -43, 4.6, 0, 6.29); ctx.fill();
  ctx.restore();
  // rod (bends with tension / charge)
  var tip = rodTip();
  var gripX = x + 30, gripY = baseY - 52;
  var bend = (G.state === 'fight' && G.fight) ? G.fight.tension / 100 : 0;
  ctx.strokeStyle = '#4a3520'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(gripX - 16, gripY + 12);
  ctx.quadraticCurveTo(lerp(gripX, tip.x, 0.55), lerp(gripY, tip.y, 0.55) - 8 + bend * 26, tip.x, tip.y);
  ctx.stroke();
  ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(gripX, gripY);
  ctx.quadraticCurveTo(lerp(gripX, tip.x, 0.55), lerp(gripY, tip.y, 0.55) - 8 + bend * 26, tip.x, tip.y);
  ctx.stroke();
  // reel
  ctx.fillStyle = '#7d8a96'; ctx.beginPath(); ctx.arc(gripX + 2, gripY + 9, 7, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#46525e'; ctx.beginPath(); ctx.arc(gripX + 2, gripY + 9, 3, 0, 6.29); ctx.fill();
}
function drawLine() {
  var tip = rodTip(), end = null, taut = 0;
  if (G.bobber && (G.state === 'cast' || G.state === 'wait' || G.state === 'bite')) end = G.bobber;
  if (G.state === 'fight' && G.fight) {
    var f = G.fight.fish;
    end = { x: f.x - f.len * 0.42, y: f.y - 4 };
    taut = clamp(G.fight.tension / 100, 0, 1.15);
  }
  if (!end) return;
  var sag = (1 - Math.min(taut, 1)) * 42 + 3;
  var mx = (tip.x + end.x) / 2, my = (tip.y + end.y) / 2 + sag;
  ctx.strokeStyle = taut > 0.82 ? 'rgba(255,120,90,0.95)' : 'rgba(245,250,255,0.9)';
  ctx.lineWidth = taut > 0.5 ? 2.2 : 1.6;
  ctx.beginPath(); ctx.moveTo(tip.x, tip.y); ctx.quadraticCurveTo(mx, my, end.x, end.y); ctx.stroke();
  if (G.bobber && G.state !== 'fight') {
    var b = G.bobber, by = b.y + (b.sink || 0) + (G.state === 'wait' ? Math.sin(G.t * 2.6) * 2 : 0);
    ctx.fillStyle = '#e8e4da'; ctx.beginPath(); ctx.arc(b.x, by, 7, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#d9534f'; ctx.beginPath(); ctx.arc(b.x, by, 7, Math.PI, 0); ctx.fill();
    ctx.fillRect(b.x - 1.2, by - 15, 2.4, 9);
    ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(b.x, by - 16, 3, 0, 6.29); ctx.fill();
    if (G.state === 'wait' || G.state === 'bite') {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(b.x, by + 6); ctx.lineTo(b.x + Math.sin(G.t * 3) * 3, by + 34); ctx.stroke();
      ctx.fillStyle = '#ff9d5c'; ctx.beginPath(); ctx.arc(b.x + Math.sin(G.t * 3) * 3, by + 38, 3.4, 0, 6.29); ctx.fill();
    }
  }
  if (G.state === 'bite') {
    var bx = G.bobber.x, bob = Math.sin(G.t * 10) * 4;
    ctx.fillStyle = '#ffd94d'; ctx.strokeStyle = '#8a5a00'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(bx, SURFACE - 46 + bob, 17, 0, 6.29); ctx.fill(); ctx.stroke();
    text('!', bx, SURFACE - 45 + bob, 26, '#7a4d00', 'center');
  }
}

/* ---------- fish art ------------------------------------------------------ */
function drawFish(f, big) {
  var sp = f.sp, L = f.len * (big ? 2.5 : 1);
  var hRatio = { round: 0.62, perch: 0.46, sleek: 0.34, bass: 0.44, cat: 0.36, koi: 0.4 }[sp.shape];
  var Hh = L * hRatio;
  var wig = Math.sin(f.phase * 2.4) * 0.16;
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.scale(f.dir, 1);
  ctx.rotate(wig * 0.35);
  // tail
  ctx.fillStyle = sp.fin;
  ctx.beginPath();
  ctx.moveTo(-L * 0.42, 0);
  ctx.quadraticCurveTo(-L * 0.72, -Hh * 0.62 + wig * L * 0.22, -L * 0.78, -Hh * 0.72 + wig * L * 0.3);
  ctx.quadraticCurveTo(-L * 0.62, wig * L * 0.3, -L * 0.78, Hh * 0.72 + wig * L * 0.3);
  ctx.quadraticCurveTo(-L * 0.72, Hh * 0.62 + wig * L * 0.22, -L * 0.42, 0);
  ctx.fill();
  // body
  var g = ctx.createLinearGradient(0, -Hh / 2, 0, Hh / 2);
  g.addColorStop(0, sp.body); g.addColorStop(0.55, sp.body); g.addColorStop(1, sp.belly);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-L * 0.46, 0);
  ctx.quadraticCurveTo(-L * 0.2, -Hh * 0.58, L * 0.18, -Hh * 0.46);
  ctx.quadraticCurveTo(L * 0.46, -Hh * 0.3, L * 0.5, -Hh * 0.04);
  ctx.quadraticCurveTo(L * 0.46, Hh * 0.34, L * 0.14, Hh * 0.48);
  ctx.quadraticCurveTo(-L * 0.22, Hh * 0.56, -L * 0.46, 0);
  ctx.fill();
  // patterns (clipped to body)
  ctx.save(); ctx.clip();
  if (sp.pattern === 'stripes' || sp.pattern === 'bands') {
    ctx.fillStyle = 'rgba(40,60,30,0.4)';
    for (var i = 0; i < 5; i++) ctx.fillRect(-L * 0.34 + i * L * 0.15, -Hh / 2, L * 0.055, Hh);
  } else if (sp.pattern === 'spots') {
    ctx.fillStyle = 'rgba(230,110,150,0.55)'; ctx.fillRect(-L * 0.5, -Hh * 0.1, L, Hh * 0.2);
    ctx.fillStyle = 'rgba(30,50,60,0.55)';
    for (var s = 0; s < 16; s++) {
      ctx.beginPath();
      ctx.arc(-L * 0.4 + (s * 37 % 80) / 100 * L, -Hh * 0.34 + (s * 53 % 68) / 100 * Hh, L * 0.022, 0, 6.29);
      ctx.fill();
    }
  } else if (sp.pattern === 'lateral') {
    ctx.fillStyle = 'rgba(30,55,28,0.55)';
    ctx.beginPath(); ctx.ellipse(-L * 0.05, 0, L * 0.42, Hh * 0.13, 0, 0, 6.29); ctx.fill();
  } else if (sp.pattern === 'koi') {
    ctx.fillStyle = 'rgba(255,250,238,0.9)';
    ctx.beginPath(); ctx.ellipse(L * 0.16, -Hh * 0.12, L * 0.2, Hh * 0.34, 0.4, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-L * 0.24, Hh * 0.14, L * 0.16, Hh * 0.3, -0.3, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(217,84,47,0.85)';
    ctx.beginPath(); ctx.ellipse(-L * 0.02, -Hh * 0.2, L * 0.13, Hh * 0.26, 0.2, 0, 6.29); ctx.fill();
  }
  ctx.restore();
  // dorsal + pectoral fins
  ctx.fillStyle = sp.fin;
  ctx.beginPath();
  ctx.moveTo(-L * 0.22, -Hh * 0.42);
  ctx.quadraticCurveTo(0, -Hh * 0.85, L * 0.2, -Hh * 0.4);
  ctx.quadraticCurveTo(0, -Hh * 0.3, -L * 0.22, -Hh * 0.42);
  ctx.fill();
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.moveTo(L * 0.12, Hh * 0.18);
  ctx.quadraticCurveTo(-L * 0.04, Hh * 0.62 + wig * L * 0.1, -L * 0.16, Hh * 0.4);
  ctx.quadraticCurveTo(0, Hh * 0.16, L * 0.12, Hh * 0.18);
  ctx.fill();
  ctx.globalAlpha = 1;
  // gill + mouth + eye
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = Math.max(1.4, L * 0.02);
  ctx.beginPath(); ctx.arc(L * 0.26, 0, Hh * 0.4, -1.1, 1.1); ctx.stroke();
  if (sp.shape === 'bass') {
    ctx.beginPath(); ctx.moveTo(L * 0.5, Hh * 0.06); ctx.quadraticCurveTo(L * 0.34, Hh * 0.3, L * 0.2, Hh * 0.34); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(L * 0.47, Hh * 0.08, L * 0.045, 0.4, 2.4); ctx.stroke();
  }
  if (sp.shape === 'cat' || sp.shape === 'koi') {
    ctx.strokeStyle = sp.shape === 'cat' ? '#d8dae6' : '#fff3d6'; ctx.lineWidth = Math.max(1.3, L * 0.018);
    ctx.beginPath();
    ctx.moveTo(L * 0.46, Hh * 0.14); ctx.quadraticCurveTo(L * 0.66, Hh * 0.3, L * 0.78, Hh * 0.2);
    ctx.moveTo(L * 0.46, Hh * 0.2); ctx.quadraticCurveTo(L * 0.62, Hh * 0.44, L * 0.72, Hh * 0.44);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(L * 0.34, -Hh * 0.16, L * 0.055, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#18242e'; ctx.beginPath(); ctx.arc(L * 0.36, -Hh * 0.16, L * 0.03, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(L * 0.375, -Hh * 0.2, L * 0.011, 0, 6.29); ctx.fill();
  ctx.restore();
}

/* ---------- HUD + panel --------------------------------------------------- */
function drawPrompt() {
  var msg = '';
  if (G.state === 'aim') msg = 'Move mouse / ← → to aim — HOLD Space or mouse to charge your cast';
  else if (G.state === 'charge') msg = 'Release to cast!';
  else if (G.state === 'cast') msg = 'Nice arc...';
  else if (G.state === 'wait') msg = 'Wait for the bite... watch the bobber';
  else if (G.state === 'bite') msg = 'BITE! Press Space / click NOW to hook it!';
  else if (G.state === 'fight') msg = G.fight && G.fight.warn > 0 ? 'It is about to surge — ease off!'
    : 'HOLD Space / mouse to reel · release to ease the tension';
  else if (G.state === 'caught') msg = 'Press Space to keep fishing';
  ctx.fillStyle = 'rgba(8,28,42,0.72)'; rr(238, 12, 682, 34, 17); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1; rr(238, 12, 682, 34, 17); ctx.stroke();
  text(msg, 579, 29, 16.5, G.state === 'bite' ? '#ffd94d' : '#eaf6fb', 'center');
  if (G.messageT > 0 && G.message) {
    ctx.fillStyle = 'rgba(8,28,42,0.78)'; rr(258, H - 44, 642, 32, 16); ctx.fill();
    text(G.message, 579, H - 28, 15.5, '#ffe9b0', 'center');
  }
  // aim marker
  if (G.state === 'aim' || G.state === 'charge') {
    ctx.strokeStyle = 'rgba(255,217,77,0.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(G.aimX, SURFACE + 4, 20, 6, 0, 0, 6.29); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(G.aimX, SURFACE - 16); ctx.lineTo(G.aimX, SURFACE - 6); ctx.stroke();
  }
  // power meter
  if (G.state === 'charge' || (shotMode === 'cast')) {
    var px = 250, py = 96, pw = 300;
    ctx.fillStyle = 'rgba(8,28,42,0.75)'; rr(px - 8, py - 24, pw + 16, 52, 10); ctx.fill();
    text('CAST POWER', px, py - 11, 13, '#bfe3f2', 'left');
    ctx.fillStyle = '#274b5e'; rr(px, py, pw, 16, 8); ctx.fill();
    var pg = ctx.createLinearGradient(px, 0, px + pw, 0);
    pg.addColorStop(0, '#57c785'); pg.addColorStop(0.65, '#ffd94d'); pg.addColorStop(1, '#e85d4d');
    ctx.fillStyle = pg; rr(px, py, pw * G.power / 100, 16, 8); ctx.fill();
  }
  // tension meter
  if (G.state === 'fight' && G.fight) {
    var limit = 100 + G.levels.line * 16;
    var tx = 250, ty = 96, tw = 380;
    ctx.fillStyle = 'rgba(8,28,42,0.78)'; rr(tx - 8, ty - 26, tw + 16, 56, 10); ctx.fill();
    text('LINE TENSION — ' + G.fight.fish.sp.name + '  ' + G.fight.fish.kg.toFixed(1) + ' kg', tx, ty - 12, 13.5, '#bfe3f2', 'left');
    ctx.fillStyle = '#274b5e'; rr(tx, ty, tw, 17, 8); ctx.fill();
    var frac = clamp(G.fight.tension / limit, 0, 1);
    var tg = ctx.createLinearGradient(tx, 0, tx + tw, 0);
    tg.addColorStop(0, '#57c785'); tg.addColorStop(0.6, '#ffd94d'); tg.addColorStop(0.85, '#f08a3c'); tg.addColorStop(1, '#e83c2d');
    ctx.fillStyle = tg; rr(tx, ty, tw * frac, 17, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(tx + tw * 0.85, ty - 3, 2.5, 23);
    text('SNAP!', tx + tw + 2, ty + 8, 12, '#ff8a76', 'right');
    if (G.fight.warn > 0) text('⚠ SURGE INCOMING', tx + tw / 2, ty + 34, 15, '#ffd94d', 'center');
  }
}
function shopRowRect(i) { return { x: PANEL_X + 16, y: 322 + i * 47, w: 312, h: 42 }; }
function drawPanel() {
  var g = ctx.createLinearGradient(PANEL_X, 0, W, 0);
  g.addColorStop(0, '#14324a'); g.addColorStop(1, '#0d2438');
  ctx.fillStyle = g; ctx.fillRect(PANEL_X, 0, W - PANEL_X, H);
  ctx.fillStyle = '#e8a13a'; ctx.fillRect(PANEL_X, 0, 3, H);
  var cx = PANEL_X + 172;
  text('🎣 TIDEPOOL FISHING', cx, 24, 21, '#ffd94d', 'center');
  // coins + quota
  ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(PANEL_X + 34, 56, 11, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#b8860b'; ctx.beginPath(); ctx.arc(PANEL_X + 34, 56, 8, 0, 6.29); ctx.fill();
  text('¢', PANEL_X + 34, 57, 13, '#ffeeb0', 'center');
  text(G.coins + ' coins', PANEL_X + 54, 56, 19, '#ffffff', 'left');
  text('quota ' + QUOTA, W - 18, 56, 15, '#9fc6d8', 'right');
  ctx.fillStyle = '#274b5e'; rr(PANEL_X + 18, 72, 308, 13, 6); ctx.fill();
  var qf = clamp(G.coins / QUOTA, 0, 1);
  var qg = ctx.createLinearGradient(PANEL_X, 0, W, 0);
  qg.addColorStop(0, '#57c785'); qg.addColorStop(1, '#ffd94d');
  ctx.fillStyle = qg; if (qf > 0) { rr(PANEL_X + 18, 72, 308 * qf, 13, 6); ctx.fill(); }
  // sun timer
  var mins = Math.max(0, Math.ceil(G.timeLeft));
  text('☀ sunset in ' + Math.floor(mins / 60) + ':' + ('0' + (mins % 60)).slice(-2), PANEL_X + 18, 100, 14.5, '#f2c49b', 'left');
  text(G.caught + ' caught · ' + G.casts + ' casts', W - 18, 100, 14, '#9fc6d8', 'right');
  ctx.fillStyle = '#274b5e'; rr(PANEL_X + 18, 110, 308, 8, 4); ctx.fill();
  ctx.fillStyle = '#f2a65a'; rr(PANEL_X + 18, 110, 308 * clamp(G.timeLeft / DAY_SECONDS, 0, 1), 8, 4); ctx.fill();
  // catch log
  text("TODAY'S CATCH LOG", PANEL_X + 18, 136, 15, '#ffd94d', 'left');
  var total = 0, i;
  for (i = 0; i < G.log.length; i++) total += G.log[i].value;
  text('day total ¢' + total, W - 18, 136, 14.5, '#a8e6b0', 'right');
  if (G.log.length === 0) {
    text('Nothing yet — first cast is free luck.', PANEL_X + 18, 162, 14, '#7fa6ba', 'left', 'normal');
  }
  for (i = 0; i < Math.min(G.log.length, 5); i++) {
    var e = G.log[i], y = 160 + i * 27;
    ctx.fillStyle = i === 0 ? 'rgba(255,217,77,0.16)' : 'rgba(255,255,255,0.05)';
    rr(PANEL_X + 14, y - 12, 316, 24, 6); ctx.fill();
    var dot = e.sp ? e.sp.body : '#ccc';
    ctx.fillStyle = dot; ctx.beginPath(); ctx.ellipse(PANEL_X + 34, y, 10, 5.5, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.moveTo(PANEL_X + 25, y); ctx.lineTo(PANEL_X + 18, y - 5); ctx.lineTo(PANEL_X + 18, y + 5); ctx.closePath(); ctx.fill();
    text(e.name, PANEL_X + 52, y, 14.5, '#eaf6fb', 'left');
    text(e.kg.toFixed(1) + ' kg', PANEL_X + 218, y, 14, '#9fc6d8', 'right', 'normal');
    text('+¢' + e.value, W - 22, y, 15, '#ffd94d', 'right');
  }
  // shop
  text('PIER SHOP — click or press 1 · 2 · 3', PANEL_X + 18, 306, 14.5, '#ffd94d', 'left');
  for (i = 0; i < SHOP.length; i++) {
    var item = SHOP[i], lvl = G.levels[item.id], r = shopRowRect(i);
    var afford = lvl < item.max && G.coins >= item.prices[lvl];
    ctx.fillStyle = G.shopFlash === i ? 'rgba(87,199,133,0.35)' : (afford ? 'rgba(255,217,77,0.14)' : 'rgba(255,255,255,0.06)');
    rr(r.x, r.y, r.w, r.h, 9); ctx.fill();
    ctx.strokeStyle = afford ? 'rgba(255,217,77,0.7)' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.4; rr(r.x, r.y, r.w, r.h, 9); ctx.stroke();
    text((i + 1) + '  ' + item.name, r.x + 12, r.y + 14, 15, '#ffffff', 'left');
    text(item.desc, r.x + 12, r.y + 31, 11.5, '#9fc6d8', 'left', 'normal');
    for (var p = 0; p < item.max; p++) {
      ctx.fillStyle = p < lvl ? '#57c785' : 'rgba(255,255,255,0.2)';
      ctx.beginPath(); ctx.arc(r.x + 196 + p * 17, r.y + 14, 6, 0, 6.29); ctx.fill();
    }
    text(lvl >= item.max ? 'MAX' : '¢' + item.prices[lvl], r.x + r.w - 12, r.y + 15, 16,
      lvl >= item.max ? '#57c785' : (afford ? '#ffd94d' : '#7fa6ba'), 'right');
  }
  text('Space/mouse: cast · hook · reel   R: new day', cx, H - 12, 12.5, '#7fa6ba', 'center', 'normal');
}
function drawCatchCard() {
  if (G.state !== 'caught' || !G.catchCard) return;
  var c = G.catchCard, pop = clamp(c.t * 4, 0, 1);
  var w = 470 * pop, h = 218 * pop, x = 468 - w / 2, y = 238 - h / 2;
  ctx.fillStyle = 'rgba(6,24,38,0.55)'; ctx.fillRect(0, 0, SCENE_W, H);
  var g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#fdf6e0'); g.addColorStop(1, '#f3dfae');
  ctx.fillStyle = g; rr(x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 3; rr(x, y, w, h, 18); ctx.stroke();
  if (pop < 0.9) return;
  text('★ CATCH OF THE DAY ★', 468, y + 30, 17, '#8a5a00', 'center');
  var f = c.fish, keep = { x: f.x, y: f.y, dir: f.dir, len: f.len, phase: f.phase };
  f.x = 468; f.y = y + 108; f.dir = 1; f.len = 74;
  drawFish(f, true);
  f.x = keep.x; f.y = keep.y; f.dir = keep.dir; f.len = keep.len;
  text(f.sp.name + '  ·  ' + f.kg.toFixed(2) + ' kg', 468, y + 168, 21, '#33414e', 'center');
  text('sold for  +¢' + c.value + '   →   day total ¢' + G.coins + ' / ' + QUOTA, 468, y + 194, 16.5, '#2e7d46', 'center');
}
function drawOver() {
  if (G.state !== 'over') return;
  ctx.fillStyle = 'rgba(6,20,34,0.66)'; ctx.fillRect(0, 0, SCENE_W, H);
  var win = G.coins >= QUOTA;
  ctx.fillStyle = win ? '#fdf6e0' : '#e8eef4'; rr(268, 118, 400, 244, 20); ctx.fill();
  ctx.strokeStyle = win ? '#b8860b' : '#5d7d8c'; ctx.lineWidth = 3; rr(268, 118, 400, 244, 20); ctx.stroke();
  text(win ? '🌅 QUOTA SMASHED!' : '🌅 SUNSET', 468, 162, 30, win ? '#8a5a00' : '#33414e', 'center');
  text(win ? 'The pier shop owes YOU money now.' : 'The fish keep their secrets tonight.', 468, 196, 16, '#5d6b76', 'center', 'normal');
  text('¢' + G.coins + ' of ' + QUOTA + ' quota', 468, 234, 24, '#2e7d46', 'center');
  text(G.caught + ' fish landed · ' + G.casts + ' casts · ' + G.snapped + ' snapped lines', 468, 268, 15.5, '#33414e', 'center', 'normal');
  if (G.log.length) text('Best catch: ' + G.log[0].name + ' +' + '¢' + G.log[0].value, 468, 294, 15.5, '#33414e', 'center', 'normal');
  text('Press R for a new day', 468, 332, 17, '#8a5a00', 'center');
}
function draw() {
  ctx.clearRect(0, 0, W, H);
  drawSky();
  drawWater();
  var i;
  for (i = 0; i < G.fishes.length; i++) if (!G.fishes[i].hooked) drawFish(G.fishes[i], false);
  drawSurface();
  drawPier();
  drawAngler();
  drawLine();
  if (G.state === 'fight' && G.fight) drawFish(G.fight.fish, false);
  ctx.fillStyle = '#fff';
  for (i = 0; i < G.particles.length; i++) {
    var p = G.particles[i];
    ctx.globalAlpha = clamp(p.life * 1.6, 0, 0.9);
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  drawPrompt();
  drawPanel();
  drawCatchCard();
  drawOver();
}

/* ---------- deterministic screenshot scenes ------------------------------- */
function seedLog() {
  var mk = function (id, kg, value) {
    var sp = SPECIES.filter(function (s) { return s.id === id; })[0];
    return { name: sp.name, kg: kg, value: value, sp: sp };
  };
  G.log = [mk('bass', 3.42, 186), mk('trout', 1.87, 92), mk('perch', 1.12, 41), mk('sunfish', 0.64, 19)];
  G.coins = 338; G.caught = 4; G.casts = 7; G.timeLeft = 86;
}
function setupShot(kind) {
  newGame();
  seedLog();
  G.t = 12.4;
  var i;
  if (kind === 'cast') {
    G.state = 'cast'; G.power = 78; G.aimX = 760;
    var tip = rodTip();
    G.bobber = { x: 612, y: 82, tx: 760, t: 0.62, dur: 1, landed: false, sink: 0 };
    for (i = 0; i < 8; i++) G.particles.push({ x: 588 - i * 27, y: 88 + i * i * 0.4, vx: 0, vy: 0, life: 0.9 - i * 0.09, r: 2.6 });
    say('Golden hour — one good cast from quota!', 99);
  } else if (kind === 'fight') {
    var koi = G.fishes.filter(function (f) { return f.sp.id === 'koi'; })[0];
    if (!koi) { koi = spawnFish(true); koi.sp = SPECIES[5]; koi.kg = 4.6; koi.len = 34 + 4.6 * 13; G.fishes.push(koi); }
    koi.hooked = true; koi.x = 700; koi.y = SURFACE + 30; koi.dir = 1; koi.phase = 2.1;
    G.state = 'fight'; G.hookFish = koi;
    G.fight = { fish: koi, dist: 495, tension: 97, surgeT: 9, surging: 0.8, warn: 0, reelClick: 0 };
    G.levels.line = 1; G.holding = true; G.coins = 288;
    for (i = 0; i < 18; i++) G.particles.push({ x: 668 + rand(-26, 40), y: SURFACE - rand(0, 34), vx: 0, vy: 0, life: rand(0.4, 0.95), r: rand(1.8, 3.8) });
    G.ripples.push({ x: 690, y: SURFACE + 4, r: 34, life: 0.85 });
    G.ripples.push({ x: 690, y: SURFACE + 4, r: 58, life: 0.55 });
    say('The Golden Koi is on! Ease off before the line snaps!', 99);
  } else if (kind === 'log') {
    var bass = spawnFish(true);
    bass.sp = SPECIES[3]; bass.kg = 3.42; bass.len = 34 + 3.42 * 13; bass.phase = 1.2;
    G.state = 'caught';
    G.catchCard = { fish: bass, value: 186, t: 1 };
    say('Logged and sold — 12 coins from quota!', 99);
  } else if (kind === 'shop') {
    G.state = 'wait'; G.aimX = 640;
    G.bobber = { x: 640, y: SURFACE + 2, tx: 640, t: 1, dur: 1, landed: true, sink: 2 };
    G.levels = { bait: 1, line: 1, rod: 0 }; G.coins = 248;
    G.shopFlash = 2;
    G.ripples.push({ x: 640, y: SURFACE + 5, r: 26, life: 0.8 });
    say('Spend the day\'s coins: bait, line, or a carbon rod?', 99);
  }
  draw();
}

/* ---------- boot ---------------------------------------------------------- */
newGame();
if (shotMode) {
  setupShot(shotMode);
} else {
  say('One day, ' + QUOTA + ' coins of quota. The Golden Koi pays best — good luck!', 4);
  var last = performance.now();
  var frame = function (now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
