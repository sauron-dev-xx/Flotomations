// Arena: shader floor, perimeter wall, ramps, tunnels, pylons and skyline.
import * as THREE from 'three';

export const ARENA_HALF = 140;
export const WALL_HEIGHT = 8.6;

// Eight spawn gates around the ring, all facing the centre.
export const SPAWNS = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2 + Math.PI / 4;
  const r = ARENA_HALF * 0.58;
  const x = Math.cos(a) * r;
  const z = Math.sin(a) * r;
  return { x, z, heading: Math.atan2(-x, -z) };
});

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
    bloom: 1.05,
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
    bloom: 1.22,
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
    bloom: 1.10,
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
  uniform float uHalf;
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
    col = mix(col, uGrid, grid(p, 16.0, 0.028) * 0.55);
    col = mix(col, uMajor, grid(p, 40.0, 0.05) * 1.0);

    // single soft perimeter guide (no double rail, no dash noise)
    float m = max(abs(p.x), abs(p.y));
    col = mix(col, uLane, lineAA(abs(m - (uHalf - 16.0)), 0.9) * 0.55);

    // one calm center ring
    col = mix(col, uHub, ring(r, 24.0, 0.08) * 0.55);

    // Wet-night sheen: grazing reflections, slow puddle ripples and soft
    // city-colour streaks make the grid read as rain-slick asphalt/concrete.
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float grazing = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 3.0);
    float puddle = 0.55 + 0.45 * sin(p.x * 0.13 + p.y * 0.09)
                             * sin(p.y * 0.11 - p.x * 0.05);
    float sheenMix = 0.5 + 0.5 * sin(p.x * 0.031 + sin(p.y * 0.037) * 1.6);
    float ripple = sin(p.x * 0.35 + p.y * 0.22 + uTime * 0.55)
                 * sin(p.y * 0.41 - uTime * 0.37);
    vec3 sheenCol = mix(vec3(0.012, 0.045, 0.078),
                        vec3(0.048, 0.022, 0.078),
                        smoothstep(0.30, 0.80, sheenMix));
    col += sheenCol * (grazing * (0.45 + puddle * 0.55)
                     + ripple * 0.012 * (0.4 + grazing));
    float streak = pow(max(0.0, sin(p.x * 0.04 + p.y * 0.018 + uTime * 0.025)), 24.0);
    col += vec3(0.018, 0.065, 0.088) * streak * grazing * 0.65;

    // soft distance falloff
    col = mix(col, uFog, smoothstep(uHalf - 12.0, uHalf + 36.0, m) * 0.45);
    float camDist = distance(vWorld.xz, cameraPosition.xz);
    col = mix(col, uFog, smoothstep(uHalf, uHalf + 150.0, camDist) * 0.65);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// ---------------------------------------------------------------- ramps / tunnels

// Eight symmetric ridge ramps kept in the central zone, clear of the wall
// banks and off the eight spawn lanes — launchable from either direction.
const RAMPS = [
  { x: 52, z: 26, w: 13, len: 28, h: 4.6, axis: 'x' },
  { x: -52, z: 26, w: 13, len: 28, h: 4.6, axis: 'x' },
  { x: 52, z: -26, w: 13, len: 28, h: 4.6, axis: 'x' },
  { x: -52, z: -26, w: 13, len: 28, h: 4.6, axis: 'x' },
  { x: 26, z: 52, w: 13, len: 28, h: 4.6, axis: 'z' },
  { x: -26, z: 52, w: 13, len: 28, h: 4.6, axis: 'z' },
  { x: 26, z: -52, w: 13, len: 28, h: 4.6, axis: 'z' },
  { x: -26, z: -52, w: 13, len: 28, h: 4.6, axis: 'z' },
];

