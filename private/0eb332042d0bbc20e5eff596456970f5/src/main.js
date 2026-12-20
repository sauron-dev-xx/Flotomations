// DEADLINE — light cycle adversary arena. Three.js + bloom, everything procedural.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildArena, ARENA_HALF, SPAWNS, LAYOUT_DEFS } from './arena.js?v=20261220e';
import { Bike } from './bike.js?v=20261220e';
import { aiThink } from './ai.js?v=20261220e';
import { Hud } from './hud.js?v=20261220e';
import { Sfx } from './audio.js?v=20261220e';
import { NetPlay } from './net.js?v=20261220e';

const RIDER_DEFS = [
  { name: 'SYNTH', color: 0x46f2ff, isPlayer: true },
  { name: 'VEX', color: 0xb6ff3c },
  { name: 'NULL', color: 0xff3cd8 },
  { name: 'RAZR', color: 0xff9a2e },
  { name: 'KITE', color: 0x4d8cff },
  { name: 'HEX', color: 0xffd23c },
  { name: 'RUNE', color: 0x9d6bff },
  { name: 'ECHO', color: 0xff4d6d },
];

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('gl');
const IS_MOBILE = /Mobi|Android/i.test(navigator.userAgent) || window.innerWidth < 900;
const DPR_CAP = IS_MOBILE ? 1.0 : 1.5;
const renderer = new THREE.WebGLRenderer({
  canvas, antialias: !IS_MOBILE, powerPreference: 'high-performance',
  alpha: false, stencil: false, depth: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.98;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.sortObjects = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03040a);

// Procedural HDR-ish studio/city environment so metal, carbon and glass on
// the bikes pick up crisp neon reflections instead of flat diffuse shading.
function buildEnvMap() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.00, '#010206');
  g.addColorStop(0.34, '#04101d');
  g.addColorStop(0.48, '#0c2c44');
  g.addColorStop(0.53, '#071522');
  g.addColorStop(1.00, '#010206');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 512);

  const glow = (x, y, r, color, alpha) => {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, color);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  };
  // Big softboxes and thin neon strips — these become the long crisp
  // highlights sliding over the gloss paint as the bike leans.
  glow(190, 160, 180, '#9fd4ff', 0.48);
  glow(530, 200, 220, '#6fc9f2', 0.28);
  glow(820, 170, 170, '#ff5fd8', 0.42);
  glow(960, 230, 150, '#ffb35c', 0.30);
  glow(360, 300, 210, '#2bb7ff', 0.26);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, w, col, a] of [
    [140, 10, '#bff4ff', 0.52], [330, 6, '#52d7ff', 0.46],
    [470, 14, '#ffffff', 0.32], [690, 8, '#ff58d4', 0.48],
    [790, 4, '#ffba6a', 0.42], [930, 12, '#62e8ff', 0.36],
  ]) {
    const gg = ctx.createLinearGradient(x - w, 0, x + w, 0);
    gg.addColorStop(0, 'rgba(0,0,0,0)');
    gg.addColorStop(0.5, col);
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = a;
    ctx.fillStyle = gg;
    ctx.fillRect(x - w, 40, w * 2, 300);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromEquirectangular(tex);
  tex.dispose();
  pmrem.dispose();
  return rt.texture;
}
scene.environment = buildEnvMap();
scene.environmentIntensity = 0.56;

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 1000);
scene.add(camera);

