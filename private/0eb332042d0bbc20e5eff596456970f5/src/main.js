// DEADLINE — light cycle adversary arena. Three.js + bloom, everything procedural.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildArena, ARENA_HALF, SPAWNS, LAYOUT_DEFS } from './arena.js';
import { Bike } from './bike.js';
import { aiThink } from './ai.js';
import { Hud } from './hud.js';
import { Sfx } from './audio.js';
import { NetPlay } from './net.js';

const RIDER_DEFS = [
  { name: 'SYNTH', color: 0x46f2ff, isPlayer: true },
  { name: 'VEX', color: 0xb6ff3c },
  { name: 'NULL', color: 0xff3cd8 },
  { name: 'RAZR', color: 0xff9a2e },
];

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('gl');
const IS_MOBILE = /Mobi|Android/i.test(navigator.userAgent) || window.innerWidth < 900;
const DPR_CAP = IS_MOBILE ? 1.5 : 2;
const renderer = new THREE.WebGLRenderer({
  canvas, antialias: !IS_MOBILE, powerPreference: 'high-performance',
  alpha: false, stencil: false, depth: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.sortObjects = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03040a);

const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 1000);

// The composer renders into its own target; without samples the whole scene
// was drawn with no anti-aliasing, which read as a pixelated image no matter
// how high the pixel ratio went. Give both ping-pong targets 4× MSAA — they
// are sized by the composer itself, so the drawing-buffer ratio stays right.
const composer = new EffectComposer(renderer);
composer.renderTarget1.samples = IS_MOBILE ? 0 : 2;
composer.renderTarget2.samples = IS_MOBILE ? 0 : 2;
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  IS_MOBILE ? 0.32 : 0.40,
  0.35,
  0.52
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---------------------------------------------------------------- lighting
scene.add(new THREE.AmbientLight(0x5a7a98, 0.85));
const keyLight = new THREE.DirectionalLight(0xe8f6ff, 2.1);
keyLight.position.set(40, 110, 30);
scene.add(keyLight);
const fill = new THREE.DirectionalLight(0x2a4060, 0.55);
fill.position.set(-30, 40, -50);
scene.add(fill);

const rimA = new THREE.PointLight(0xff3cd8, 280, 220, 2);
rimA.position.set(-90, 18, -65);
scene.add(rimA);
const rimB = new THREE.PointLight(0x46f2ff, 280, 220, 2);
rimB.position.set(90, 18, 65);
scene.add(rimB);

// ---------------------------------------------------------------- world
const arena = buildArena(scene);
const bikes = RIDER_DEFS.map((def) => {
  const bike = new Bike(scene, def);
  bike.aiSide = bike.isPlayer ? 1 : (Math.random() < 0.5 ? 1 : -1);
  if (!bike.isPlayer) bike.speedScale = 0.92;
  return bike;
});
const player = bikes[0];

const hud = new Hud(bikes);
const sfx = new Sfx();
const flashEl = document.getElementById('flash');

// ---------------------------------------------------------------- floor themes
const THEME_KEY = 'deadline.floor';
const THEME_ORDER = Object.keys(arena.themes);

function applyTheme(name, announce = false) {
  if (!arena.themes[name]) name = 'void';
  const info = arena.setTheme(name);
  bloom.threshold = info.bloom;
  try { localStorage.setItem(THEME_KEY, name); } catch (e) { /* private mode */ }
  document.querySelectorAll('.th').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.theme === name);
  });
  if (announce) hud.announce(`FLOOR // ${info.label}`, 0x46f2ff);
}

document.querySelectorAll('.th').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    applyTheme(btn.dataset.theme);
  });
});
let savedTheme = 'void';
try { savedTheme = localStorage.getItem(THEME_KEY) || 'void'; } catch (e) { /* ignore */ }
applyTheme(savedTheme);

// ---------------------------------------------------------------- arena layouts
const LAYOUT_ORDER = Object.keys(arena.layouts || LAYOUT_DEFS || { classic: 1 });
function applyLayout(name, announce = false) {
  if (!arena.layouts?.[name] && !LAYOUT_DEFS?.[name]) name = 'classic';
  const info = arena.setLayout(name);
  if (typeof state !== 'undefined' && state) state.layout = name;
  try { localStorage.setItem('deadline.layout', name); } catch (e) {}
  document.querySelectorAll('.ly').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.layout === name);
  });
  if (announce && info) hud.announce(`ARENA // ${info.label}`, 0x46f2ff);
  return info;
}
document.querySelectorAll('.ly').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    applyLayout(btn.dataset.layout, true);
  });
});