// Climbable banked walls — continuous quarter-pipes around all four walls.
// side: 'x'|'z', sign: which wall, along0/along1: range on the other axis,
// depth: how far the bank extends inward, height: lip height.
const BANKS = [
  { side: 'x', sign: -1, along0: -96, along1: 96, depth: 16, height: 6.2 },
  { side: 'x', sign: 1, along0: -96, along1: 96, depth: 16, height: 6.2 },
  { side: 'z', sign: -1, along0: -96, along1: 96, depth: 18, height: 6.8 },
  { side: 'z', sign: 1, along0: -96, along1: 96, depth: 18, height: 6.8 },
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

function buildRampHalf(w, len, h) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x16283c, metalness: 0.45, roughness: 0.46,
    envMapIntensity: 1.0, emissive: 0x081a26, emissiveIntensity: 0.45,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(makeRampBody(w, len, h), bodyMat));

  const railMat = new THREE.MeshStandardMaterial({
    color: 0x0a1624, emissive: 0x9fe8ff, emissiveIntensity: 1.9,
    metalness: 0.35, roughness: 0.35,
  });
  const warmMat = new THREE.MeshStandardMaterial({
    color: 0x141008, emissive: 0xffb454, emissiveIntensity: 1.4,
    metalness: 0.3, roughness: 0.35,
  });

  const slope = Math.atan2(h, len);
  const railLen = Math.hypot(len, h) * 0.98;
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, railLen), railMat);
    rail.position.set(sx * (w / 2 - 0.12), h / 2 + 0.08, len / 2);
    rail.rotation.x = -slope;
    group.add(rail);
  }

  // V-chevrons pointing up the slope (amber hazard accents).
  for (let i = 1; i <= 4; i++) {
    const t = i / 5;
    for (const sx of [-1, 1]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.20, 0.025, 0.10), warmMat);
      bar.position.set(sx * w * 0.14, t * h + 0.05, t * len);
      bar.rotation.y = sx * 0.5;
      bar.rotation.x = -slope;
      group.add(bar);
    }
  }
  return group;
}

function buildRamp(ramp) {
  const group = new THREE.Group();
  group.position.set(ramp.x, 0, ramp.z);
  if (ramp.axis === 'x') group.rotation.y = Math.PI / 2;
  const half = ramp.len / 2;

  const first = buildRampHalf(ramp.w, half, ramp.h);
  first.position.z = -half;
  group.add(first);

  const second = buildRampHalf(ramp.w, half, ramp.h);
  second.rotation.y = Math.PI;
  second.position.z = half;
  group.add(second);

  // Glowing crest seam across the peak.
  const crestMat = new THREE.MeshStandardMaterial({
    color: 0x0a1624, emissive: 0x9fe8ff, emissiveIntensity: 2.1,
    metalness: 0.3, roughness: 0.35,
  });
  const crest = new THREE.Mesh(new THREE.BoxGeometry(ramp.w * 0.94, 0.07, 0.14), crestMat);
  crest.position.set(0, ramp.h + 0.04, 0);
  group.add(crest);
  return group;
}

