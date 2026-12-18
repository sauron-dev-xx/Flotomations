// Arena: shader floor, perimeter wall, ramps, tunnels, pylons and skyline.
import * as THREE from 'three';

export const ARENA_HALF = 110;
export const WALL_HEIGHT = 5.4;

export const SPAWNS = [
  { x: -62, z: 62, heading: (3 * Math.PI) / 4 },
  { x: 62, z: 62, heading: (-3 * Math.PI) / 4 },
  { x: 62, z: -62, heading: -Math.PI / 4 },
  { x: -62, z: -62, heading: Math.PI / 4 },
];

const SPAWN_COLORS = [0x46f2ff, 0xb6ff3c, 0xff3cd8, 0xff9a2e];

// Three floor finishes the desk can pick from the menu. Colours are linear
// three-vector triples because the floor shader writes them directly.
const THEMES = {
  void: {
    label: 'VOID',
    base: [0.011, 0.026, 0.045],
    grid: [0.030, 0.130, 0.165],
    major: [0.060, 0.270, 0.330],
    lane: [0.85, 0.42, 0.09],
    diagA: [0.72, 0.52, 0.20],
    diagB: [0.55, 0.28, 0.08],
    hub: [0.85, 0.62, 0.22],
    dot: [0.08, 0.24, 0.27],
    fog: 0x050810,
    bg: 0x03040a,
    skyTop: 0x02030a,
    skyBottom: 0x0b1a33,
    bloom: 0.40,
  },
  bone: {
    label: 'BONE',
    base: [0.50, 0.54, 0.57],
    grid: [0.15, 0.18, 0.20],
    major: [0.045, 0.065, 0.085],
    lane: [0.95, 0.45, 0.06],
    diagA: [0.50, 0.30, 0.10],
    diagB: [0.30, 0.20, 0.08],
    hub: [0.60, 0.35, 0.10],
    dot: [0.40, 0.40, 0.40],
    fog: 0x8b9199,
    bg: 0x747b84,
    skyTop: 0x4c535c,
    skyBottom: 0xb9c0c8,
    bloom: 0.72,
  },
  dust: {
    label: 'DUST',
    base: [0.13, 0.10, 0.07],
    grid: [0.22, 0.17, 0.11],
    major: [0.34, 0.26, 0.15],
    lane: [0.90, 0.55, 0.20],
    diagA: [0.45, 0.32, 0.16],
    diagB: [0.55, 0.20, 0.10],
    hub: [0.85, 0.50, 0.20],
    dot: [0.24, 0.19, 0.12],
    fog: 0x17120c,
    bg: 0x120e09,
    skyTop: 0x0d0906,
    skyBottom: 0x3a2a1a,
    bloom: 0.46,
  },
};
const THEME_KEYS = ['void', 'bone', 'dust'];

// Arena geometry packs — toggled at match start (props only; floor shader stays).
export const LAYOUT_DEFS = {
  classic: { label: 'CLASSIC', desc: 'Open grid · ramps · tunnels' },
  fortress: { label: 'FORTRESS', desc: 'Central citadel · choke points' },
  spiral: { label: 'SPIRAL', desc: 'Ring barriers · tight lanes' },
  dunes: { label: 'DUNES', desc: 'Scatter blocks · open skirmish' },
  stadium: { label: 'STADIUM', desc: 'Oval track · grand rings' },
};


// ---------------------------------------------------------------- floor shader