const state = {
  phase: 'menu',       // menu | countdown | playing | over
  paused: false,
  countdown: 0,
  countText: '',
  elapsed: 0,
  time: 0,
  shake: 0,
  flash: 0,
  wasBoosting: false,
  winner: false,
  events: [],
  // solo | local2 | online
  mode: 'solo',
  netRole: null, // host | guest
  camMode: 'chase', // chase | top | cinema
  layout: 'classic',
};

const net = new NetPlay();
const humans = () => bikes.filter((b) => b.isPlayer);
const localPlayer = () => {
  if (state.mode === 'online' && state.netRole === 'guest') return bikes[1];
  return bikes[0];
};

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll('.mode').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
  const netBox = document.getElementById('netBox');
  if (netBox) netBox.classList.toggle('show', mode === 'online');
  // Mark who is human vs AI for the next round.
  bikes.forEach((b, i) => {
    if (mode === 'solo') b.isPlayer = i === 0;
    else if (mode === 'local2') b.isPlayer = i < 2;
    else if (mode === 'online') b.isPlayer = i < 2; // host=0 guest=1
  });
  updateModeNote();
}

function updateModeNote() {
  const note = document.getElementById('modeNote');
  if (!note) return;
  if (state.mode === 'solo') {
    note.textContent = 'SOLO — 3 AI RIVALS. WASD / ARROWS.';
  } else if (state.mode === 'local2') {
    note.textContent = 'LOCAL 2P — P1: WASD · P2: ARROWS. 2 AI FILL.';
  } else {
    note.textContent = 'ONLINE — HOST A ROOM OR JOIN WITH A CODE (P2P).';
  }
}

document.querySelectorAll('.mode').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMode(btn.dataset.mode);
  });
});
setMode('solo');

let savedLayout = 'classic';
try { savedLayout = localStorage.getItem('deadline.layout') || 'classic'; } catch (e) {}
applyLayout(savedLayout);

const netStatus = document.getElementById('netStatus');
const roomCodeEl = document.getElementById('roomCode');
const joinCodeEl = document.getElementById('joinCode');
net.onStatus = (s) => {
  if (!netStatus) return;
  const map = {
    idle: 'Idle',
    connecting: 'Connecting…',
    waiting: 'Room ready — share the code',
    linked: 'Guest linked',
    joined: 'Joined host',
    disconnected: 'Peer disconnected',
    error: 'Connection failed',
  };
  netStatus.textContent = map[s] || s;
  if (s === 'waiting' || s === 'linked') {
    if (roomCodeEl) roomCodeEl.textContent = net.code.toUpperCase();
  }
};
document.getElementById('hostBtn')?.addEventListener('click', async (e) => {
  e.stopPropagation();
  setMode('online');
  state.netRole = 'host';
  const res = await net.host();
  if (!res.ok) hud.announce(res.error || 'HOST FAILED', 0xff3c6e);
  else if (roomCodeEl) roomCodeEl.textContent = res.code.toUpperCase();
});
document.getElementById('joinBtn')?.addEventListener('click', async (e) => {
  e.stopPropagation();
  setMode('online');
  state.netRole = 'guest';
  const code = (joinCodeEl && joinCodeEl.value) || '';
  const res = await net.join(code);
  if (!res.ok) hud.announce(res.error || 'JOIN FAILED', 0xff3c6e);
});

const keys = new Set();
const clock = new THREE.Clock();

// ---------------------------------------------------------------- superpowers
const powers = {
  shield: { cd: 0, max: 9, name: 'AEGIS' },
  pulse: { cd: 0, max: 7, name: 'SURGE' },
  warp: { cd: 0, max: 8, name: 'WARP' },
};

const KILL_WORDS = {
  trail: ['SHORT-CIRCUITED', 'CUT THE FEED', 'LIT THE LINE', 'WIPED THE GRID',
          'CLOSED THE LOOP', 'BURNED THE WIRE', 'PULLED THE PLUG'],
  wall: ['KISSED THE WALL', 'BRICKED IT', 'ATE THE BARRIER', 'SMOKED THE EDGE',
         'FOUND THE WALL'],
  bike: ['TRADED PAINT', 'WENT HEAD-ON', 'MERGED BADLY', 'FOLDED METAL',
         'BUMPED LIGHTS'],
  self: ['CROSSED THEIR OWN WIRE', 'ATE THEIR OWN LIGHT', 'LOOPED OUT',
         'SHORTED THEMSELVES'],
};

function killWord(reason, selfKill) {
  const pool = selfKill ? KILL_WORDS.self : (KILL_WORDS[reason] || KILL_WORDS.trail);
  return pool[Math.floor(Math.random() * pool.length)];
}