// The composer renders into its own target; without samples the whole scene
// was drawn with no anti-aliasing, which read as a pixelated image no matter
// how high the pixel ratio went. 4× MSAA keeps the thin neon and silhouettes
// razor sharp — no post blur needed to hide aliasing.
const composer = new EffectComposer(renderer);
composer.renderTarget1.samples = IS_MOBILE ? 0 : 2;
composer.renderTarget2.samples = IS_MOBILE ? 0 : 2;
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  IS_MOBILE ? 0.22 : 0.28,
  0.44,
  1.05
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// Final display-space grade: no blur. Crisp chromatic edges, subtle horizontal
// anamorphic highlight streak, filmic contrast + split tone, fine grain,
// vignette and a hit tint. Cheap single pass, no stale frames.
const GradeShader = {
  name: 'DeadlineGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uBoost: { value: 0 },
    uHit: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uBoost, uHit;
    uniform vec2 uRes;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7)) + uTime * 0.37) * 43758.5453);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      float ca = 0.00045 + 0.0014 * r2 + uBoost * 0.0008 + uHit * 0.0035;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + c * ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - c * ca).b;

      // Anamorphic streak — only very bright pixels bleed horizontally.
      vec3 streak = vec3(0.0);
      for (int i = 1; i <= 2; i++) {
        float o = float(i) * 0.0032;
        vec3 a = texture2D(tDiffuse, vUv + vec2(o, 0.0)).rgb;
        vec3 b = texture2D(tDiffuse, vUv - vec2(o, 0.0)).rgb;
        streak += max(a - 0.74, 0.0) + max(b - 0.74, 0.0);
      }
      col += streak * (0.030 + 0.018 * uBoost) * vec3(0.72, 0.9, 1.1);

      // Filmic contrast + saturation.
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.10 + uBoost * 0.07);
      col = (col - 0.5) * 1.055 + 0.5;

      // Split tone: cool deep shadows, clean cyan-white highlights.
      col += vec3(-0.010, 0.008, 0.022) * (1.0 - smoothstep(0.0, 0.55, luma));
      col += vec3(0.018, 0.006, -0.004) * smoothstep(0.55, 1.0, luma);

      // Fine film grain, not scanlines.
      float n = hash(vUv * uRes + fract(uTime) * 51.0) - 0.5;
      col += n * 0.012;

      // Vignette.
      col *= 1.0 - smoothstep(0.34, 0.95, r2 * 1.8) * 0.40;

      // Damage / hit edge tint.
      col += vec3(1.0, 0.14, 0.28) * uHit * 0.13 * smoothstep(0.06, 0.66, r2 * 2.0);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
const gradePass = new ShaderPass(GradeShader);
gradePass.renderToScreen = true;
composer.addPass(gradePass);

// ---------------------------------------------------------------- lighting
scene.add(new THREE.HemisphereLight(0x9bdcff, 0x0a0f18, 0.42));
const keyLight = new THREE.DirectionalLight(0xf2f8ff, 1.45);
keyLight.position.set(45, 85, 38);
scene.add(keyLight);
const fill = new THREE.DirectionalLight(0x5a82b8, 0.36);
fill.position.set(-35, 35, -55);
scene.add(fill);