const FLOOR_VERT = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FLOOR_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uDirt;
  uniform vec3 uBase;
  uniform vec3 uGrid;
  uniform vec3 uMajor;
  uniform vec3 uLane;
  uniform vec3 uDiagA;
  uniform vec3 uDiagB;
  uniform vec3 uHub;
  uniform vec3 uDot;
  uniform vec3 uFog;
  varying vec3 vWorld;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float lineAA(float d, float w) {
    float aa = fwidth(d) * 1.2;
    return 1.0 - smoothstep(w, w + aa, d);
  }
  float grid(vec2 p, float s, float w) {
    vec2 f = abs(fract(p / s - 0.5) - 0.5) * s;
    return lineAA(min(f.x, f.y), w);
  }
  float ring(float r, float radius, float w) {
    return lineAA(abs(r - radius), w);
  }
  float hexDots(vec2 p) {
    vec2 h = vec2(14.0, 24.248);
    vec2 a = mod(p, h) - h * 0.5;
    vec2 b = mod(p - h * 0.5, h) - h * 0.5;
    float d = min(length(a), length(b));
    return lineAA(d, 0.10);
  }

  void main() {
    vec2 p = vWorld.xz;
    float r = length(p);

    vec3 col = uBase;

    // dirt theme only — subtle
    float blot = smoothstep(0.55, 0.9, hash21(floor(p * 0.06)));
    col = mix(col, uBase * 1.35, blot * uDirt * 0.3);

    // ONE clean grid only (major) — no fine lattice / hex / diagonals clutter
    col = mix(col, uGrid, grid(p, 16.0, 0.028) * 0.4);
    col = mix(col, uMajor, grid(p, 40.0, 0.05) * 0.85);

    // single soft perimeter guide (no double rail, no dash noise)
    float m = max(abs(p.x), abs(p.y));
    col = mix(col, uLane, lineAA(abs(m - 94.0), 0.9) * 0.55);

    // one calm center ring
    col = mix(col, uHub, ring(r, 24.0, 0.08) * 0.55);

    // soft distance falloff
    col = mix(col, uFog, smoothstep(98.0, 145.0, m) * 0.45);
    float camDist = distance(vWorld.xz, cameraPosition.xz);
    col = mix(col, uFog, smoothstep(110.0, 250.0, camDist) * 0.65);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// ---------------------------------------------------------------- ramps / tunnels

const RAMPS = [
  { x: -42, z: 4, w: 13, len: 20, h: 2.9, dir: 1 },
  { x: 42, z: -4, w: 13, len: 20, h: 2.9, dir: -1 },
];

// Climbable banked walls — quarter-pipe strips along the perimeter.
// side: 'x'|'z', sign: which wall, along0/along1: range on the other axis,
// depth: how far the bank extends inward, height: lip height.
const BANKS = [
  { side: 'x', sign: -1, along0: -55, along1: -10, depth: 14, height: 5.5 },
  { side: 'x', sign: -1, along0: 10, along1: 55, depth: 14, height: 5.5 },
  { side: 'x', sign: 1, along0: -55, along1: -10, depth: 14, height: 5.5 },
  { side: 'x', sign: 1, along0: 10, along1: 55, depth: 14, height: 5.5 },
  { side: 'z', sign: -1, along0: -40, along1: 40, depth: 16, height: 6.0 },
  { side: 'z', sign: 1, along0: -40, along1: 40, depth: 16, height: 6.0 },
];

function makeRampBody(w, len, h) {
  const W = w / 2;
  const pos = new Float32Array([
    -W, 0, 0,      // 0 base start left
    W, 0, 0,       // 1 base start right
    W, 0, len,     // 2 base end right
    -W, 0, len,    // 3 base end left
    -W, h, len,    // 4 top end left
    W, h, len,     // 5 top end right
  ]);
  const idx = [
    0, 1, 5, 0, 5, 4,      // slope
    3, 4, 5, 3, 5, 2,      // vertical face at the top
    0, 4, 3,               // left side
    1, 2, 5,               // right side
    0, 3, 2, 0, 2, 1,      // bottom
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildRamp(ramp) {
  const group = new THREE.Group();
  group.position.set(ramp.x, 0, ramp.z);
  if (ramp.dir < 0) group.rotation.y = Math.PI;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x0a1322, metalness: 0.85, roughness: 0.32,
    emissive: 0x081a26, emissiveIntensity: 0.8, side: THREE.DoubleSide,
  });
  const body = new THREE.Mesh(makeRampBody(ramp.w, ramp.len, ramp.h), bodyMat);
  group.add(body);

  const railMat = new THREE.MeshStandardMaterial({
    color: 0x04070d, emissive: 0xffb347, emissiveIntensity: 2.6,
    metalness: 0.5, roughness: 0.3,
  });
  const slope = Math.atan2(ramp.h, ramp.len);
  const railLen = Math.hypot(ramp.len, ramp.h) * 0.98;
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, railLen), railMat);
    rail.position.set(sx * (ramp.w / 2 - 0.12), ramp.h / 2 + 0.08, ramp.len / 2);
    rail.rotation.x = -slope;
    group.add(rail);
  }

  // chevrons on the slope
  for (let i = 1; i <= 4; i++) {
    const t = i / 5;
    const chev = new THREE.Mesh(new THREE.BoxGeometry(ramp.w * 0.55, 0.03, 0.55), railMat);
    chev.position.set(0, t * ramp.h + 0.04, t * ramp.len);
    chev.rotation.x = -slope;
    group.add(chev);
  }

  // lip at the take-off edge
  const lip = new THREE.Mesh(new THREE.BoxGeometry(ramp.w, 0.16, 0.22), railMat);
  lip.position.set(0, ramp.h + 0.02, ramp.len);
  group.add(lip);

  // outline the side triangles so the wedge never reads as a floating slab
  for (const sx of [-1, 1]) {
    const foot = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.07, ramp.len), railMat);
    foot.position.set(sx * (ramp.w / 2 + 0.02), 0.04, ramp.len / 2);
    group.add(foot);
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, ramp.h, 0.07), railMat);
    back.position.set(sx * (ramp.w / 2 + 0.02), ramp.h / 2, ramp.len);
    group.add(back);
  }

  return group;
}