const waves = [];

function spawnWave(x, z, color, radius = 18, dur = 0.85) {
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    depthWrite: false, toneMapped: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 64), mat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, 0.16, z);
  scene.add(ring);

  const light = new THREE.PointLight(color, 220, radius * 2.2, 2);
  light.position.set(x, 2.2, z);
  scene.add(light);

  waves.push({ ring, mat, light, radius, dur, t: 0 });
}

function updateWaves(dt) {
  for (let i = waves.length - 1; i >= 0; i--) {
    const w = waves[i];
    w.t += dt;
    const k = w.t / w.dur;
    if (k >= 1) {
      scene.remove(w.ring);
      scene.remove(w.light);
      w.ring.geometry.dispose();
      w.mat.dispose();
      waves.splice(i, 1);
      continue;
    }
    w.ring.scale.setScalar(1 + k * w.radius);
    w.mat.opacity = 0.9 * (1 - k) * (1 - k);
    w.light.intensity = 220 * (1 - k) * (1 - k);
  }
}

function tryPower(id) {
  const player = localPlayer();
  if (state.phase !== 'playing' || state.paused || !player.alive) return;
  const p = powers[id];
  if (!p || p.cd > 0) return;

  if (id === 'shield') {
    // AEGIS — hard shell: long invuln, clears nearby enemy ribbon, visible dome pulse
    p.cd = p.max;
    player.activateShield(4.2);
    player.invuln = Math.max(player.invuln, 4.2);
    // scrub trails under you so you can punch out of a box
    let scrub = 0;
    for (const bike of bikes) scrub += bike.trail.carve(player.pos.x, player.pos.y, 8);
    spawnWave(player.pos.x, player.pos.y, 0xbdf9ff, 9, 0.7);
    spawnWave(player.pos.x, player.pos.y, 0x46f2ff, 4, 0.35);
    sfx.tone(620, 0.45, 0.16, 'sine', 1240);
    sfx.tone(310, 0.5, 0.12, 'triangle', 620);
    state.shake = Math.max(state.shake, 0.18);
    state.flash = Math.max(state.flash, 0.12);
    hud.feed(`AEGIS ONLINE` + (scrub ? ` · ${scrub} SEGS CLEARED` : ''), 0x9df8ff);
    hud.announce('AEGIS', 0x9df8ff);
    return;
  }

  if (id === 'pulse') {
    // SURGE — wide detonation: erase trails, shove + deresolve close riders
    p.cd = p.max;
    const x = player.pos.x, z = player.pos.y;
    let carved = 0;
    for (const bike of bikes) {
      if (bike === player) continue;
      carved += bike.trail.carve(x, z, 32);
      if (!bike.alive || bike.invuln > 0) continue;
      const d2 = (bike.pos.x - x) ** 2 + (bike.pos.y - z) ** 2;
      if (d2 < 14 * 14) {
        // blast knockback
        const d = Math.sqrt(d2) || 1;
        bike.pos.x += ((bike.pos.x - x) / d) * 6;
        bike.pos.y += ((bike.pos.y - z) / d) * 6;
        bike.speed *= 0.35;
        bike.syncTransform();
      }
      if (d2 < 7 * 7) killBike(bike, player, 'trail');
    }
    player.trail.carve(x, z, 6); // clean your own feet
    spawnWave(x, z, 0xff3cd8, 34, 1.0);
    spawnWave(x, z, 0x46f2ff, 18, 0.7);
    spawnWave(x, z, 0xffffff, 8, 0.35);
    sfx.noise(0.7, 280, 0.4, 'bandpass', 2800);
    sfx.tone(90, 0.65, 0.35, 'sawtooth', 40);
    state.shake = Math.max(state.shake, 0.55);
    state.flash = Math.max(state.flash, 0.35);
    hud.feed(`SURGE · ${carved} LIGHT SEGMENTS BURNED`, 0xff3cd8);
    hud.announce('SURGE', 0xff3cd8);
    return;
  }

  if (id === 'warp') {
    // WARP — long blink with boost fill + ghost burst + brief overspeed
    p.cd = p.max;
    const limit = ARENA_HALF - 6;
    const dist = 38;
    const tx = Math.max(-limit, Math.min(limit, player.pos.x + player.dir.x * dist));
    const tz = Math.max(-limit, Math.min(limit, player.pos.y + player.dir.y * dist));
    // departure blast
    spawnWave(player.pos.x, player.pos.y, 0xff9a2e, 6, 0.45);
    if (player.spawnSpeedGhosts) player.spawnSpeedGhosts(1.0);
    player.pos.set(tx, tz);
    player.trail.reset();
    player.invuln = Math.max(player.invuln, 1.15);
    player.boostMeter = 1;
    player.boostVisual = 1;
    player.speed = Math.max(player.speed, 42);
    player.syncTransform();
    if (player.spawnSpeedGhosts) player.spawnSpeedGhosts(1.0);
    spawnWave(tx, tz, 0x46f2ff, 10, 0.55);
    spawnWave(tx, tz, 0xffffff, 4, 0.25);
    sfx.noise(0.55, 1100, 0.3, 'bandpass', 4200);
    sfx.tone(880, 0.25, 0.12, 'sine', 220);
    state.shake = Math.max(state.shake, 0.4);
    state.flash = Math.max(state.flash, 0.2);
    hud.feed('WARP DASH', 0xff9a2e);
    hud.announce('WARP', 0xff9a2e);
  }
}

