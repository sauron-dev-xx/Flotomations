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
    col *= 0.94 + 0.10 * hash21(floor(p * 0.5));

    // dust patches and faint tyre scars, only on the dirt theme
    float blot = smoothstep(0.45, 0.80, hash21(floor(p * 0.08)));
    col = mix(col, uBase * 1.7 + uDot * 0.15, blot * uDirt * 0.55);
    float scar = lineAA(abs(fract(p.y * 0.35 + sin(p.x * 0.07)) - 0.5) * 2.0, 0.28);
    col = mix(col, uBase * 0.55, scar * uDirt * 0.20);

    // grids: a fine engineering lattice and a bolder structural one
    col = mix(col, uGrid, grid(p, 6.0, 0.035) * 0.45);
    col = mix(col, uMajor, grid(p, 30.0, 0.07) * 0.85);

    // perimeter racing lane (amber, dashed flow)
    float m = max(abs(p.x), abs(p.y));
    float lane = lineAA(abs(m - 90.0), 3.4);
    float dash = step(0.42, fract((p.x + p.y) * 0.045 - uTime * 0.18));
    col = mix(col, uLane, lane * (0.14 + 0.86 * dash) * 0.68);
    col = mix(col, uLane * 1.35,
              lineAA(abs(abs(m - 90.0) - 4.6), 0.08) * 0.22);

    // conduits from the hub to the four spawn pads
    float d1 = abs(p.x - p.y) * 0.7071;
    float d2 = abs(p.x + p.y) * 0.7071;
    float span = step(22.0, r) * (1.0 - step(86.0, r));
    float flow = step(0.32, fract((p.x + p.y + uTime * 32.0) * 0.045));
    col = mix(col, uDiagA, lineAA(d1, 0.9) * span * (0.25 + 0.75 * flow) * 0.55);
    col = mix(col, uDiagB,
              lineAA(d2, 0.9) * span * (0.25 + 0.75 * (1.0 - flow)) * 0.45);

    // central hub
    col = mix(col, uHub, ring(r, 25.0, 0.16) * 0.9
                        + ring(r, 20.5, 0.06) * 0.55);
    float sweep = step(0.5, fract(atan(p.y, p.x) / 6.2831853 - uTime * 0.05));
    col = mix(col, uHub, ring(r, 11.0, 0.24) * (0.35 + 0.65 * sweep));

    // faint hexagonal data lattice
    col = mix(col, uDot, hexDots(p) * 0.22);

    // slow energy bands rolling out of the hub
    float band = smoothstep(0.35, 0.9, sin(r * 0.075 - uTime * 1.25));
    col = mix(col, uHub, band * 0.06);

    // distance fade toward the walls, then camera fog
    col = mix(col, uFog, smoothstep(88.0, 132.0, m) * 0.55);
    float camDist = distance(vWorld.xz, cameraPosition.xz);
    col = mix(col, uFog, smoothstep(85.0, 210.0, camDist));
    col *= 0.97 + 0.03 * sin(uTime * 7.0 + r * 0.3);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// ---------------------------------------------------------------- ramps / tunnels

const RAMPS = [
  { x: -42, z: 4, w: 13, len: 20, h: 2.9, dir: 1 },
  { x: 42, z: -4, w: 13, len: 20, h: 2.9, dir: -1 },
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
    emissive: 0x2fe6ff, emissiveIntensity: 2.6,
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
  const pylonCount = 18;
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
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(s.r, 0.16, 8, 64), mat);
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

  // ---------- distant city ----------
  const cityMat = new THREE.MeshStandardMaterial({ color: 0x070a14, metalness: 0.55, roughness: 0.9 });
  const cityGlow = new THREE.MeshBasicMaterial({ color: 0x2a8fb8, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending });
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2 + Math.random() * 0.07;
    const radius = 190 + Math.random() * 90;
    const w = 10 + Math.random() * 22;
    const d = 10 + Math.random() * 22;
    const h = 24 + Math.random() * 130;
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
      return { h: Math.max(0, Math.min(1, t)) * ramp.h, slope: ramp.h / ramp.len, ramp };
    }
    return { h: 0, slope: 0, ramp: null };
  }

  return {
    group,
    groundAt,
    setTheme,
    getTheme: () => themeName,
    themes: THEMES,
    tick(t) {
      shaderUniforms.uTime.value = t;
      for (const h of hoops) {
        h.mesh.rotation.y += h.speed * 0.016;
        h.mesh.position.y = h.baseY + Math.sin(t * 0.6 + h.phase) * 1.2;
      }
    },
  };
}