function buildTunnel(len = 28, radius = 7.4) {
  const group = new THREE.Group();
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x04070d, emissive: 0x2fd0e8, emissiveIntensity: 1.1,
    metalness: 0.5, roughness: 0.3,
  });
  const curve = new THREE.CatmullRomCurve3(
    Array.from({ length: 25 }, (_, i) => {
      const a = Math.PI - (i / 24) * Math.PI;
      return new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0);
    })
  );

  // An open rib cage, not a solid tube: the chase camera drives through it,
  // and a closed shell turned the whole screen black from the inside.
  const ribGeo = new THREE.TubeGeometry(curve, 36, 0.07, 6, false);
  for (let z = -len / 2; z <= len / 2 + 0.001; z += 3.2) {
    const rib = new THREE.Mesh(ribGeo, rimMat);
    rib.position.z = z;
    group.add(rib);
  }

  // low side plinths with a light rail along the top
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x081420, metalness: 0.8, roughness: 0.4,
    emissive: 0x0a2e40, emissiveIntensity: 0.7,
  });
  const stripMat = new THREE.MeshBasicMaterial({
    color: 0x46f2ff, transparent: true, opacity: 0.4,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  for (const sx of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.1, len), wallMat);
    wall.position.set(sx * radius, 0.55, 0);
    group.add(wall);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, len * 0.96), stripMat);
    strip.position.set(sx * radius, 1.12, 0);
    group.add(strip);
  }

  const topStrip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, len * 0.96), stripMat);
  topStrip.position.set(0, radius + 0.05, 0);
  group.add(topStrip);

  const glow = new THREE.PointLight(0x46f2ff, 22, 24, 2);
  glow.position.set(0, radius - 1.2, 0);
  group.add(glow);

  // side pillars
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x0a1424, metalness: 0.8, roughness: 0.4 });
  for (const sx of [-1, 1]) {
    for (const z of [-len / 2 + 1, len / 2 - 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.2, 1.0), pillarMat);
      pillar.position.set(sx * (radius + 0.8), 2.1, z);
      group.add(pillar);
    }
  }
  return group;
}

// ----------------------------------------------------------------


function makeBarrierMat(emissive = 0x46f2ff) {
  return new THREE.MeshStandardMaterial({
    color: 0x070c16, metalness: 0.92, roughness: 0.32,
    emissive, emissiveIntensity: 1.4,
  });
}