// place riders on their pads for the menu backdrop
bikes.forEach((b, i) => b.spawnAt(SPAWNS[i], 0));

// ---------------------------------------------------------------- input
window.addEventListener('keydown', (e) => {
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    if (state.phase === 'menu' || state.phase === 'over') startGame();
  }
  if (e.code === 'Escape') {
    if (state.phase === 'playing' || state.phase === 'countdown') togglePause();
  }
  if (e.code === 'KeyQ') tryPower('shield');
  if (e.code === 'KeyE') tryPower('pulse');
  if (e.code === 'KeyF') tryPower('warp');
  if (e.code === 'KeyT') {
    const at = THEME_ORDER.indexOf(arena.getTheme());
    applyTheme(THEME_ORDER[(at + 1) % THEME_ORDER.length], true);
  }
  if (e.code === 'KeyV') {
    const order = ['chase', 'top', 'cinema'];
    const i = order.indexOf(state.camMode);
    state.camMode = order[(i + 1) % order.length];
    hud.announce(`CAM // ${state.camMode.toUpperCase()}`, 0xb6ff3c);
  }
  if (e.code === 'KeyL') {
    const at = LAYOUT_ORDER.indexOf(state.layout);
    applyLayout(LAYOUT_ORDER[(at + 1) % LAYOUT_ORDER.length], true);
  }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  if (!state.paused && (state.phase === 'playing' || state.phase === 'countdown')) togglePause();
});
document.getElementById('startBtn').addEventListener('click', () => { if (state.phase === 'menu') startGame(); });
document.getElementById('againBtn').addEventListener('click', () => { if (state.phase === 'over') startGame(); });

function readPlayerInput(slot = 0) {
  // slot 0 = P1 (WASD), slot 1 = P2 (arrows) for local 2P
  let left, right, brake, boost;
  if (slot === 1 && state.mode === 'local2') {
    left = keys.has('ArrowLeft');
    right = keys.has('ArrowRight');
    brake = keys.has('ArrowDown');
    boost = keys.has('ArrowUp') || keys.has('ShiftRight');
  } else {
    left = keys.has('KeyA');
    right = keys.has('KeyD');
    brake = keys.has('KeyS');
    // In local 2P, arrows belong to P2 — keep P1 on WASD/shift/space only.
    if (state.mode === 'local2') {
      boost = keys.has('ShiftLeft') || keys.has('KeyW') || keys.has('Space');
    } else {
      left = left || keys.has('ArrowLeft');
      right = right || keys.has('ArrowRight');
      brake = brake || keys.has('ArrowDown');
      boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyW')
        || keys.has('ArrowUp') || keys.has('Space');
    }
  }
  // Screen-right is world −x when the camera looks along +z, and heading
  // grows toward +x. So pressing right has to *decrease* the heading.
  return { steer: (left ? 1 : 0) - (right ? 1 : 0), brake, boost };
}

// ---------------------------------------------------------------- game flow
function startGame() {
  sfx.ensure();
  // Re-apply human flags for the chosen mode
  bikes.forEach((b, i) => {
    if (state.mode === 'solo') b.isPlayer = i === 0;
    else b.isPlayer = i < 2;
    b.reset(SPAWNS[i]);
    b.aiSide = i % 2 === 0 ? 1 : -1;
    b.speedScale = b.isPlayer ? 1 : 0.92;
  });
  // Online guest waits for host state; still boot local pad.
  if (state.mode === 'online' && state.netRole === 'guest' && !net.ready) {
    hud.announce('JOIN A ROOM FIRST', 0xff9a2e);
    return;
  }
  if (state.mode === 'online' && state.netRole === 'host' && !net.ready) {
    hud.announce('HOST A ROOM FIRST', 0xff9a2e);
    return;
  }
  hud.clearFeed();
  state.phase = 'countdown';
  state.paused = false;
  state.countdown = 3.6;
  state.countText = '';
  state.elapsed = 0;
  state.shake = 0;
  state.flash = 0;
  state.wasBoosting = false;
  state.winner = false;
  state.events.length = 0;
  for (const p of Object.values(powers)) p.cd = 0;
  hud.updatePowers(powers);
  hud.show();
  hud.setCenter('3', true);
  flashEl.style.opacity = '0';
  sfx.silence();
  if (state.mode === 'online' && state.netRole === 'host') {
    net.sendEvent('start');
  }
}