/** Proper solid quarter-pipe bank: curved riding surface + neon curve lines. */
function buildBank(bank) {
  const group = new THREE.Group();
  const len = bank.along1 - bank.along0;
  const mid = (bank.along0 + bank.along1) * 0.5;
  const depth = bank.depth;
  const height = bank.height;

  // Local X = inward from the floor seam to the wall, Y = up, Z = along.
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(depth, 0);
  shape.lineTo(depth, height);
  const STEPS = 22;
  for (let i = STEPS - 1; i >= 0; i--) {
    const u = i / STEPS;
    shape.lineTo(u * depth, u * u * height);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: len,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.10,
    bevelSize: 0.06,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -len / 2);
  geo.computeVertexNormals();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x182c43, metalness: 0.35, roughness: 0.5,
    clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.9,
    emissive: 0x081a28, emissiveIntensity: 0.45, side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(geo, bodyMat));

  // Two glowing lanes that follow the actual riding curve.
  const curveMats = [0x46f2ff, 0xff3cd8].map((c) =>
    new THREE.MeshStandardMaterial({
      color: 0x040810, emissive: c, emissiveIntensity: 2.4,
      metalness: 0.3, roughness: 0.35,
    })
  );
  for (const [idx, zOff] of [[0, -len * 0.24], [1, len * 0.24]]) {
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      pts.push(new THREE.Vector3(u * depth, u * u * height + 0.095, zOff));
    }
    const lane = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.060, 6, false),
      curveMats[idx]
    );
    group.add(lane);
  }

  // Steel panel seams across the curve so the quarter-pipe reads as built.
  const seamMat = new THREE.MeshStandardMaterial({
    color: 0x4b647f, metalness: 0.9, roughness: 0.38, envMapIntensity: 1.2,
  });
  for (const fract of [-0.36, -0.12, 0.12, 0.36]) {
    const zOff = len * fract;
    const seamPts = [];
    for (let i = 0; i <= 18; i++) {
      const u = i / 18;
      seamPts.push(new THREE.Vector3(u * depth, u * u * height + 0.065, zOff));
    }
    const seam = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPts), 24, 0.040, 6, false),
      seamMat
    );
    group.add(seam);
  }

  // Bright lip along the wall edge.
  const lipMat = new THREE.MeshStandardMaterial({
    color: 0x040810, emissive: 0x9df4ff, emissiveIntensity: 2.3,
    metalness: 0.3, roughness: 0.3,
  });
  const lip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, len * 0.98), lipMat);
  lip.position.set(depth - 0.04, height + 0.10, 0);
  group.add(lip);

  // Structural ribs under the curve at both ends.
  const ribMat = new THREE.MeshStandardMaterial({
    color: 0x131b28, metalness: 0.9, roughness: 0.4,
  });
  for (const zOff of [-len * 0.49, len * 0.49]) {
    for (let k = 1; k <= 3; k++) {
      const u = k / 4;
      const h = u * u * height;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.5, h, 0.45), ribMat);
      rib.position.set(u * depth, h / 2, zOff);
      group.add(rib);
    }
  }

  if (bank.side === 'x') {
    group.position.set(bank.sign * (ARENA_HALF - depth), 0, mid);
    group.rotation.y = bank.sign > 0 ? 0 : Math.PI;
  } else {
    group.position.set(mid, 0, bank.sign * (ARENA_HALF - depth));
    group.rotation.y = -bank.sign * Math.PI / 2;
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

  // Clean barrier kit: dark steel body, aligned cap, top seam and side ribs.
  // Built as a Group so rotation moves body + cap + lights together.
  const barrierBodyMat = new THREE.MeshStandardMaterial({
    color: 0x1b2d42, metalness: 0.5, roughness: 0.48,
    envMapIntensity: 1.1, emissive: 0x081826, emissiveIntensity: 0.45,
  });
  const barrierTrimMat = new THREE.MeshStandardMaterial({
    color: 0x3e5b7c, metalness: 0.78, roughness: 0.34,
    envMapIntensity: 1.2, emissive: 0x0a1a28, emissiveIntensity: 0.3,
  });
  const barrierLightMat = new THREE.MeshStandardMaterial({
    color: 0x0a1624, emissive: 0x9fe8ff, emissiveIntensity: 1.9,
    metalness: 0.3, roughness: 0.35,
  });
  const barrierWarmMat = new THREE.MeshStandardMaterial({
    color: 0x141008, emissive: 0xffb454, emissiveIntensity: 1.35,
    metalness: 0.3, roughness: 0.35,
  });

  const box = (w, h, d, x, y, z, mat) => {
    const unit = new THREE.Group();
    unit.position.set(x, y, z);

    // Dark steel body.
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), barrierBodyMat);
    unit.add(body);

    // Base plinth.
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.20, 0.22, d + 0.20), barrierTrimMat);
    plinth.position.y = -h / 2 + 0.11;
    unit.add(plinth);

    // Aligned top cap.
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.16, 0.16, d + 0.16), barrierTrimMat);
    cap.position.y = h / 2 + 0.08;
    unit.add(cap);

    // Aligned top light seam, inset inside the cap.
    const longX = w >= d;
    const topLight = new THREE.Mesh(
      longX
        ? new THREE.BoxGeometry(w * 0.92, 0.045, Math.min(0.16, d * 0.45))
        : new THREE.BoxGeometry(Math.min(0.16, w * 0.45), 0.045, d * 0.92),
      barrierLightMat
    );
    topLight.position.y = h / 2 + 0.18;
    unit.add(topLight);

    // Hazard accent near the base on both long faces.
    const hy = -h / 2 + Math.min(0.55, h * 0.28);
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(
        longX
          ? new THREE.BoxGeometry(w * 0.78, 0.035, 0.045)
          : new THREE.BoxGeometry(0.045, 0.035, d * 0.78),
        barrierWarmMat
      );
      if (longX) strip.position.set(0, hy, s * (d / 2 + 0.025));
      else strip.position.set(s * (w / 2 + 0.025), hy, 0);
      unit.add(strip);
    }

    // Panel ribs wrapping the body.
    const ribs = Math.max(2, Math.round(Math.max(w, d) / 4.5));
    for (let i = 0; i < ribs; i++) {
      const t = (i + 0.5) / ribs - 0.5;
      const rib = new THREE.Mesh(
        longX
          ? new THREE.BoxGeometry(0.16, h * 0.72, d + 0.08)
          : new THREE.BoxGeometry(w + 0.08, h * 0.72, 0.16),
        barrierTrimMat
      );
      if (longX) rib.position.set(t * w, 0.04, 0);
      else rib.position.set(0, 0.04, t * d);
      unit.add(rib);
    }

    unit.userData.collider = { x, z, hw: w / 2, hd: d / 2, rot: 0 };
    g.add(unit);
    return unit;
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
        m.userData.collider.rot = -a0;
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
      m.userData.collider.rot = -a0;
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
    uHalf: { value: ARENA_HALF },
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
    color: 0x24384f, metalness: 0.35, roughness: 0.56,
    envMapIntensity: 1.1, emissive: 0x0c2233, emissiveIntensity: 0.55,
  });
  const wallTrimMat = new THREE.MeshStandardMaterial({
    color: 0x4a6685, metalness: 0.75, roughness: 0.34, envMapIntensity: 1.2,
    emissive: 0x0a1a28, emissiveIntensity: 0.35,
  });
  const wallLightMat = new THREE.MeshStandardMaterial({
    color: 0x0a1624, emissive: 0xbfe9ff, emissiveIntensity: 1.5,
    metalness: 0.3, roughness: 0.35,
  });
  const wallAccentMat = new THREE.MeshStandardMaterial({
    color: 0x0a1624, emissive: 0x46f2ff, emissiveIntensity: 1.7,
    metalness: 0.3, roughness: 0.35,
  });
  const wallLen = ARENA_HALF * 2 + 2;
  const sides = [
    { x: 0, z: -ARENA_HALF, rot: 0 },
    { x: 0, z: ARENA_HALF, rot: 0 },
    { x: -ARENA_HALF, z: 0, rot: Math.PI / 2 },
    { x: ARENA_HALF, z: 0, rot: Math.PI / 2 },
  ];
  const wallRibGeo = new THREE.BoxGeometry(0.55, WALL_HEIGHT * 0.82, 0.28);
  const ribMesh = new THREE.InstancedMesh(wallRibGeo, wallTrimMat, 8 * 4);
  const ribDummy = new THREE.Object3D();
  let ribI = 0;
  for (const s of sides) {
    const inward = s.rot === 0
      ? { x: 0, z: s.z > 0 ? -1 : 1 }
      : { x: s.x > 0 ? -1 : 1, z: 0 };

    // Body.
    const w = new THREE.Mesh(new THREE.BoxGeometry(wallLen, WALL_HEIGHT, 1.2), wallMat);
    w.position.set(s.x, WALL_HEIGHT / 2, s.z);
    w.rotation.y = s.rot;
    group.add(w);

    // Top cap — exact same length as the wall body, symmetric overhang.
    const cap = new THREE.Mesh(new THREE.BoxGeometry(wallLen + 0.24, 0.36, 1.52), wallTrimMat);
    cap.position.set(s.x, WALL_HEIGHT + 0.18, s.z);
    cap.rotation.y = s.rot;
    group.add(cap);

    // Slim top light strip seated on the cap centreline.
    const topLight = new THREE.Mesh(new THREE.BoxGeometry(wallLen - 0.6, 0.04, 0.16), wallLightMat);
    topLight.position.set(s.x, WALL_HEIGHT + 0.375, s.z);
    topLight.rotation.y = s.rot;
    group.add(topLight);
    // Secondary inner lip strip for a crisp double-line cap.
    const topInset = new THREE.Mesh(new THREE.BoxGeometry(wallLen - 1.4, 0.035, 0.06), wallAccentMat);
    topInset.position.set(s.x + inward.x * 0.62, WALL_HEIGHT + 0.06, s.z + inward.z * 0.62);
    topInset.rotation.y = s.rot;
    group.add(topInset);

    // Continuous mid-height seam along the inner face.
    const midSeam = new THREE.Mesh(new THREE.BoxGeometry(wallLen - 2, 0.05, 0.06), wallAccentMat);
    midSeam.position.set(s.x + inward.x * 0.61, 4.15, s.z + inward.z * 0.61);
    midSeam.rotation.y = s.rot;
    group.add(midSeam);

    // Base trim + low light line sitting on it.
    const base = new THREE.Mesh(new THREE.BoxGeometry(wallLen, 0.30, 1.48), wallTrimMat);
    base.position.set(s.x, 0.15, s.z);
    base.rotation.y = s.rot;
    group.add(base);

    const floorLine = new THREE.Mesh(new THREE.BoxGeometry(wallLen - 1.2, 0.05, 0.08), wallAccentMat);
    floorLine.position.set(s.x + inward.x * 0.72, 0.325, s.z + inward.z * 0.72);
    floorLine.rotation.y = s.rot;
    group.add(floorLine);

    // Structural ribs every ~12.5% of the wall length.
    for (let k = 0; k < 8; k++) {
      const along = (-0.78 + (k / 7) * 1.56) * ARENA_HALF;
      if (s.rot === 0) {
        ribDummy.position.set(along, WALL_HEIGHT * 0.48, s.z + inward.z * 0.72);
        ribDummy.rotation.set(0, 0, 0);
      } else {
        ribDummy.position.set(s.x + inward.x * 0.72, WALL_HEIGHT * 0.48, along);
        ribDummy.rotation.set(0, Math.PI / 2, 0);
      }
      ribDummy.scale.set(1, 1, 1);
      ribDummy.updateMatrix();
      ribMesh.setMatrixAt(ribI++, ribDummy.matrix);
    }
  }
  ribMesh.instanceMatrix.needsUpdate = true;
  group.add(ribMesh);

  // ---------- corner monoliths ----------
  for (let i = 0; i < 4; i++) {
    const sx = i < 2 ? -1 : 1;
    const sz = i % 2 === 0 ? -1 : 1;
    const x = sx * (ARENA_HALF + 7), z = sz * (ARENA_HALF + 7);
    const h = 34;
    const mono = new THREE.Mesh(
      new THREE.BoxGeometry(9, h, 9),
      new THREE.MeshStandardMaterial({ color: 0x0c1624, metalness: 0.75, roughness: 0.45 })
    );
    mono.position.set(x, h / 2, z);
    group.add(mono);
    const seam = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, h * 0.62, 0.35),
      new THREE.MeshStandardMaterial({
        color: 0x040810, emissive: 0x9fe8ff, emissiveIntensity: 1.8,
        metalness: 0.3, roughness: 0.35,
      })
    );
    seam.position.set(x - sx * 4.45, h * 0.52, z - sz * 4.45);
    group.add(seam);
  }

  // ---------- ramps ----------
  {
    for (const ramp of RAMPS) group.add(buildRamp(ramp));

    // ---------- tunnels on the perimeter lane ----------
    const tunnelZ = ARENA_HALF - 34;
    const tunnelA = buildTunnel(28, 7.4);
    tunnelA.rotation.y = Math.PI / 2;
    tunnelA.position.set(0, 0, tunnelZ);
    group.add(tunnelA);
    const tunnelB = buildTunnel(28, 7.4);
    tunnelB.rotation.y = Math.PI / 2;
    tunnelB.position.set(0, 0, -tunnelZ);
    group.add(tunnelB);
  }

  // ---------- climbable banked walls (solid quarter-pipes) ----------
  for (const bank of BANKS) group.add(buildBank(bank));


  // ---------- starfield + drifting searchlight beams ----------
  function softDotTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(16, 16, 1, 16, 16, 15);
    g.addColorStop(0.0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  }
  const dotTex = softDotTexture();

  const starGeo = new THREE.BufferGeometry();
  const STAR_COUNT = 900;
  const starPos = new Float32Array(STAR_COUNT * 3);
  for (let i = 0; i < STAR_COUNT; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(1 - Math.random() * 0.68);
    const r = 330 + Math.random() * 70;
    starPos[i * 3] = Math.cos(theta) * Math.sin(phi) * r;
    starPos[i * 3 + 1] = Math.cos(phi) * r * 0.85 + 24;
    starPos[i * 3 + 2] = Math.sin(theta) * Math.sin(phi) * r;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    map: dotTex, color: 0xa8e0ff, size: 2.4, sizeAttenuation: true, transparent: true,
    opacity: 0.72, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  });
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  const beams = [];
  const beamSpots = [
    [-150, 140, -130, 0x46f2ff], [155, 150, -125, 0xff3cd8],
    [140, 135, 155, 0x46f2ff], [-145, 150, 150, 0xff9a2e],
  ];
  for (const [bx, by, bz, bc] of beamSpots) {
    const beamMat = new THREE.MeshBasicMaterial({
      color: bc, transparent: true, opacity: 0.020,
      blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, fog: false,
    });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(24, 280, 18, 1, true), beamMat);
    beam.position.set(bx, 140, bz);
    beam.rotation.x = Math.PI;   // apex up, wide foot on the ground
    beam.renderOrder = -1;
    group.add(beam);
    beams.push({ mesh: beam, phase: Math.random() * Math.PI * 2, base: 0.020 });
  }

  // ---------- distant neon city ----------
  function cityWindowTexture(palette) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = '#03060c';
    x.fillRect(0, 0, 128, 256);
    for (let r = 0; r < 32; r++) {
      for (let c2 = 0; c2 < 12; c2++) {
        if (Math.random() < 0.62) continue;
        x.globalAlpha = 0.22 + Math.random() * 0.72;
        x.fillStyle = palette[(Math.random() * palette.length) | 0];
        x.fillRect(5 + c2 * 9.8, 5 + r * 7.7,
                   3.4 + Math.random() * 2.0, 2.2 + Math.random() * 1.6);
      }
    }
    x.globalAlpha = 1;
    x.fillStyle = palette[0];
    x.fillRect(0, 0, 2, 256);
    x.fillRect(126, 0, 2, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  const cityPalettes = [
    ['#52d7ff', '#b9f5ff', '#ffcf8a'],
    ['#ff57c8', '#ff9ae8', '#3ed8ff'],
    ['#ffb35c', '#ffe2b0', '#54d6ff'],
    ['#8fe9ff', '#d8fbff', '#b3ff6a'],
  ];
  const cityMats = cityPalettes.map((pal) => {
    const tex = cityWindowTexture(pal);
    return new THREE.MeshStandardMaterial({
      map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.05,
      color: 0x2a3647, metalness: 0.35, roughness: 0.74,
    });
  });
  const cityNeonMats = [0x46f2ff, 0xff3cd8, 0xff9a2e, 0xb6ff3c].map((c) =>
    new THREE.MeshStandardMaterial({
      color: 0x040810, emissive: c, emissiveIntensity: 2.2,
      metalness: 0.3, roughness: 0.35,
    })
  );

  const BUILDING_COUNT = 52;
  for (let i = 0; i < BUILDING_COUNT; i++) {
    const a = (i / BUILDING_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.06;
    const radius = 238 + Math.random() * 115;
    const w = 10 + Math.random() * 20;
    const d = 10 + Math.random() * 20;
    const h = 22 + Math.pow(Math.random(), 1.65) * 118;
    const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
    const b = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      cityMats[i % cityMats.length]
    );
    b.position.set(x, h / 2 - 4, z);
    b.rotation.y = Math.random() * Math.PI;
    group.add(b);

    if (i % 3 === 0) {
      const neon = cityNeonMats[i % cityNeonMats.length];
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 1.03, 0.55, d * 1.03), neon);
      cap.position.set(x, h - 3.6, z);
      cap.rotation.y = b.rotation.y;
      group.add(cap);
      // vertical light spine facing the arena
      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.45, h * 0.60, 0.45), neon);
      spine.position.set(x * 0.93, h * 0.42, z * 0.93);
      group.add(spine);
    }
    if (i % 8 === 0) {
      const mast = new THREE.Mesh(new THREE.BoxGeometry(0.35, 16, 0.35),
        cityNeonMats[(i + 1) % 4]);
      mast.position.set(x, h + 3, z);
      group.add(mast);
    }
  }

  // Floating dust / neon motes for depth.
  const DUST_COUNT = 420;
  const dustPos = new Float32Array(DUST_COUNT * 3);
  const dustCol = new Float32Array(DUST_COUNT * 3);
  const dustSeeds = [];
  const dustPalette = [[0.35, 0.9, 1.0], [1.0, 0.35, 0.85], [1.0, 0.68, 0.32], [0.7, 1.0, 0.45]];
  for (let i = 0; i < DUST_COUNT; i++) {
    dustSeeds.push({
      x: (Math.random() - 0.5) * 205,
      z: (Math.random() - 0.5) * 205,
      y0: Math.random() * 22,
      phase: Math.random() * Math.PI * 2,
      speed: 0.18 + Math.random() * 0.30,
    });
    const dc = dustPalette[i % dustPalette.length];
    dustCol[i * 3] = dc[0] * 0.55;
    dustCol[i * 3 + 1] = dc[1] * 0.55;
    dustCol[i * 3 + 2] = dc[2] * 0.55;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute('color', new THREE.BufferAttribute(dustCol, 3));
  const dustMat = new THREE.PointsMaterial({
    map: dotTex, vertexColors: true, size: 0.42, sizeAttenuation: true, transparent: true,
    opacity: 0.42, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  group.add(dust);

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

  scene.fog = new THREE.FogExp2(0x050810, 0.0034);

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
    let best = { h: 0, slope: 0, signedSlope: 0, ramp: null, bank: null };

    for (const ramp of RAMPS) {
      const half = ramp.len / 2;
      if (ramp.axis === 'x') {
        if (Math.abs(z - ramp.z) > ramp.w / 2) continue;
        const dx = x - ramp.x;
        if (Math.abs(dx) > half) continue;
        const t = 1 - Math.abs(dx) / half;
        const h = Math.max(0, Math.min(1, t)) * ramp.h;
        const signedSlope = (dx < 0 ? 1 : -1) * (ramp.h / half);
        if (h >= best.h) best = { h, slope: ramp.h / half, signedSlope, ramp, bank: null };
      } else {
        if (Math.abs(x - ramp.x) > ramp.w / 2) continue;
        const dz = z - ramp.z;
        if (Math.abs(dz) > half) continue;
        const t = 1 - Math.abs(dz) / half;
        const h = Math.max(0, Math.min(1, t)) * ramp.h;
        const signedSlope = (dz < 0 ? 1 : -1) * (ramp.h / half);
        if (h >= best.h) best = { h, slope: ramp.h / half, signedSlope, ramp, bank: null };
      }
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
  let barrierColliders = [];
  function collectBarriers(g) {
    barrierColliders = [];
    g.traverse((o) => {
      if (o.userData && o.userData.collider) barrierColliders.push(o.userData.collider);
    });
  }
  collectBarriers(layoutGroup);
  group.add(layoutGroup);

  /** Solid obstacle hit test with push-out normal for layout barrier blocks. */
  function barrierAt(x, z, radius = 0.75) {
    for (const c of barrierColliders) {
      const dx = x - c.x, dz = z - c.z;
      const cos = Math.cos(c.rot), sin = Math.sin(c.rot);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      if (Math.abs(lx) <= c.hw + radius && Math.abs(lz) <= c.hd + radius) {
        const px = c.hw + radius - Math.abs(lx);
        const pz = c.hd + radius - Math.abs(lz);
        let nlx = 0, nlz = 0, depth = 0;
        if (px < pz) { nlx = Math.sign(lx) || 1; depth = px; }
        else { nlz = Math.sign(lz) || 1; depth = pz; }
        return {
          nx: nlx * cos + nlz * sin,
          nz: -nlx * sin + nlz * cos,
          depth,
        };
      }
    }
    return null;
  }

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
    collectBarriers(layoutGroup);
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
    barrierAt,
    collidesBarrier: (x, z, r = 0.75) => !!barrierAt(x, z, r),
    tick(t) {
      shaderUniforms.uTime.value = t;
      stars.rotation.y = t * 0.0035;
      for (let i = 0; i < DUST_COUNT; i++) {
        const d = dustSeeds[i];
        const o = i * 3;
        dustPos[o] = d.x + Math.sin(t * 0.21 + d.phase) * 2.6;
        dustPos[o + 1] = 0.8 + ((d.y0 + t * d.speed) % 22);
        dustPos[o + 2] = d.z + Math.cos(t * 0.17 + d.phase) * 2.6;
      }
      dustGeo.attributes.position.needsUpdate = true;
      for (const b of beams) {
        const sway = Math.sin(t * 0.22 + b.phase);
        b.mesh.rotation.z = sway * 0.26;
        b.mesh.rotation.x = Math.PI + Math.cos(t * 0.17 + b.phase) * 0.16;
        b.mesh.material.opacity = b.base + Math.sin(t * 0.5 + b.phase) * 0.012;
      }
    },
  };
}