function buildLayoutProps(name) {
  const g = new THREE.Group();
  g.name = 'layoutProps';
  const matA = makeBarrierMat(0x46f2ff);
  const matB = makeBarrierMat(0xff3cd8);
  const matC = makeBarrierMat(0xff9a2e);
  const glow = (emissive) => new THREE.MeshBasicMaterial({
    color: emissive, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });

  const box = (w, h, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    g.add(m);
    // top neon edge
    const edge = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, 0.08, d * 1.02), glow(mat.emissive?.getHex?.() || 0x46f2ff));
    edge.position.set(x, y + h / 2, z);
    g.add(edge);
    return m;
  };

  if (name === 'fortress') {
    // central square citadel with gates
    const s = 22, h = 4.2;
    box(s * 2, h, 2.2, 0, h / 2, -s, matA);
    box(s * 2, h, 2.2, 0, h / 2, s, matA);
    box(2.2, h, s * 2 - 8, -s, h / 2, 0, matB);
    box(2.2, h, s * 2 - 8, s, h / 2, 0, matB);
    // inner pillars
    for (const [x, z] of [[-12, -12], [12, -12], [-12, 12], [12, 12]]) {
      box(2.4, 7, 2.4, x, 3.5, z, matC);
    }
  } else if (name === 'spiral') {
    // concentric broken rings of barriers
    for (let ring = 0; ring < 3; ring++) {
      const R = 28 + ring * 22;
      const segs = 6 + ring * 2;
      for (let i = 0; i < segs; i++) {
        if (i % 3 === ring % 2) continue; // gaps
        const a0 = (i / segs) * Math.PI * 2;
        const x = Math.cos(a0) * R, z = Math.sin(a0) * R;
        const m = box(14 - ring * 2, 3.2, 2.0, x, 1.6, z, ring % 2 ? matA : matB);
        m.rotation.y = -a0;
      }
    }
  } else if (name === 'dunes') {
    // scatter low blocks
    const spots = [
      [-40, -20], [-25, 35], [30, -40], [45, 15], [-50, 50],
      [20, 45], [-15, -45], [55, -25], [-35, 10], [10, -15],
      [-60, -5], [5, 60], [38, 38], [-42, -42],
    ];
    spots.forEach(([x, z], i) => {
      const h = 2.2 + (i % 4) * 1.1;
      box(4 + (i % 3) * 2, h, 4 + ((i + 1) % 3) * 2, x, h / 2, z, i % 2 ? matA : matC);
    });
  } else if (name === 'stadium') {
    // oval inner rail
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2;
      const rx = 48, rz = 62;
      const x = Math.cos(a0) * rx, z = Math.sin(a0) * rz;
      if (i % 4 === 0) continue; // gate gaps at cardinals
      const m = box(10, 2.8, 1.8, x, 1.4, z, matA);
      m.rotation.y = -a0;
    }
    // center podium
    box(10, 1.2, 10, 0, 0.6, 0, matB);
    box(4, 5, 4, 0, 2.5, 0, matC);
  }
  // classic: no extra props (ramps/tunnels already in base)
  return g;
}