function togglePause() {
  if (state.phase !== 'playing' && state.phase !== 'countdown') return;
  state.paused = !state.paused;
  hud.setCenter('PAUSED', state.paused);
  if (state.paused) sfx.silence();
}

function endRound(win) {
  if (state.phase === 'over') return;
  state.phase = 'over';
  state.winner = win;
  hud.setCenter('', false);
  const me = localPlayer();
  const foes = bikes.filter((b) => !b.isPlayer || b !== me);
  const foesDown = foes.filter((b) => b.eliminated).length;
  hud.showOver(win, [
    { value: String(me.frags), label: 'DERESOLVES' },
    { value: state.elapsed.toFixed(1) + 's', label: 'SURVIVED' },
    { value: foesDown + '/' + foes.length, label: 'RIVALS DOWN' },
  ]);
  sfx.silence();
  if (win) sfx.win(); else sfx.lose();
  if (state.mode === 'online' && state.netRole === 'host') {
    net.sendEvent('over', { win });
  }
}

// ---------------------------------------------------------------- combat
function blockedAt(x, z, self) {
  for (const b of bikes) {
    const pts = b.trail.points;
    if (pts.length < 2) continue;
    const skip = b === self ? 5 : 0;
    if (b.trail.hitTest(x, z, skip, 0.85)) return true;
  }
  return false;
}

function pickSpawn(bike) {
  let best = SPAWNS[0];
  let bestDist = -1;
  for (const s of SPAWNS) {
    let nearest = Infinity;
    for (const o of bikes) {
      if (o === bike || !o.alive) continue;
      const d = (o.pos.x - s.x) ** 2 + (o.pos.y - s.z) ** 2;
      if (d < nearest) nearest = d;
    }
    if (nearest > bestDist) { bestDist = nearest; best = s; }
  }
  return best;
}

function killBike(victim, attacker, reason = 'trail') {
  if (!victim.alive) return;
  state.events.push({
    t: +state.elapsed.toFixed(1),
    victim: victim.name,
    by: attacker ? attacker.name : null,
    reason,
    x: +victim.pos.x.toFixed(1),
    z: +victim.pos.y.toFixed(1),
  });
  const x = victim.pos.x;
  const z = victim.pos.y;
  victim.crash();
  victim.lives = Math.max(0, victim.lives - 1);
  spawnExplosion(x, z, victim.color);

  if (attacker && attacker !== victim) attacker.frags++;

  const me = localPlayer();
  if (victim.isPlayer) {
    state.shake = 1;
    state.flash = 0.45;
  }
  sfx.crash();

  const selfKill = attacker === victim;
  const word = killWord(reason, selfKill);
  let text;
  let color;
  let announcement = '';
  if (!attacker) {
    text = `${victim.name} ${word}`;
    color = victim.color;
  } else if (selfKill) {
    text = `${victim.name} ${word}`;
    color = victim.color;
  } else if (victim === me) {
    text = `${attacker.name} ${word} YOU`;
    color = attacker.color;
    announcement = 'YOU GOT DERESOLVED';
  } else if (attacker === me) {
    text = `YOU ${word} ${victim.name}`;
    color = me.color;
    announcement = text;
  } else if (victim.isPlayer && attacker) {
    text = `${attacker.name} ${word} ${victim.name}`;
    color = attacker.color;
  } else {
    text = `${attacker.name} ${word} ${victim.name}`;
    color = attacker.color;
  }
  hud.feed(text, color);
  if (announcement) {
    hud.announce(announcement, victim === me ? attacker.color : me.color);
    if (victim === me) state.shake = Math.max(state.shake, 0.6);
  }

  if (victim.lives <= 0) {
    victim.eliminated = true;
    victim.hide();
    hud.feed(`${victim.name} OFFLINE`, victim.color);
  } else {
    victim.respawnTimer = 2.2;
  }
}