const rimA = new THREE.PointLight(0xff3cd8, 170, 240, 2);
rimA.position.set(-90, 16, -65);
scene.add(rimA);
const rimB = new THREE.PointLight(0x46f2ff, 170, 240, 2);
rimB.position.set(90, 16, 65);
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
  score: 0,
  nearMisses: 0,
  hitstop: 0,
  stunt: null,
  sonic: 0.15,
  sonicTime: 0,
  sonicMax: 5.5,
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
    note.textContent = 'SOLO — 7 AI RIVALS. WASD / ARROWS.';
  } else if (state.mode === 'local2') {
    note.textContent = 'LOCAL 2P — P1: WASD · P2: ARROWS. 6 AI FILL.';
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
  sonic: ['GOT SONIC-SHATTERED', 'VAPORISED IN THE WAKE', 'BLOWN OFF THE GRID',
          'SHATTERED BY THE BOOM'],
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
    player.pos.set(tx, tz);
    player.trail.reset();
    player.invuln = Math.max(player.invuln, 1.15);
    player.boostMeter = 1;
    player.boostVisual = 1;
    player.speed = Math.max(player.speed, 42);
    player.syncTransform();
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

// ---------------------------------------------------------------- super sonic
function trySonic() {
  if (state.phase !== 'playing' || state.paused) return;
  const p = localPlayer();
  if (!p || !p.alive) return;
  if (state.sonicTime > 0) return;
  if (state.sonic < 1) {
    hud.feed(`SUPER SONIC ${Math.floor(state.sonic * 100)}% — STILL CHARGING`, 0x7bdcff);
    return;
  }
  state.sonic = 0;
  state.sonicTime = state.sonicMax;
  p.sonicTime = state.sonicMax;
  p.speed = Math.max(p.speed, 46);
  p.boostVisual = 1;
  spawnWave(p.pos.x, p.pos.y, p.color, 24, 0.95);
  spawnWave(p.pos.x, p.pos.y, 0xffffff, 11, 0.5);
  sfx.boostWhoosh();
  sfx.tone(220, 0.65, 0.16, 'sawtooth', 920);
  state.shake = Math.max(state.shake, 0.35);
  state.flash = Math.max(state.flash, 0.18);
  hud.announce('SUPER SONIC', 0x9ff4ff);
  hud.feed('SUPER SONIC ENGAGED — 5.5s', 0x9ff4ff);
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
  if (e.code === 'KeyR') trySonic();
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
  const wheelie = slot === 0 && keys.has('KeyX');
  const stoppie = slot === 0 && keys.has('KeyC');
  return { steer: (left ? 1 : 0) - (right ? 1 : 0), brake, boost, wheelie, stoppie };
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
  state.score = 0;
  state.nearMisses = 0;
  state.hitstop = 0;
  state.stunt = null;
  state.sonic = 0.15;
  state.sonicTime = 0;
  for (const b of bikes) b.sonicTime = 0;
  const cinemaEl = document.getElementById('cinemaBars');
  if (cinemaEl) cinemaEl.classList.remove('on');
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
    { value: String(state.score || 0), label: 'STYLE' },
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

// Near misses: shaving past a rival ribbon without touching it pays style
// points and tops the boost meter up a little — the risk/reward loop.
const NEAR = { cd: 0, lastFeed: -9 };
function updateNearMiss(dt) {
  NEAR.cd = Math.max(0, NEAR.cd - dt);
  if (NEAR.cd > 0 || state.phase !== 'playing') return;
  const me = localPlayer();
  if (!me || !me.alive) return;
  for (const b of bikes) {
    if (b === me || !b.alive || b.trail.points.length < 3) continue;
    const d2 = b.trail.minDistSq(me.pos.x, me.pos.y);
    if (d2 < 2.6 * 2.6 && d2 > 1.15 * 1.15) {
      state.score += 25;
      state.nearMisses = (state.nearMisses || 0) + 1;
      me.boostMeter = Math.min(1, me.boostMeter + 0.06);
      state.sonic = Math.min(1, (state.sonic || 0) + 0.012);
      NEAR.cd = 0.5;
      if (state.time - NEAR.lastFeed > 0.9) {
        NEAR.lastFeed = state.time;
        hud.feed('NEAR MISS +25', me.color);
      }
      break;
    }
  }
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

  const me = localPlayer();
  if (attacker && attacker !== victim) {
    attacker.frags++;
    attacker.streak = (attacker.streak || 0) + 1;
    attacker.boostMeter = Math.min(1, attacker.boostMeter + 0.22); // kill pays boost
    if (attacker === me) {
      state.score += 100;
      state.sonic = Math.min(1, (state.sonic || 0) + 0.05);
      state.hitstop = Math.max(state.hitstop, 0.075);
    }
  }
  if (victim === me) {
    state.shake = 1;
    state.flash = 0.45;
    state.hitstop = Math.max(state.hitstop, 0.11);
    state.sonicTime = 0;
    state.sonic = Math.max(0, (state.sonic || 0) - 0.25);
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
  if (attacker && attacker !== victim && victim !== me) {
    const st = attacker.streak || 0;
    if (st >= 2) {
      hud.announce(`${attacker.name} // ${st} KILL STREAK`, attacker.color);
      hud.feed(`${attacker.name} ${st} KILL STREAK — TARGETED`, attacker.color);
    }
  }

  if (victim.lives <= 0) {
    victim.eliminated = true;
    victim.hide();
    hud.feed(`${victim.name} OFFLINE`, victim.color);
  } else {
    victim.respawnTimer = 2.2;
  }
}

// Wall impacts slow you down instead of instantly deresolving. If the resulting
// speed is too low, the bike overheats and blows up.
const WALL_SPEED_DROP = 0.45;
const WALL_BLOW_SPEED = 8.5;

function applyWallSlow(b, safe) {
  b.speed *= WALL_SPEED_DROP;
  if (!safe && b.speed < WALL_BLOW_SPEED) {
    killBike(b, null, 'wall');
    return true;
  }
  b.syncTransform();
  state.shake = Math.max(state.shake, 0.3);
  return false;
}

function bounceBike(b, nx, nz, depth, safe = false) {
  b.pos.x += nx * (depth + 0.05);
  b.pos.y += nz * (depth + 0.05);
  const dot = b.dir.x * nx + b.dir.y * nz;
  if (dot < 0) {
    b.dir.x -= 2 * dot * nx;
    b.dir.y -= 2 * dot * nz;
    const len = Math.hypot(b.dir.x, b.dir.y) || 1;
    b.dir.set(b.dir.x / len, b.dir.y / len);
    b.heading = Math.atan2(b.dir.x, b.dir.y);
  }
  applyWallSlow(b, safe);
}

function resolveOuterWall(b, lim, safe = false) {
  let nx = 0, nz = 0, hit = false;
  if (Math.abs(b.pos.x) > lim) {
    nx = -Math.sign(b.pos.x);
    b.pos.x = Math.sign(b.pos.x) * lim;
    hit = true;
  }
  if (Math.abs(b.pos.y) > lim) {
    nz = -Math.sign(b.pos.y);
    b.pos.y = Math.sign(b.pos.y) * lim;
    hit = true;
  }
  if (!hit) return;
  const dot = b.dir.x * nx + b.dir.y * nz;
  if (dot < 0) {
    b.dir.x -= 2 * dot * nx;
    b.dir.y -= 2 * dot * nz;
    const len = Math.hypot(b.dir.x, b.dir.y) || 1;
    b.dir.set(b.dir.x / len, b.dir.y / len);
    b.heading = Math.atan2(b.dir.x, b.dir.y);
  }
  applyWallSlow(b, safe);
}

function checkCollisions() {
  const lim = ARENA_HALF - 1.1;
  for (const b of bikes) {
    if (!b.alive) continue;

    const safeWall = b.invuln > 0 || b.shieldTime > 0 || b.sonicTime > 0;

    // Outer wall is always solid: bounce + slow; too slow => blow up.
    if (Math.abs(b.pos.x) > lim || Math.abs(b.pos.y) > lim) {
      resolveOuterWall(b, lim, safeWall);
      if (!b.alive) continue;
    }

    // Solid layout barrier blocks (fortress/spiral/dunes/stadium).
    if (arena.barrierAt) {
      const hit = arena.barrierAt(b.pos.x, b.pos.y, 0.78);
      if (hit) {
        bounceBike(b, hit.nx, hit.nz, hit.depth, safeWall);
        if (!b.alive) continue;
      }
    }

    if (b.invuln > 0) continue;
    if (b.sonicTime > 0) continue;   // Super Sonic blasts through ribbons
    if ((b._slowT || 0) > 0.55 && b.speed < 4) {
      killBike(b, null, 'wall');     // crawled to a stop too long — engine blows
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

  // bike-on-bike: normal contact deresolves both; a Super Sonic bike rams through.
  for (let i = 0; i < bikes.length; i++) {
    const a = bikes[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < bikes.length; j++) {
      const b = bikes[j];
      if (!b.alive) continue;
      if (Math.abs(a.y - b.y) > 1.4) continue;
      const d = (a.pos.x - b.pos.x) ** 2 + (a.pos.y - b.pos.y) ** 2;
      if (d < 1.7 * 1.7) {
        const aS = a.sonicTime > 0, bS = b.sonicTime > 0;
        if (aS && !bS) { killBike(b, a, 'sonic'); continue; }
        if (bS && !aS) { killBike(a, b, 'sonic'); continue; }
        if (aS && bS) continue;
        if (a.invuln > 0 || b.invuln > 0) continue;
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
  const barrierFn = (x, z) => (arena.collidesBarrier ? arena.collidesBarrier(x, z, 1.1) : false);
  const ctx = {
    bikes,
    wall: ARENA_HALF - 3.5,
    blocked: (x, z, self) => blockedAt(x, z, self) || barrierFn(x, z),
  };
  const guest = state.mode === 'online' && state.netRole === 'guest';

  // Guest does not simulate — it renders host snapshots.
  if (guest) {
    for (const b of bikes) if (b.alive) b.trail.rebuild();
    return;
  }

  for (const b of bikes) if (b.isPlayer) b.sonicTime = state.sonicTime;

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

  for (const b of bikes) {
    if (!b.stuntStart) continue;
    if (b.isPlayer && !(state.mode === 'online' && state.netRole === 'guest')) {
      beginStunt(b.stuntStart, b.stunt ? b.stunt.side : 1);
    }
    b.stuntStart = null;
  }

  for (const b of bikes) if (b.alive) b.trail.rebuild();

  checkCollisions();
  updateNearMiss(dt);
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
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Mesh(particleGeo, mat);
    m.scale.setScalar(0.25 + Math.random() * 1.35);
    group.add(m);
    const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.95 + 0.15, Math.random() - 0.5)
      .normalize()
      .multiplyScalar(5 + Math.random() * 24);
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

  // second slower shock ring
  const ringMat2 = ringMat.clone();
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(1.8, 2.0, 64), ringMat2);
  ring2.rotation.x = -Math.PI / 2;
  ring2.position.y = 0.22;
  group.add(ring2);

  // vertical flash column
  const pillarMat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 1.2, 18, 12, 1, true), pillarMat);
  pillar.position.y = 9.0;
  group.add(pillar);

  const light = new THREE.PointLight(color, 300, 52, 2);
  light.position.set(x, 3.4, z);
  scene.add(light);

  fxList.push({ group, parts, ring, ring2, ringMat, ringMat2, pillar, pillarMat, mat, light, t: 0, dur: 1.25 });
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
      fx.ringMat2.dispose();
      fx.pillarMat.dispose();
      fx.ring.geometry.dispose();
      fx.ring2.geometry.dispose();
      fx.pillar.geometry.dispose();
      fxList.splice(i, 1);
      continue;
    }
    for (const p of fx.parts) {
      p.vel.y -= 26 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
    }
    fx.ring.scale.setScalar(1 + k * 6);
    fx.ring2.scale.setScalar(1 + k * 4.2);
    fx.mat.opacity = 0.95 * (1 - k);
    fx.ringMat.opacity = 0.85 * (1 - k) * (1 - k);
    fx.ringMat2.opacity = 0.55 * (1 - k) * (1 - k);
    fx.pillarMat.opacity = 0.55 * Math.pow(1 - k, 2.2);
    fx.pillar.scale.set(1 + k * 0.8, 1 - k * 0.35, 1 + k * 0.8);
    fx.light.intensity = 300 * (1 - k) * (1 - k);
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

// Camera-space streaks: crisp speed lines instead of full-screen blur.
const SPEED_LINE_COUNT = 44;
const speedPositions = new Float32Array(SPEED_LINE_COUNT * 6);
const speedSeeds = [];
for (let i = 0; i < SPEED_LINE_COUNT; i++) {
  const a = Math.random() * Math.PI * 2;
  const r = 5.0 + Math.random() * 5.5;
  speedSeeds.push({
    x: Math.cos(a) * r * 1.45,
    y: Math.sin(a) * r * 0.78 + 0.7,
    z: -1.5 - Math.random() * 10,
    len: 0.55 + Math.random() * 1.05,
    v: 0.7 + Math.random() * 0.7,
  });
}
const speedGeo = new THREE.BufferGeometry();
speedGeo.setAttribute('position', new THREE.BufferAttribute(speedPositions, 3).setUsage(THREE.DynamicDrawUsage));
const speedMat = new THREE.LineBasicMaterial({
  color: 0xa8e8ff, transparent: true, opacity: 0,
  blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
});
const speedLines = new THREE.LineSegments(speedGeo, speedMat);
speedLines.frustumCulled = false;
speedLines.renderOrder = 20;
speedLines.visible = false;
camera.add(speedLines);
const _speedTint = new THREE.Color();
const _speedWhite = new THREE.Color(0xffffff);
function updateSpeedLines(dt, p) {
  const active = p && p.alive && state.phase === 'playing' && !state.paused;
  if (!active) {
    speedMat.opacity += (0 - speedMat.opacity) * Math.min(1, dt * 8);
    if (speedMat.opacity < 0.01) { speedMat.opacity = 0; speedLines.visible = false; }
    return;
  }
  const speedNorm = Math.min(1, (p.speed || 0) / 39);
  const boost = p.boostVisual || 0;
  const sonic = p.sonicTime > 0;
  const target = Math.min(0.34, boost * 0.13 + (sonic ? 0.20 : 0));
  speedMat.opacity += (target - speedMat.opacity) * Math.min(1, dt * 8);
  if (speedMat.opacity < 0.01) { speedLines.visible = false; return; }
  speedLines.visible = true;
  _speedTint.setHex(p.color || 0x9fe8ff).lerp(_speedWhite, sonic ? 0.65 : 0.35);
  speedMat.color.copy(_speedTint);
  const travel = (34 + speedNorm * 46 + boost * 38 + (sonic ? 34 : 0)) * dt;
  for (let i = 0; i < SPEED_LINE_COUNT; i++) {
    const s = speedSeeds[i];
    s.z += travel * s.v;
    if (s.z > -0.6) {
      s.z = -6 - Math.random() * 9;
      const a = Math.random() * Math.PI * 2;
      const r = 5.0 + Math.random() * 5.5;
      s.x = Math.cos(a) * r * 1.45;
      s.y = Math.sin(a) * r * 0.78 + 0.7;
    }
    const len = s.len * (0.55 + speedNorm * 0.45 + boost * 0.55);
    const o = i * 6;
    speedPositions[o] = s.x;
    speedPositions[o + 1] = s.y;
    speedPositions[o + 2] = s.z;
    speedPositions[o + 3] = s.x;
    speedPositions[o + 4] = s.y;
    speedPositions[o + 5] = s.z - len;
  }
  speedGeo.attributes.position.needsUpdate = true;
}

// ---------------------------------------------------------------- stunt cinema
function beginStunt(type, side = 1) {
  if (state.stunt || state.phase !== 'playing' || state.paused) return;
  const dur = type === 'wheelie' ? 1.55 : 1.35;
  state.stunt = { type, t: 0, dur, slowFor: 0.90, side: side || 1 };
  const bars = document.getElementById('cinemaBars');
  const lbl = document.getElementById('stuntLabel');
  if (lbl) lbl.textContent = type === 'wheelie' ? 'WHEELIE // SLOW-MO' : 'STOPPIE // SLOW-MO';
  if (bars) bars.classList.add('on');
  const p = localPlayer();
  if (p) hud.announce(type === 'wheelie' ? 'WHEELIE' : 'STOPPIE', p.color);
  if (type === 'wheelie') sfx.boostWhoosh();
}

function endStunt() {
  state.stunt = null;
  const bars = document.getElementById('cinemaBars');
  if (bars) bars.classList.remove('on');
}

function updateCamera(dt) {
  if (state.phase === 'menu' || state.phase === 'over') {
    const a = state.time * 0.075;
    camPosGoal.set(Math.cos(a) * 108, 54, Math.sin(a) * 108);
    camLookGoal.set(0, 4, 0);
    camera.position.lerp(camPosGoal, 1 - Math.exp(-dt * 2));
    camLook.lerp(camLookGoal, 1 - Math.exp(-dt * 3));
    camera.lookAt(camLook);
    camera.fov += (58 - camera.fov) * Math.min(1, dt * 4);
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

  // WHEELIE / STOPPIE cinema: low orbiting three-quarter shot that sweeps
  // to the opposite side while the world drops into slow-motion.
  if (state.stunt && p && p.alive) {
    const s = state.stunt;
    const k = THREE.MathUtils.clamp(s.t / s.dur, 0, 1);
    const e = k * k * (3 - 2 * k);
    const dx = p.dir.x, dz = p.dir.y;
    const rx = -dz, rz = dx;                 // screen-right perpendicular
    const side = s.side || 1;
    let along, lat, h;
    if (s.type === 'wheelie') {
      // front three-quarter low → around to rear three-quarter
      along = THREE.MathUtils.lerp(3.7, -2.6, e);
      lat = THREE.MathUtils.lerp(2.1, 3.0, e);
      h = THREE.MathUtils.lerp(0.78, 1.32, e);
    } else {
      // rear three-quarter low → around to front side
      along = THREE.MathUtils.lerp(-3.5, 2.5, e);
      lat = THREE.MathUtils.lerp(2.6, 2.3, e);
      h = THREE.MathUtils.lerp(0.80, 1.15, e);
    }
    camPosGoal.set(
      p.pos.x + dx * along + rx * lat * side,
      h + (p.y || 0),
      p.pos.y + dz * along + rz * lat * side
    );
    const lim = ARENA_HALF - 2.5;
    camPosGoal.x = THREE.MathUtils.clamp(camPosGoal.x, -lim, lim);
    camPosGoal.z = THREE.MathUtils.clamp(camPosGoal.z, -lim, lim);
    camLookGoal.set(
      p.pos.x + dx * along * 0.10,
      0.92 + (p.y || 0) * 0.9 + (s.type === 'wheelie' ? 0.14 : 0.04),
      p.pos.y + dz * along * 0.10
    );
    camera.position.lerp(camPosGoal, 1 - Math.exp(-dt * 5.5));
    if (camera.position.y < 0.45) camera.position.y = 0.45;
    camLook.lerp(camLookGoal, 1 - Math.exp(-dt * 9));
    camera.lookAt(camLook);
    camera.up.set(0, 1, 0);
    const targetFov = 44;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
    return;
  }

  if (p.alive) {
    const speedNorm = Math.min(1, p.speed / 39);
    const cinema = state.camMode === 'cinema';
    // Chase cam sits a little closer than old Tron-cycle framing so the
    // compact sportbike + rider stay readable in the lower third.
    const sonicOn = p.sonicTime > 0;
    const back = (cinema ? 7.6 : 4.15) + speedNorm * (cinema ? 1.6 : 0.72)
      + (p.airborne ? 0.9 : 0) + p.boostVisual * 0.28 + (sonicOn ? 0.45 : 0);
    const height = (cinema ? 2.9 : 1.70) + speedNorm * 0.16 + (p.y || 0) * 0.85
      + p.boostVisual * 0.10;
    const side = (cinema ? 2.5 : 0.42) + p.steer * (0.30 + speedNorm * 0.50);
    camPosGoal.set(
      p.pos.x - p.dir.x * back - p.dir.y * side,
      height,
      p.pos.y - p.dir.y * back + p.dir.x * side
    );
    const ahead = (cinema ? 11.5 : 8.6) + speedNorm * 4.0;
    camLookGoal.set(
      p.pos.x + p.dir.x * ahead,
      1.08 + (p.y || 0) * 0.9 + speedNorm * 0.12,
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
    const amp = 0.012 * p.boostVisual;
    camera.position.x += Math.sin(t * 0.06) * amp;
    camera.position.y += Math.cos(t * 0.075) * amp;
  }
  camera.position.y = Math.max(0.9, camera.position.y);
  camera.lookAt(camLook);
  if (p.alive) camera.rotateZ(-p.steer * 0.04 * Math.min(1, p.speed / 27));

  const targetFov = 56 + (p.alive
    ? p.boostVisual * 3.5 + Math.min(1, p.speed / 39) * 1.5 + (p.sonicTime > 0 ? 4.5 : 0)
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
      if (state.sonicTime > 0) {
        state.sonicTime = Math.max(0, state.sonicTime - dt);
      } else {
        state.sonic = Math.min(1, (state.sonic || 0) + dt * 0.016);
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

const _resVec = new THREE.Vector2();
function frame() {
  requestAnimationFrame(frame);
  const rawDt = Math.min(clock.getDelta(), 0.05);
  let dt = rawDt;

  // Dramatic slow-motion during a wheelie/stoppie; camera + bars run on real time.
  if (state.stunt) {
    state.stunt.t += rawDt;
    const pNow = localPlayer();
    if (state.stunt.t >= state.stunt.dur || !pNow || !pNow.alive || state.phase !== 'playing') {
      endStunt();
    } else if (state.stunt.t < state.stunt.slowFor) {
      dt *= 0.34;
    }
  }

  if (state.hitstop > 0) {
    state.hitstop = Math.max(0, state.hitstop - rawDt);
    dt = Math.min(dt, rawDt * 0.22);   // brief impact freeze on a deresolve
  }
  state.time += rawDt;

  if (state.mode === 'online' && state.netRole === 'guest' && state.phase === 'playing') {
    net.sendInput(readPlayerInput(0));
  }

  if (!state.paused) update(dt);
  updateFx(state.paused ? 0 : dt);
  updateWaves(state.paused ? 0 : dt);
  updateCamera(rawDt);

  arena.tick(state.time);

  // Post FX driving values
  const p = localPlayer();
  const sonicOn = !!(p && p.sonicTime > 0);
  const boostV = p ? Math.max(p.boostVisual || 0, sonicOn ? 1 : 0) : 0;
  updateSpeedLines(rawDt, state.phase === 'playing' ? p : null);
  renderer.getDrawingBufferSize(_resVec);
  gradePass.uniforms.uTime.value = state.time;
  gradePass.uniforms.uBoost.value = state.paused ? 0 : boostV;
  gradePass.uniforms.uHit.value = state.flash || 0;
  gradePass.uniforms.uRes.value.copy(_resVec);

  hud.updatePowers(powers);
  hud.updateSonic(state.sonic, state.sonicTime > 0, state.sonicTime);
  hud.update(bikes, localPlayer(), { score: state.score || 0 });
  composer.render();
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  renderer.getDrawingBufferSize(gradePass.uniforms.uRes.value);
});

frame();

// debug/test handle (harmless in normal play)
window.__dl = { state, bikes, player, localPlayer, startGame, togglePause, SPAWNS, ARENA_HALF,
  powers, tryPower, arena, hud, killBike, applyTheme, applyLayout, net, setMode, camera, scene, renderer,
  composer, bloom, gradePass, updateCamera, updateSpeedLines, beginStunt, endStunt,
  update, updateRiding, trySonic, checkCollisions };