export function buildArena(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // ---------- floor ----------
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x03060d, metalness: 0.92, roughness: 0.38,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.03;
  group.add(floor);

  const shaderUniforms = {
    uTime: { value: 0 },
    uDirt: { value: 0 },
    uBase: { value: new THREE.Vector3() },
    uGrid: { value: new THREE.Vector3() },
    uMajor: { value: new THREE.Vector3() },
    uLane: { value: new THREE.Vector3() },
    uDiagA: { value: new THREE.Vector3() },
    uDiagB: { value: new THREE.Vector3() },
    uHub: { value: new THREE.Vector3() },
    uDot: { value: new THREE.Vector3() },
    uFog: { value: new THREE.Vector3() },
  };
  const shaderFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA_HALF * 2, ARENA_HALF * 2),
    new THREE.ShaderMaterial({
      uniforms: shaderUniforms,
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
    })
  );
  shaderFloor.rotation.x = -Math.PI / 2;
  shaderFloor.position.y = 0;
  group.add(shaderFloor);

  // ---------- perimeter wall ----------
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x070c18, metalness: 0.95, roughness: 0.3,
    emissive: 0x0a4f66, emissiveIntensity: 0.5,
  });
  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0x0a1420, metalness: 0.7, roughness: 0.4,
    emissive: 0x5ef0ff, emissiveIntensity: 3.2,
  });
  const wallLen = ARENA_HALF * 2 + 2;
  const sides = [
    { x: 0, z: -ARENA_HALF, rot: 0 },
    { x: 0, z: ARENA_HALF, rot: 0 },
    { x: -ARENA_HALF, z: 0, rot: Math.PI / 2 },
    { x: ARENA_HALF, z: 0, rot: Math.PI / 2 },
  ];
  for (const s of sides) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(wallLen, WALL_HEIGHT, 1.2), wallMat);
    w.position.set(s.x, WALL_HEIGHT / 2, s.z);
    w.rotation.y = s.rot;
    group.add(w);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(wallLen, 0.14, 1.3), edgeMat);
    rail.position.set(s.x, WALL_HEIGHT, s.z);
    rail.rotation.y = s.rot;
    group.add(rail);

    const floorRail = new THREE.Mesh(new THREE.BoxGeometry(wallLen, 0.05, 1.4), edgeMat);
    floorRail.position.set(s.x, 0.06, s.z);
    floorRail.rotation.y = s.rot;
    group.add(floorRail);
  }

  // ---------- pylons ----------
  const pylonBody = new THREE.MeshStandardMaterial({ color: 0x0b1220, metalness: 0.9, roughness: 0.35 });
  const pylonGlowA = new THREE.MeshStandardMaterial({ color: 0x050a12, emissive: 0x46f2ff, emissiveIntensity: 3 });
  const pylonGlowB = new THREE.MeshStandardMaterial({ color: 0x050a12, emissive: 0xff3cd8, emissiveIntensity: 3 });
  const pylonCount = 10;
  for (let i = 0; i < pylonCount; i++) {
    const t = (i / pylonCount) * Math.PI * 2;
    const c = Math.cos(t), sn = Math.sin(t);
    const m = Math.max(Math.abs(c), Math.abs(sn));
    const px = (c / m) * (ARENA_HALF - 4);
    const pz = (sn / m) * (ARENA_HALF - 4);
    if (Math.hypot(px, pz) < 20) continue;
    const h = 7 + (i % 3) * 2.4;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.2, h, 1.2), pylonBody);
    body.position.set(px, h / 2, pz);
    group.add(body);

    const glowMat = i % 2 ? pylonGlowA : pylonGlowB;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, h * 0.86, 1.28), glowMat);
    strip.position.set(px, h / 2, pz);
    group.add(strip);
    const strip2 = new THREE.Mesh(new THREE.BoxGeometry(1.28, h * 0.86, 0.16), glowMat);
    strip2.position.set(px, h / 2, pz);
    group.add(strip2);
  }

  // ---------- corner monoliths ----------
  for (let i = 0; i < 4; i++) {
    const sx = i < 2 ? -1 : 1;
    const sz = i % 2 === 0 ? -1 : 1;
    const x = sx * (ARENA_HALF + 7), z = sz * (ARENA_HALF + 7);
    const h = 26;
    const mono = new THREE.Mesh(
      new THREE.BoxGeometry(9, h, 9),
      new THREE.MeshStandardMaterial({ color: 0x070b14, metalness: 0.9, roughness: 0.5 })
    );
    mono.position.set(x, h / 2, z);
    group.add(mono);
    const glow = new THREE.Mesh(
      new THREE.BoxGeometry(9.2, 0.35, 9.2),
      new THREE.MeshBasicMaterial({ color: 0x6ff2ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending })
    );
    glow.position.set(x, h - 3, z);
    group.add(glow);
  }

  // ---------- floating hoops ----------
  const hoops = [];
  const hoopSpots = [
    { x: -58, z: -14, color: 0x46f2ff, r: 8 },
    { x: 58, z: 14, color: 0xff3cd8, r: 8 },
    { x: 6, z: 62, color: 0xb6ff3c, r: 6 },
    { x: -6, z: -62, color: 0xff9a2e, r: 6 },
  ];
  for (const s of hoopSpots) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x040810, metalness: 0.6, roughness: 0.4,
      emissive: s.color, emissiveIntensity: 2.1,
    });
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(s.r, 0.14, 6, 32), mat);
    hoop.position.set(s.x, 17 + s.r * 0.2, s.z);
    hoop.rotation.y = Math.random() * Math.PI;
    group.add(hoop);
    hoops.push({ mesh: hoop, speed: 0.15 + Math.random() * 0.2, phase: Math.random() * 6.28, baseY: hoop.position.y });
  }

  // ---------- ramps ----------
  {
    for (const ramp of RAMPS) group.add(buildRamp(ramp));

    // landing marks beyond each ramp: short amber chevrons, not hoops
    const landingMat = new THREE.MeshBasicMaterial({
      color: 0xffb347, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    for (const ramp of RAMPS) {
      const dirSign = ramp.dir > 0 ? 1 : -1;
      for (let i = 0; i < 3; i++) {
        const chev = new THREE.Mesh(
          new THREE.BoxGeometry(ramp.w * 0.62, 0.03, 0.45), landingMat);
        chev.position.set(ramp.x, 0.03,
          ramp.z + dirSign * (ramp.len + 6 + i * 2.2));
        group.add(chev);
      }
    }

    // ---------- tunnels on the perimeter lane ----------
    const tunnelA = buildTunnel(28, 7.4);
    tunnelA.rotation.y = Math.PI / 2;
    tunnelA.position.set(0, 0, 90);
    group.add(tunnelA);
    const tunnelB = buildTunnel(28, 7.4);
    tunnelB.rotation.y = Math.PI / 2;
    tunnelB.position.set(0, 0, -90);
    group.add(tunnelB);
  }

  // ---------- climbable banked walls (visual) ----------
  {
    const bankMat = new THREE.MeshStandardMaterial({
      color: 0x0a121c, metalness: 0.9, roughness: 0.35,
      emissive: 0x123040, emissiveIntensity: 0.45,
    });
    const lipMat = new THREE.MeshBasicMaterial({
      color: 0x46f2ff, transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    for (const bank of BANKS) {
      // Approximate bank as a rotated slab (ramp toward the wall)
      const len = bank.along1 - bank.along0;
      const mid = (bank.along0 + bank.along1) * 0.5;
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(
          bank.side === 'x' ? bank.depth : len,
          0.35,
          bank.side === 'x' ? len : bank.depth
        ),
        bankMat
      );
      // tilt up toward wall
      const angle = Math.atan2(bank.height, bank.depth);
      if (bank.side === 'x') {
        const wallX = bank.sign * ARENA_HALF;
        const inward = wallX - bank.sign * bank.depth * 0.5;
        slab.position.set(inward, bank.height * 0.35, mid);
        slab.rotation.z = -bank.sign * angle;
      } else {
        const wallZ = bank.sign * ARENA_HALF;
        const inward = wallZ - bank.sign * bank.depth * 0.5;
        slab.position.set(mid, bank.height * 0.35, inward);
        slab.rotation.x = bank.sign * angle;
      }
      group.add(slab);
      // neon lip at top of bank near wall
      const lip = new THREE.Mesh(
        new THREE.BoxGeometry(
          bank.side === 'x' ? 0.2 : len * 0.98,
          0.12,
          bank.side === 'x' ? len * 0.98 : 0.2
        ),
        lipMat
      );
      if (bank.side === 'x') {
        lip.position.set(bank.sign * (ARENA_HALF - 0.8), bank.height + 0.2, mid);
      } else {
        lip.position.set(mid, bank.height + 0.2, bank.sign * (ARENA_HALF - 0.8));
      }
      group.add(lip);
    }
  }


  // ---------- distant city ----------
  const cityMat = new THREE.MeshStandardMaterial({ color: 0x070a14, metalness: 0.55, roughness: 0.9 });
  const cityGlow = new THREE.MeshBasicMaterial({ color: 0x2a8fb8, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending });
  for (let i = 0; i < 18; i++) {
    const a = (i / 64) * Math.PI * 2 + Math.random() * 0.07;
    const radius = 210 + Math.random() * 70;
    const w = 10 + Math.random() * 22;
    const d = 10 + Math.random() * 22;
    const h = 18 + Math.random() * 90;
    const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), cityMat);
    b.position.set(x, h / 2 - 4, z);
    b.rotation.y = Math.random() * Math.PI;
    group.add(b);
    if (i % 3 === 0) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, 0.5, d * 1.02), cityGlow);
      cap.position.set(x, h - 3, z);
      cap.rotation.y = b.rotation.y;
      group.add(cap);
    }
  }

  // ---------- sky dome ----------
  const skyGeo = new THREE.SphereGeometry(430, 32, 16);
  const skyUniforms = {
    top: { value: new THREE.Color(0x02030a) },
    bottom: { value: new THREE.Color(0x0b1a33) },
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: 'varying float vY; void main(){ vY = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying float vY;\n' +
      'void main(){ float t = smoothstep(-0.15, 0.55, vY); gl_FragColor = vec4(mix(bottom, top, t), 1.0); }',
  });
  group.add(new THREE.Mesh(skyGeo, skyMat));

  scene.fog = new THREE.FogExp2(0x050810, 0.0042);

  let themeName = 'void';
  function setTheme(name) {
    const key = THEME_KEYS.includes(name) ? name : 'void';
    const t = THEMES[key];
    themeName = key;
    shaderUniforms.uBase.value.fromArray(t.base);
    shaderUniforms.uGrid.value.fromArray(t.grid);
    shaderUniforms.uMajor.value.fromArray(t.major);
    shaderUniforms.uLane.value.fromArray(t.lane);
    shaderUniforms.uDiagA.value.fromArray(t.diagA);
    shaderUniforms.uDiagB.value.fromArray(t.diagB);
    shaderUniforms.uHub.value.fromArray(t.hub);
    shaderUniforms.uDot.value.fromArray(t.dot);
    shaderUniforms.uFog.value.fromArray([
      ((t.fog >> 16) & 255) / 255,
      ((t.fog >> 8) & 255) / 255,
      (t.fog & 255) / 255,
    ]);
    shaderUniforms.uDirt.value = key === 'dust' ? 1 : 0;
    scene.fog.color.setHex(t.fog);
    scene.background.setHex(t.bg);
    skyUniforms.top.value.setHex(t.skyTop);
    skyUniforms.bottom.value.setHex(t.skyBottom);
    return { name: key, label: t.label, bloom: t.bloom };
  }
  setTheme('void');

  // ---------- spawn pads ----------
  for (let i = 0; i < SPAWNS.length; i++) {
    const s = SPAWNS[i];
    const color = SPAWN_COLORS[i % SPAWN_COLORS.length];
    const pad = new THREE.Mesh(
      new THREE.RingGeometry(4.4, 5.2, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(s.x, 0.04, s.z);
    group.add(pad);

    const chev = new THREE.Mesh(
      new THREE.RingGeometry(1.0, 1.5, 20, 1, 0, Math.PI),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false })
    );
    chev.rotation.x = -Math.PI / 2;
    chev.rotation.z = s.heading;
    chev.position.set(s.x + Math.sin(s.heading) * 3.6, 0.05, s.z + Math.cos(s.heading) * 3.6);
    group.add(chev);
  }

  function groundAt(x, z) {
    let best = { h: 0, slope: 0, ramp: null, bank: null };

    for (const ramp of RAMPS) {
      if (Math.abs(x - ramp.x) > ramp.w / 2) continue;
      let t;
      if (ramp.dir > 0) {
        if (z < ramp.z || z > ramp.z + ramp.len) continue;
        t = (z - ramp.z) / ramp.len;
      } else {
        if (z < ramp.z - ramp.len || z > ramp.z) continue;
        t = (ramp.z - z) / ramp.len;
      }
      const h = Math.max(0, Math.min(1, t)) * ramp.h;
      if (h >= best.h) best = { h, slope: ramp.h / ramp.len, ramp, bank: null };
    }

    // Climbable banks: height rises as you ride toward the outer wall.
    for (const bank of BANKS) {
      let along, distIn;
      if (bank.side === 'x') {
        along = z;
        // distance from inner edge of bank toward the wall (0 at inner, depth at wall)
        if (bank.sign < 0) distIn = ( -ARENA_HALF + bank.depth) - x;
        else distIn = x - (ARENA_HALF - bank.depth);
      } else {
        along = x;
        if (bank.sign < 0) distIn = (-ARENA_HALF + bank.depth) - z;
        else distIn = z - (ARENA_HALF - bank.depth);
      }
      if (along < bank.along0 || along > bank.along1) continue;
      if (distIn < 0 || distIn > bank.depth) continue;
      const t = distIn / bank.depth;
      // smooth ease-in bank (quarter-pipe feel)
      const h = t * t * bank.height;
      const slope = (2 * t * bank.height) / bank.depth;
      if (h >= best.h) best = { h, slope, ramp: null, bank };
    }

    return best;
  }

  // layout props root (swapped by setLayout)
  let layoutName = 'classic';
  let layoutGroup = buildLayoutProps('classic');
  group.add(layoutGroup);

  function setLayout(name) {
    if (!LAYOUT_DEFS[name]) name = 'classic';
    if (layoutGroup) {
      group.remove(layoutGroup);
      layoutGroup.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose?.());
          else o.material.dispose?.();
        }
      });
    }
    layoutName = name;
    layoutGroup = buildLayoutProps(name);
    group.add(layoutGroup);
    return LAYOUT_DEFS[name];
  }

  return {
    group,
    groundAt,
    setTheme,
    getTheme: () => themeName,
    themes: THEMES,
    setLayout,
    getLayout: () => layoutName,
    layouts: LAYOUT_DEFS,
    tick(t) {
      shaderUniforms.uTime.value = t;
      // cheap hoop spin — no sin allocation thrash
      for (const h of hoops) {
        h.mesh.rotation.y += h.speed * 0.016;
        h.mesh.position.y = h.baseY + Math.sin(t * 0.6 + h.phase) * 1.2;
      }
    },
  };
}