function checkCollisions() {
  for (const b of bikes) {
    if (!b.alive || b.invuln > 0) continue;
    if (Math.abs(b.pos.x) > ARENA_HALF - 0.9 || Math.abs(b.pos.y) > ARENA_HALF - 0.9) {
      killBike(b, null, 'wall');
      continue;
    }
    if (b.y > 1.1) continue; // jumping clears the light ribbons
    for (const owner of bikes) {
      if (owner.trail.points.length < 2) continue;
      const skip = owner === b ? 5 : 0;
      if (owner.trail.hitTest(b.pos.x, b.pos.y, skip, 0.9)) {
        killBike(b, owner);
        break;
      }
    }
  }

  // bike-on-bike: both cycles come apart
  for (let i = 0; i < bikes.length; i++) {
    const a = bikes[i];
    if (!a.alive || a.invuln > 0) continue;
    for (let j = i + 1; j < bikes.length; j++) {
      const b = bikes[j];
      if (!b.alive || b.invuln > 0) continue;
      if (Math.abs(a.y - b.y) > 1.4) continue;
      const d = (a.pos.x - b.pos.x) ** 2 + (a.pos.y - b.pos.y) ** 2;
      if (d < 1.7 * 1.7) {
        killBike(a, b, 'bike');
        killBike(b, a, 'bike');
        break;
      }
    }
  }
}

function handleRespawns(dt) {
  for (const b of bikes) {
    if (b.alive || b.eliminated) continue;
    b.respawnTimer -= dt;
    if (b.respawnTimer <= 0) b.spawnAt(pickSpawn(b), 2);
  }
}

function updateRiding(dt) {
  const ctx = { bikes, wall: ARENA_HALF - 3.5, blocked: blockedAt };
  const guest = state.mode === 'online' && state.netRole === 'guest';

  // Guest does not simulate — it renders host snapshots.
  if (guest) {
    for (const b of bikes) if (b.alive) b.trail.rebuild();
    return;
  }

  let humanSlot = 0;
  for (const b of bikes) {
    if (!b.alive) continue;
    if (b.isPlayer) {
      let input;
      if (state.mode === 'online' && state.netRole === 'host' && b === bikes[1]) {
        input = net.remoteInput();
      } else {
        input = readPlayerInput(humanSlot);
        humanSlot += 1;
      }
      const boosting = input.boost && b.boostMeter > 0.03;
      if (b === bikes[0] && boosting && !state.wasBoosting) sfx.boostWhoosh();
      if (b === bikes[0]) state.wasBoosting = boosting;
      b.update(dt, input, arena.groundAt);
    } else if (state.elapsed < 1.2) {
      b.update(dt, { steer: 0, brake: false, boost: false }, arena.groundAt);
    } else {
      const want = aiThink(b, ctx, dt);
      b.aiSteer += (want.steer - b.aiSteer) * Math.min(1, dt * 9);
      b.update(dt, { steer: b.aiSteer, brake: want.brake, boost: want.boost },
        arena.groundAt);
    }
  }

  for (const b of bikes) if (b.alive) b.trail.rebuild();

  checkCollisions();
  handleRespawns(dt);

  if (state.mode === 'online' && state.netRole === 'host') {
    net.sendState({
      t: 'state',
      elapsed: state.elapsed,
      phase: state.phase,
      bikes: bikes.map((b) => ({
        x: b.pos.x, z: b.pos.y, y: b.y || 0,
        h: b.heading, sp: b.speed, alive: b.alive,
        lives: b.lives, frags: b.frags, elim: b.eliminated,
        boost: b.boostVisual, inv: b.invuln,
        trail: b.trail.points.map((p) => [p.x, p.z, p.dx, p.dz]),
      })),
    });
  }

  if (state.phase !== 'playing') return;
  const livingHumans = humans().filter((b) => !b.eliminated);
  const livingFoes = bikes.filter((b) => !b.isPlayer && !b.eliminated);
  if (livingHumans.length === 0) endRound(false);
  else if (livingFoes.length === 0 && humans().length > 0) endRound(true);
}

// ---------------------------------------------------------------- explosions
const fxList = [];
const particleGeo = new THREE.SphereGeometry(0.16, 6, 6);

function spawnExplosion(x, z, color) {
  const group = new THREE.Group();
  group.position.set(x, 0.6, z);
  scene.add(group);

  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const parts = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(particleGeo, mat);
    m.scale.setScalar(0.35 + Math.random() * 1.5);
    group.add(m);
    const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.95 + 0.15, Math.random() - 0.5)
      .normalize()
      .multiplyScalar(5 + Math.random() * 18);
    parts.push({ mesh: m, vel: v });
  }

  const ringMat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.06, 48), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.15;
  group.add(ring);

  const light = new THREE.PointLight(color, 260, 44, 2);
  light.position.set(x, 3.4, z);
  scene.add(light);

  fxList.push({ group, parts, ring, mat, ringMat, light, t: 0, dur: 1.25 });
}

