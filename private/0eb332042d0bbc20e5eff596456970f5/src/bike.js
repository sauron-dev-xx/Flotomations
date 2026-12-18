// Light cycle + light ribbon trail.
import * as THREE from 'three';

const TRAIL_SPACING = 1.0;
const MAX_POINTS = 48;          // ~60 m of live trail
const TRAIL_HALF_WIDTH = 0.12;
const TRAIL_HEIGHT = 0.05;

function distToSegmentSq(px, pz, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az;
  const apx = px - ax, apz = pz - az;
  const lenSq = abx * abx + abz * abz;
  let t = lenSq > 1e-8 ? (apx * abx + apz * abz) / lenSq : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - (ax + abx * t), dz = pz - (az + abz * t);
  return dx * dx + dz * dz;
}

/** Additive neon ribbon laid on the arena floor. */
export class Trail {
  constructor(scene, colorHex) {
    this.color = new THREE.Color(colorHex);
    this.points = [];

    this.positions = new Float32Array(MAX_POINTS * 2 * 3);
    this.colors = new Float32Array(MAX_POINTS * 2 * 4);
    const indices = new Uint16Array((MAX_POINTS - 1) * 6);
    for (let i = 0; i < MAX_POINTS - 1; i++) {
      const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
      const o = i * 6;
      indices[o] = a; indices[o + 1] = b; indices[o + 2] = c;
      indices[o + 3] = b; indices[o + 4] = d; indices[o + 5] = c;
    }

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.colors, 4);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.colAttr);
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.setDrawRange(0, 0);

    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.geometry = geo;
  }

  reset() {
    this.points.length = 0;
    this.mesh.visible = false;
    this.geometry.setDrawRange(0, 0);
  }

  addPoint(x, z, dx, dz) {
    const last = this.points[this.points.length - 1];
    if (last) {
      const ddx = x - last.x, ddz = z - last.z;
      if (ddx * ddx + ddz * ddz < TRAIL_SPACING * TRAIL_SPACING) return;
    }
    this.points.push({ x, z, dx, dz });
    if (this.points.length > MAX_POINTS) this.points.shift();
    this.dirty = true;
  }

  rebuild() {
    if (!this.dirty) return;
    this.dirty = false;
    const pts = this.points;
    const n = pts.length;
    if (n < 2) { this.mesh.visible = false; return; }

    const pos = this.positions, col = this.colors;
    const r = this.color.r * 0.55, g = this.color.g * 0.55, b = this.color.b * 0.55;
    const fadeSpan = Math.max(2, Math.floor(n * 0.35));

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const nx = -p.dz * TRAIL_HALF_WIDTH;
      const nz = p.dx * TRAIL_HALF_WIDTH;
      const o = i * 6;
      pos[o] = p.x + nx; pos[o + 1] = TRAIL_HEIGHT; pos[o + 2] = p.z + nz;
      pos[o + 3] = p.x - nx; pos[o + 4] = TRAIL_HEIGHT; pos[o + 5] = p.z - nz;

      // fade the oldest tail out so it visually dissolves instead of popping
      const t = i / fadeSpan;
      const fade = t >= 1 ? 1 : t * t * (3 - 2 * t);
      const c = i * 8;
      col[c] = r; col[c + 1] = g; col[c + 2] = b; col[c + 3] = fade;
      col[c + 4] = r; col[c + 5] = g; col[c + 6] = b; col[c + 7] = fade;
    }

    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.geometry.setDrawRange(0, (n - 1) * 6);
    this.mesh.visible = true;
  }

  /** Burn away every point inside a radius (SURGE). */
  carve(cx, cz, radius) {
    const r2 = radius * radius;
    const before = this.points.length;
    this.points = this.points.filter((p) => {
      const dx = p.x - cx, dz = p.z - cz;
      return dx * dx + dz * dz > r2;
    });
    if (this.points.length !== before) {
      this.dirty = true;
      if (this.points.length < 2) this.reset();
    }
    return before - this.points.length;
  }

  /** True when (x,z) intersects a live segment. skipLast ignores the freshest N points. */
  hitTest(x, z, skipLast = 0, radius = 0.92) {
    const pts = this.points;
    const limit = pts.length - 1 - skipLast;
    const rSq = radius * radius;
    for (let i = 0; i < limit; i++) {
      const a = pts[i], b = pts[i + 1];
      if (distToSegmentSq(x, z, a.x, a.z, b.x, b.z) < rSq) return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------------------
// mesh construction
// ---------------------------------------------------------------------------

let _flameTexture = null;
function flameTexture() {
  if (_flameTexture) return _flameTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 176, 84, 1)');
  grad.addColorStop(0.30, 'rgba(255, 118, 30, 0.85)');
  grad.addColorStop(0.64, 'rgba(255, 48, 4, 0.30)');
  grad.addColorStop(1, 'rgba(255, 40, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  _flameTexture = new THREE.CanvasTexture(canvas);
  _flameTexture.colorSpace = THREE.SRGBColorSpace;
  return _flameTexture;
}

function makeBikeMesh(colorHex, isPlayer) {
  // Tron Legacy light cycle — dark sealed hull, two big neon disc wheels.
  // Forward = +Z. Wheel spin around X.
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);

  const col = new THREE.Color(colorHex);

  const hull = new THREE.MeshStandardMaterial({
    color: 0x080b12, metalness: 1.0, roughness: 0.18,
  });
  const hullMatte = new THREE.MeshStandardMaterial({
    color: 0x05070c, metalness: 0.85, roughness: 0.4,
  });
  const neon = new THREE.MeshStandardMaterial({
    color: 0x020305,
    emissive: colorHex,
    emissiveIntensity: 2.8,
    metalness: 0.2,
    roughness: 0.4,
    toneMapped: false,
  });
  const neonAdd = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const neonSoft = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.28,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    side: THREE.DoubleSide,
  });
  const discMat = new THREE.MeshStandardMaterial({
    color: 0x03050a, metalness: 0.95, roughness: 0.35,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x0a1520, metalness: 0.9, roughness: 0.1,
    transparent: true, opacity: 0.65,
    emissive: col.clone().multiplyScalar(0.2), emissiveIntensity: 0.35,
  });

  // Wheel geometry constants — large discs like the film cycle
  const WR = 0.52;
  const WZ = 1.05;   // half wheelbase (tighter = more motorcycle)
  const WW = 0.18;   // thickness

  function makeWheel(z, isFront) {
    const pivot = new THREE.Group();
    pivot.position.set(0, WR, z);
    const spin = new THREE.Group();
    pivot.add(spin);

    // Dark disc core
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(WR * 0.88, WR * 0.88, WW * 0.6, 28),
      discMat
    );
    plate.rotation.z = Math.PI / 2;
    spin.add(plate);

    // Slightly inset second plate for depth
    const plate2 = new THREE.Mesh(
      new THREE.CylinderGeometry(WR * 0.70, WR * 0.70, WW * 0.75, 20),
      hullMatte
    );
    plate2.rotation.z = Math.PI / 2;
    spin.add(plate2);

    // Hub
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(WR * 0.16, WR * 0.20, WW * 1.15, 24),
      hull
    );
    hub.rotation.z = Math.PI / 2;
    spin.add(hub);

    // PRIMARY neon tire — thick bright torus
    const tire = new THREE.Mesh(
      new THREE.TorusGeometry(WR * 0.96, isFront ? 0.11 : 0.105, 12, 48),
      neon
    );
    tire.rotation.y = Math.PI / 2;
    spin.add(tire);

    // Outer additive ring for bloom catch
    const outer = new THREE.Mesh(
      new THREE.TorusGeometry(WR * 1.05, 0.035, 8, 48),
      neonAdd
    );
    outer.rotation.y = Math.PI / 2;
    spin.add(outer);

    // Inner neon ring near hub
    const inner = new THREE.Mesh(
      new THREE.TorusGeometry(WR * 0.28, 0.018, 8, 40),
      neon
    );
    inner.rotation.y = Math.PI / 2;
    spin.add(inner);

    // 5 thin radial spokes
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Mesh(
        new THREE.BoxGeometry(WW * 0.4, WR * 1.5, 0.022),
        neon
      );
      sp.rotation.x = (i / 3) * Math.PI;
      spin.add(sp);
    }

    chassis.add(pivot);
    return spin;
  }

  const wheels = [makeWheel(WZ, true), makeWheel(-WZ, false)];

  // ---- Body: low sealed fuselage between the discs ----
  // Main volume
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.28, 1.55, 8, 16),
    hull
  );
  body.rotation.x = Math.PI / 2;
  body.position.set(0, WR * 0.95, 0.05);
  body.scale.set(1.15, 1, 0.85);
  chassis.add(body);

  // Nose taper toward front wheel
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.26, 0.95, 16),
    hull
  );
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, WR * 0.95, 1.05);
  nose.scale.set(1.1, 1, 0.75);
  chassis.add(nose);

  // Rear haunch over back wheel
  const haunch = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
    hull
  );
  haunch.scale.set(1.0, 0.7, 1.15);
  haunch.position.set(0, WR * 0.95, -0.85);
  chassis.add(haunch);

  // Belly plate
  const belly = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.08, 1.8),
    hullMatte
  );
  belly.position.set(0, WR * 0.72, 0.05);
  chassis.add(belly);

  // Side neon character lines (the thin Tron edge)
  for (const sx of [-1, 1]) {
    const linePts = [
      new THREE.Vector3(sx * 0.30, WR * 0.88, -1.05),
      new THREE.Vector3(sx * 0.34, WR * 0.95, -0.4),
      new THREE.Vector3(sx * 0.34, WR * 1.00, 0.3),
      new THREE.Vector3(sx * 0.28, WR * 0.98, 0.9),
      new THREE.Vector3(sx * 0.18, WR * 0.92, 1.35),
    ];
    const curve = new THREE.CatmullRomCurve3(linePts);
    chassis.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.022, 6, false), neon));
    chassis.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.05, 6, false), neonSoft));
  }

  // Top centerline
  {
    const pts = [
      new THREE.Vector3(0, WR * 1.18, -0.9),
      new THREE.Vector3(0, WR * 1.22, -0.2),
      new THREE.Vector3(0, WR * 1.20, 0.5),
      new THREE.Vector3(0, WR * 1.10, 1.15),
    ];
    chassis.add(new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.016, 6, false), neon));
  }

  // Cockpit canopy
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55),
    glass
  );
  canopy.scale.set(0.9, 0.65, 1.25);
  canopy.position.set(0, WR * 1.12, 0.2);
  chassis.add(canopy);

  // Canopy neon trim
  const capTrim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.014, 8, 40), neon);
  capTrim.position.set(0, WR * 1.05, 0.2);
  capTrim.scale.set(0.9, 1, 1.15);
  chassis.add(capTrim);

  // Tiny front lamp (strip only)
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.04), neonAdd);
  lamp.position.set(0, WR * 0.95, 1.48);
  chassis.add(lamp);

  // Front forks
  for (const sx of [-1, 1]) {
    const fork = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.7, 4, 8), hullMatte);
    fork.position.set(sx * 0.14, WR * 0.55, WZ * 0.42);
    fork.rotation.x = 0.75;
    chassis.add(fork);
    const fGlow = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.65, 4, 6), neon);
    fGlow.position.copy(fork.position);
    fGlow.rotation.copy(fork.rotation);
    chassis.add(fGlow);
  }

  // Rear axle brace
  for (const sx of [-1, 1]) {
    const brace = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.45, 4, 6), hullMatte);
    brace.position.set(sx * 0.14, WR * 0.7, -WZ * 0.35);
    brace.rotation.x = -0.5;
    chassis.add(brace);
  }

  // Exhaust ring (rear only)
  const exRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.02, 8, 24), neon);
  exRing.position.set(0, WR * 0.88, -1.55);
  chassis.add(exRing);

  // Boost jet — small, rear-only
  // Afterburner stack — bright, layered, only at the rear exhaust
  const flames = new THREE.Group();
  flames.position.set(0, WR * 0.82, -1.58);
  const fCore = new THREE.MeshBasicMaterial({
    color: 0xfff0c8, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const fMid = new THREE.MeshBasicMaterial({
    color: 0xff9a2e, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const fOut = new THREE.MeshBasicMaterial({
    color: 0xff3a08, transparent: true, opacity: 0.65,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const jetCore = new THREE.Mesh(new THREE.ConeGeometry(0.09, 1.1, 8, 1, true), fCore);
  jetCore.rotation.x = -Math.PI / 2;
  flames.add(jetCore);
  const jetMid = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.45, 8, 1, true), fMid);
  jetMid.rotation.x = -Math.PI / 2;
  jetMid.position.z = -0.12;
  flames.add(jetMid);
  const jetOut = new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.9, 8, 1, true), fOut);
  jetOut.rotation.x = -Math.PI / 2;
  jetOut.position.z = -0.28;
  flames.add(jetOut);
  // twin side vents
  for (const sx of [-1, 1]) {
    const v = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.9, 6, 1, true), fMid);
    v.rotation.x = -Math.PI / 2;
    v.position.set(sx * 0.12, -0.02, -0.05);
    flames.add(v);
  }
  flames.visible = false;
  chassis.add(flames);

  const flameSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: flameTexture(), color: 0xffb060, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  flameSprite.position.set(0, WR * 0.82, -2.35);
  flameSprite.scale.set(1.4, 1.9, 1);
  flameSprite.visible = false;
  chassis.add(flameSprite);

  let flameLight = null;
  if (isPlayer) {
    flameLight = new THREE.PointLight(0xff6a18, 0, 16, 2);
    flameLight.position.set(0, WR * 0.85, -2.1);
    group.add(flameLight);
  }

  // No visible rider — sealed light-cycle canopy only (Tron silhouette).
  const rider = new THREE.Group();
  rider.visible = false;

  // Soft underglow ellipse
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(1.2, 32),
    new THREE.MeshBasicMaterial({
      color: colorHex, transparent: true, opacity: 0.1,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.02;
  pool.scale.set(0.55, 1.35, 1);
  chassis.add(pool);

  let shield = null;
  if (isPlayer) {
    const accent = new THREE.PointLight(colorHex, 6, 14, 2);
    accent.position.set(0, 1.5, 0.2);
    group.add(accent);

    shield = new THREE.Group();
    const bubble = new THREE.Mesh(
      new THREE.SphereGeometry(1.55, 20, 14),
      new THREE.MeshBasicMaterial({
        color: 0x9df8ff, transparent: true, opacity: 0.09,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      })
    );
    const rimS = new THREE.Mesh(
      new THREE.TorusGeometry(1.52, 0.025, 6, 48),
      new THREE.MeshBasicMaterial({
        color: 0xbdf9ff, transparent: true, opacity: 0.75,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    rimS.rotation.x = Math.PI / 2;
    shield.add(bubble, rimS);
    shield.visible = false;
    group.add(shield);
  }

  return { group, chassis, rider, wheels, shield, flames, flameLight, flameSprite };
}

// ---------------------------------------------------------------------------

export class Bike {
  constructor(scene, { color, name, isPlayer = false }) {
    this.color = color;
    this.name = name;
    this.isPlayer = isPlayer;

    const m = makeBikeMesh(color, isPlayer);
    this.group = m.group;
    this.chassis = m.chassis;
    this.rider = m.rider;
    this.wheels = m.wheels;
    this.shield = m.shield;
    this.flames = m.flames;
    this.flameLight = m.flameLight;
    this.flameSprite = m.flameSprite;
    this.group.scale.setScalar(0.95);
    scene.add(this.group);

    // High-speed ghosts — bike-only motion smear (not full-screen blur)
    this._ghosts = [];
    this._ghostCD = 0;
    const gMat = new THREE.MeshBasicMaterial({
      color: color, transparent: true, opacity: 0.0,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    for (let i = 0; i < 6; i++) {
      const gg = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.9, 4, 8), gMat.clone());
      body.rotation.x = Math.PI / 2;
      gg.add(body);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.48, 0.04, 6, 24),
        gMat.clone()
      );
      ring.rotation.y = Math.PI / 2;
      ring.position.z = 0.55;
      gg.add(ring);
      const ring2 = ring.clone();
      ring2.position.z = -0.55;
      gg.add(ring2);
      gg.visible = false;
      scene.add(gg);
      this._ghosts.push({ mesh: gg, life: 0, mats: gg.children.map((c) => c.material) });
    }

    this.trail = new Trail(scene, color);

    this.pos = new THREE.Vector2(0, 0);
    this.dir = new THREE.Vector2(0, 1);
    this.heading = 0;
    this.speed = 0;
    this.speedScale = 1;
    this.steer = 0;
    this.lean = 0;
    this.boostMeter = 1;
    this.boostVisual = 0;
    this.wheelSpin = 0;
    this.y = 0;
    this.vy = 0;
    this.airborne = false;
    this.grade = 0;
    this.shieldTime = 0;

    this.alive = false;
    this.invuln = 0;
    this.respawnTimer = 0;
    this.lives = 3;
    this.frags = 0;
    this.eliminated = false;
  }

  reset(spawn) {
    this.lives = 3;
    this.frags = 0;
    this.eliminated = false;
    this.aiSteer = 0;
    this.spawnAt(spawn, 2.2);
  }

  /** Re-place the bike without touching round counters (respawns). */
  spawnAt(spawn, invuln = 2) {
    this.pos.set(spawn.x, spawn.z);
    this.heading = spawn.heading;
    this.dir.set(Math.sin(this.heading), Math.cos(this.heading));
    this.speed = 0;
    this.steer = 0;
    this.lean = 0;
    this.boostMeter = 1;
    this.boostVisual = 0;
    this.y = 0;
    this.vy = 0;
    this.airborne = false;
    this.grade = 0;
    this.shieldTime = 0;
    this.alive = true;
    this.invuln = invuln;
    this.respawnTimer = 0;
    this.trail.reset();
    this.group.visible = true;
    this.syncTransform();
  }

  syncTransform() {
    this.group.position.set(this.pos.x, this.y || 0, this.pos.y);
    this.group.rotation.y = this.heading;
  }

  rearPoint() {
    return {
      x: this.pos.x - this.dir.x * 1.45,
      z: this.pos.y - this.dir.y * 1.45,
    };
  }

  update(dt, input, groundAt = null) {
    if (!this.alive) return;

    const wantBoost = !!input.boost && this.boostMeter > 0.03 && !input.brake;
    if (wantBoost) this.boostMeter = Math.max(0, this.boostMeter - dt * 0.42);
    else this.boostMeter = Math.min(1, this.boostMeter + dt * 0.2);

    const targetSpeed = (input.brake ? 16 : wantBoost ? 39 : 27) * this.speedScale;
    const accel = targetSpeed > this.speed ? 2.6 : 4.2;
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * accel);

    this.steer += (input.steer - this.steer) * Math.min(1, dt * 9);
    const turnRate = (this.isPlayer ? 2.35 : 2.2) * (input.brake ? 1.35 : 1);
    this.heading += this.steer * turnRate * dt;
    this.dir.set(Math.sin(this.heading), Math.cos(this.heading));

    this.pos.x += this.dir.x * this.speed * dt;
    this.pos.y += this.dir.y * this.speed * dt;

    // Ramps lift the bike; leaving the lip launches it over the floor.
    const ground = groundAt ? groundAt(this.pos.x, this.pos.y) : { h: 0, slope: 0, ramp: null };
    if (ground.h >= this.y - 0.01) {
      this.y = ground.h;
      this.vy = 0;
      this.airborne = false;
      if (ground.ramp) {
        this.grade = ground.slope * (ground.ramp.dir > 0 ? this.dir.y : -this.dir.y);
      } else if (ground.bank) {
        // climbing toward outer wall raises pitch when moving outward
        const bnk = ground.bank;
        const outward = bnk.side === 'x'
          ? this.dir.x * bnk.sign
          : this.dir.y * bnk.sign;
        this.grade = ground.slope * Math.max(0, outward);
      } else {
        this.grade = 0;
      }
    } else {
      if (!this.airborne) {
        this.airborne = true;
        this.vy = this.speed * 0.16 + Math.max(0, this.grade) * this.speed * 0.45;
      }
      this.vy -= 34 * dt;
      this.y += this.vy * dt;
      this.grade = 0;
      if (this.y <= ground.h) {
        this.y = ground.h;
        this.vy = 0;
        this.airborne = false;
      }
    }

    this.syncTransform();

    // body english
    const leanTarget = -this.steer * 0.42 * Math.min(1, this.speed / 26);
    this.lean += (leanTarget - this.lean) * Math.min(1, dt * 8);
    this.chassis.rotation.z = this.lean;
    if (this.rider) this.rider.rotation.z = this.lean * 0.4;
    this.boostVisual += ((wantBoost ? 1 : 0) - this.boostVisual) * Math.min(1, dt * 6);
    const wheelie = this.boostVisual * 0.17;
    const pitchTarget = this.airborne
      ? THREE.MathUtils.clamp(-this.vy * 0.03, -0.3, 0.2)
      : -Math.atan(this.grade) - wheelie - 0.02 * this.boostVisual;
    this.chassis.rotation.x += (pitchTarget - this.chassis.rotation.x) * Math.min(1, dt * 8);
    this.chassis.position.y = 0.02 * this.boostVisual + 0.05 * this.boostVisual;

    if (this.flames) {
      const lit = this.boostVisual > 0.04;
      this.flames.visible = lit;
      if (lit) {
        const tnow = performance.now();
        const flick = 0.85 + Math.sin(tnow * 0.05) * 0.15 + Math.random() * 0.2;
        const power = 0.55 + this.boostVisual * 1.1;
        this.flames.scale.set(power * 0.9, power, power * flick * 1.35);
        this.flames.rotation.z = Math.sin(tnow * 0.06) * 0.08;
        for (let i = 0; i < this.flames.children.length; i++) {
          const c = this.flames.children[i];
          c.scale.y = 0.8 + Math.random() * 0.55 + this.boostVisual * 0.5;
        }
      }
      if (this.flameLight) this.flameLight.intensity = this.boostVisual * 22;
    }
    if (this.flameSprite) {
      const lit = this.boostVisual > 0.04;
      this.flameSprite.visible = lit;
      if (lit) {
        const flick = 0.8 + Math.random() * 0.45;
        this.flameSprite.scale.set(
          (1.1 + this.boostVisual * 0.9) * flick,
          (1.5 + this.boostVisual * 1.3) * flick,
          1
        );
        this.flameSprite.material.opacity = 0.45 + this.boostVisual * 0.5 * flick;
        this.flameSprite.material.rotation = Math.sin(performance.now() * 0.025) * 0.2;
      }
    }

    // Bike-only speed ghosts — only at near-max / boost blastoff
    this._ghostCD = Math.max(0, (this._ghostCD || 0) - dt);
    const blastoff = this.boostVisual > 0.55 || this.speed > 36;
    if (blastoff && this._ghostCD <= 0) {
      this._ghostCD = 0.028;
      this.spawnSpeedGhosts(this.boostVisual > 0.7 ? 0.85 : 0.55);
    }
    if (this._ghosts) {
      for (const g of this._ghosts) {
        if (g.life <= 0) { g.mesh.visible = false; continue; }
        g.life -= dt;
        const k = Math.max(0, g.life / g.maxLife);
        g.mesh.visible = k > 0.02;
        for (const mat of g.mats) mat.opacity = k * g.peak;
        // drift slightly backward in heading
        g.mesh.position.x -= Math.sin(g.heading) * dt * 2.5;
        g.mesh.position.z -= Math.cos(g.heading) * dt * 2.5;
      }
    }

    this.wheelSpin += (this.speed * dt) / 0.52;
    for (const w of this.wheels) w.rotation.x = -this.wheelSpin;

    if (this.shieldTime > 0) {
      this.shieldTime -= dt;
      if (this.shield) {
        this.shield.visible = true;
        const k = 1 + Math.sin(performance.now() * 0.018) * 0.035;
        this.shield.scale.setScalar(k);
        this.shield.rotation.y += dt * 1.6;
      }
    } else if (this.shield) {
      this.shield.visible = false;
    }

    if (this.invuln > 0) {
      this.invuln -= dt;
      this.group.visible = this.shieldTime > 0
        ? true
        : Math.floor(this.invuln * 14) % 2 === 0;
    } else {
      this.group.visible = true;
    }

    const r = this.rearPoint();
    this.trail.addPoint(r.x, r.z, this.dir.x, this.dir.y);
  }

  spawnSpeedGhosts(peak = 0.6) {
    if (!this._ghosts) return;
    const g = this._ghosts.find((x) => x.life <= 0) || this._ghosts[0];
    g.life = g.maxLife = 0.22 + peak * 0.12;
    g.peak = peak;
    g.heading = this.heading;
    g.mesh.position.set(this.pos.x, (this.y || 0) + 0.55, this.pos.y);
    g.mesh.rotation.y = this.heading;
    g.mesh.visible = true;
    for (const mat of g.mats) mat.opacity = peak;
  }

  activateShield(dur = 2.6) {
    this.shieldTime = Math.max(this.shieldTime, dur);
    this.invuln = Math.max(this.invuln, dur);
    if (this.shield) this.shield.visible = true;
  }

  crash() {
    this.alive = false;
    this.speed = 0;
    this.boostMeter = 1;
    this.y = 0;
    this.vy = 0;
    this.airborne = false;
    this.shieldTime = 0;
    this.group.visible = false;
    if (this.shield) this.shield.visible = false;
    this.trail.reset();
  }

  hide() {
    this.group.visible = false;
    this.trail.reset();
  }
}