function updateFx(dt) {
  for (let i = fxList.length - 1; i >= 0; i--) {
    const fx = fxList[i];
    fx.t += dt;
    const k = fx.t / fx.dur;
    if (k >= 1) {
      scene.remove(fx.group);
      scene.remove(fx.light);
      fx.mat.dispose();
      fx.ringMat.dispose();
      fx.ring.geometry.dispose();
      fxList.splice(i, 1);
      continue;
    }
    for (const p of fx.parts) {
      p.vel.y -= 26 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
    }
    fx.ring.scale.setScalar(1 + k * 6);
    fx.mat.opacity = 0.95 * (1 - k);
    fx.ringMat.opacity = 0.85 * (1 - k) * (1 - k);
    fx.light.intensity = 260 * (1 - k) * (1 - k);
  }

  if (state.flash > 0) {
    state.flash = Math.max(0, state.flash - dt * 1.6);
    flashEl.style.opacity = String(state.flash);
  }
}

// ---------------------------------------------------------------- camera
const camPosGoal = new THREE.Vector3();
const camLookGoal = new THREE.Vector3();
const camLook = new THREE.Vector3(0, 1.4, 0);

function updateCamera(dt) {
  if (state.phase === 'menu' || state.phase === 'over') {
    const a = state.time * 0.075;
    camPosGoal.set(Math.cos(a) * 108, 54, Math.sin(a) * 108);
    camLookGoal.set(0, 4, 0);
    camera.position.lerp(camPosGoal, 1 - Math.exp(-dt * 2));
    camLook.lerp(camLookGoal, 1 - Math.exp(-dt * 3));
    camera.lookAt(camLook);
    camera.fov += (64 - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
    return;
  }

  // Follow the local human; in local 2P blend toward midpoint of both.
  let p = localPlayer();
  if (state.mode === 'local2') {
    const alive = humans().filter((b) => b.alive);
    if (alive.length === 2) {
      p = {
        alive: true,
        pos: { x: (alive[0].pos.x + alive[1].pos.x) * 0.5, y: (alive[0].pos.y + alive[1].pos.y) * 0.5 },
        dir: alive[0].dir.clone().add(alive[1].dir).normalize(),
        speed: (alive[0].speed + alive[1].speed) * 0.5,
        y: (alive[0].y + alive[1].y) * 0.5,
        boostVisual: Math.max(alive[0].boostVisual, alive[1].boostVisual),
        airborne: alive[0].airborne || alive[1].airborne,
        steer: (alive[0].steer + alive[1].steer) * 0.5,
      };
    } else if (alive.length === 1) {
      p = alive[0];
    }
  }

  // TOP-DOWN tactical cam
  if (state.camMode === 'top' && p) {
    const h = 78 + Math.min(1, (p.speed || 0) / 39) * 18;
    camPosGoal.set(p.pos.x - p.dir.x * 6, h, p.pos.y - p.dir.y * 6);
    camLookGoal.set(p.pos.x + p.dir.x * 8, 0.5, p.pos.y + p.dir.y * 8);
    camera.position.lerp(camPosGoal, 1 - Math.exp(-dt * 8));
    camLook.lerp(camLookGoal, 1 - Math.exp(-dt * 10));
    camera.lookAt(camLook);
    camera.up.set(0, 1, 0);
    const targetFov = 48;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5);
    camera.updateProjectionMatrix();
    return;
  }

  if (p.alive) {
    const speedNorm = Math.min(1, p.speed / 39);
    const cinema = state.camMode === 'cinema';
    const back = (cinema ? 8.5 : 5.6) + speedNorm * (cinema ? 2.2 : 1.4) + (p.airborne ? 1.2 : 0);
    const height = (cinema ? 3.2 : 2.15) + speedNorm * 0.35 + (p.y || 0) * 0.85
      + p.boostVisual * 0.35;
    const side = (cinema ? 2.8 : 1.3) + p.steer * (0.8 + speedNorm * 0.8);
    camPosGoal.set(
      p.pos.x - p.dir.x * back - p.dir.y * side,
      height,
      p.pos.y - p.dir.y * back + p.dir.x * side
    );
    const ahead = (cinema ? 12 : 8.5) + speedNorm * 5.0;
    camLookGoal.set(
      p.pos.x + p.dir.x * ahead,
      1.3 + (p.y || 0) * 0.9 + speedNorm * 0.25,
      p.pos.y + p.dir.y * ahead
    );
  } else {
    const a = state.time * 0.4;
    camPosGoal.set(p.pos.x + Math.cos(a) * 15, 8.5, p.pos.y + Math.sin(a) * 15);
    camLookGoal.set(p.pos.x, 1.2, p.pos.y);
  }

  camera.position.lerp(camPosGoal, 1 - Math.exp(-dt * (p.alive ? 12 : 3)));
  camLook.lerp(camLookGoal, 1 - Math.exp(-dt * 11));

  if (state.shake > 0) {
    state.shake = Math.max(0, state.shake - dt * 1.8);
    const s = state.shake * state.shake * 1.1;
    camera.position.x += (Math.random() - 0.5) * s;
    camera.position.y += (Math.random() - 0.5) * s;
  }
  if (p.alive && p.boostVisual > 0.15) {
    const t = performance.now();
    const amp = 0.03 * p.boostVisual;
    camera.position.x += Math.sin(t * 0.06) * amp;
    camera.position.y += Math.cos(t * 0.075) * amp;
  }
  camera.position.y = Math.max(1.0, camera.position.y);
  camera.lookAt(camLook);
  if (p.alive) camera.rotateZ(-p.steer * 0.05 * Math.min(1, p.speed / 27));

  const targetFov = 60 + (p.alive
    ? p.boostVisual * 9 + Math.min(1, p.speed / 39) * 4
    : 0);
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5);
  camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------- main loop
function update(dt) {
  switch (state.phase) {
    case 'countdown': {
      state.countdown -= dt;
      if (state.countdown <= 0) {
        state.phase = 'playing';
        hud.setCenter('', false);
      } else {
        const txt = state.countdown > 0.65 ? String(Math.ceil(state.countdown - 0.65)) : 'DERESE';
        if (txt !== state.countText) {
          state.countText = txt;
          hud.setCenter(txt, true);
          sfx.countBeep(txt === 'DERESE');
        }
      }
      break;
    }
    case 'playing':
      state.elapsed += dt;
      for (const p of Object.values(powers)) {
        if (p.cd > 0) p.cd = Math.max(0, p.cd - dt);
      }
      updateRiding(dt);
      break;
    default:
      break;
  }

  {
    const me = localPlayer();
    if (state.phase === 'playing' && me.alive) {
      sfx.setEngine(Math.min(1, me.speed / 39), me.boostVisual > 0.55, true);
    } else {
      sfx.setEngine(0, false, false);
    }
  }
}

function applyNetState(msg) {
  if (!msg || !Array.isArray(msg.bikes)) return;
  if (msg.phase && state.phase !== 'over') state.phase = msg.phase;
  if (typeof msg.elapsed === 'number') state.elapsed = msg.elapsed;
  msg.bikes.forEach((snap, i) => {
    const b = bikes[i];
    if (!b || !snap) return;
    b.pos.set(snap.x, snap.z);
    b.y = snap.y || 0;
    b.heading = snap.h || 0;
    b.dir.set(Math.sin(b.heading), Math.cos(b.heading));
    b.speed = snap.sp || 0;
    b.alive = !!snap.alive;
    b.lives = snap.lives;
    b.frags = snap.frags;
    b.eliminated = !!snap.elim;
    b.boostVisual = snap.boost || 0;
    b.invuln = snap.inv || 0;
    b.group.visible = b.alive;
    b.syncTransform();
    if (Array.isArray(snap.trail)) {
      b.trail.points = snap.trail.map((t) => ({ x: t[0], z: t[1], dx: t[2], dz: t[3] }));
      b.trail.dirty = true;
      b.trail.rebuild();
    }
  });
}

net.onState = applyNetState;
net.onPeerEvent = (e, msg) => {
  if (e === 'start' && state.netRole === 'guest') startGame();
  if (e === 'over' && state.netRole === 'guest') endRound(!!(msg && msg.win));
};

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  state.time += dt;

  if (state.mode === 'online' && state.netRole === 'guest' && state.phase === 'playing') {
    net.sendInput(readPlayerInput(0));
  }

  if (!state.paused) update(dt);
  updateFx(state.paused ? 0 : dt);
  updateWaves(state.paused ? 0 : dt);
  updateCamera(dt);

  arena.tick(state.time);
  hud.updatePowers(powers);
  hud.update(bikes, localPlayer(), null);
  composer.render();
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
});

frame();

// debug/test handle (harmless in normal play)
window.__dl = { state, bikes, player, localPlayer, startGame, togglePause, SPAWNS, ARENA_HALF,
  powers, tryPower, arena, hud, killBike, applyTheme, applyLayout, net, setMode, camera, scene, renderer };
