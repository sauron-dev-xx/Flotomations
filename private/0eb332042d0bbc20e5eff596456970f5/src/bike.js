// Light cycle + light ribbon trail.
import * as THREE from 'three';

const TRAIL_SPACING = 1.0;
const MAX_POINTS = 62;          // ~60 m of live trail
const TRAIL_HALF_WIDTH = 0.32;
const TRAIL_HEIGHT = 0.07;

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
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);

  // Minimal light-cycle: dark hull + single neon edge language.
  const hull = new THREE.MeshStandardMaterial({
    color: 0x0a1018, metalness: 0.95, roughness: 0.28,
    emissive: 0x050a12, emissiveIntensity: 0.35,
  });
  const black = new THREE.MeshStandardMaterial({
    color: 0x030508, metalness: 0.85, roughness: 0.4,
  });
  const neon = new THREE.MeshBasicMaterial({
    color: colorHex, toneMapped: false,
  });
  const neonSoft = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const neonEdge = new THREE.LineBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.95, toneMapped: false,
  });

  // Main wedge body (long, low, sharp)
  const bodyGeo = new THREE.BoxGeometry(0.48, 0.32, 2.85);
  const body = new THREE.Mesh(bodyGeo, hull);
  body.position.set(0, 0.72, 0.05);
  chassis.add(body);
  const bodyEdges = new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo, 28), neonEdge);
  bodyEdges.position.copy(body.position);
  chassis.add(bodyEdges);

  // Nose spike
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.95), hull);
  nose.position.set(0, 0.78, 1.72);
  nose.rotation.x = -0.18;
  chassis.add(nose);
  const noseEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.28, 0.22, 0.95), 28), neonEdge);
  noseEdges.position.copy(nose.position);
  noseEdges.rotation.copy(nose.rotation);
  chassis.add(noseEdges);

  // Canopy / cockpit blister
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hull);
  canopy.scale.set(1.1, 0.7, 1.6);
  canopy.position.set(0, 0.98, 0.15);
  chassis.add(canopy);

  // Single continuous neon rail left/right + spine
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 2.9), neon);
    rail.position.set(sx * 0.26, 0.72, 0.05);
    chassis.add(rail);
    const outer = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 2.7), neonSoft);
    outer.position.set(sx * 0.32, 0.58, 0.05);
    chassis.add(outer);
  }
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 2.6), neon);
  spine.position.set(0, 0.90, 0.08);
  chassis.add(spine);

  // Rear light bar
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.04), neon);
  bar.position.set(0, 0.78, -1.42);
  chassis.add(bar);

  // Afterburner flames
  const flames = new THREE.Group();
  flames.position.set(0, 0.72, -1.55);
  const flameOuter = new THREE.MeshBasicMaterial({
    color: 0xff6a18, transparent: true, opacity: 0.7,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const flameCore = new THREE.MeshBasicMaterial({
    color: 0xffe0a8, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  for (let i = 0; i < 3; i++) {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.14 + i * 0.05, 1.35 + i * 0.35, 7, 1, true),
      i === 0 ? flameCore : flameOuter
    );
    cone.rotation.x = -Math.PI / 2;
    cone.position.set((i - 1) * 0.12, 0, -0.15);
    flames.add(cone);
  }
  flames.visible = false;
  chassis.add(flames);

  const flameSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: flameTexture(), color: 0xffc080, transparent: true, opacity: 0.8,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  flameSprite.position.set(0, 0.55, -1.9);
  flameSprite.scale.set(1.35, 1.9, 1);
  flameSprite.visible = false;
  chassis.add(flameSprite);

  let flameLight = null;
  if (isPlayer) {
    flameLight = new THREE.PointLight(0xff8a2e, 0, 14, 2);
    flameLight.position.set(0, 0.85, -2.0);
    group.add(flameLight);
  }

  // Headlight strip
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.04), neon);
  lamp.position.set(0, 0.82, 2.18);
  chassis.add(lamp);

  // Wheels — thin, bright discs (Tron-style)
  const wheels = [];
  for (const z of [1.15, -1.15]) {
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.58, z);
    pivot.rotation.y = Math.PI / 2;
    chassis.add(pivot);
    const spin = new THREE.Group();
    pivot.add(spin);

    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.08, 8, 36), black);
    spin.add(tire);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.035, 6, 40), neon);
    spin.add(rim);
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.40, 32),
      new THREE.MeshBasicMaterial({
        color: colorHex, transparent: true, opacity: 0.32,
        blending: THREE.AdditiveBlending, depthWrite: false,
        side: THREE.DoubleSide, toneMapped: false,
      })
    );
    spin.add(disc);
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.018, 4, 48), neonSoft
    );
    spin.add(halo);
    wheels.push(spin);
  }

  // Rider — low silhouette, helmet glow only
  const rider = new THREE.Group();
  rider.position.set(0, 0.22, -0.12);
  chassis.add(rider);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.34, 4, 8), black);
  torso.position.set(0, 0.95, 0.05);
  torso.rotation.x = 1.15;
  rider.add(torso);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), black);
  helmet.position.set(0, 1.18, 0.42);
  rider.add(helmet);
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.185, 16, 12, Math.PI * 0.2, Math.PI * 0.6, Math.PI * 0.35, Math.PI * 0.35),
    neon
  );
  visor.position.copy(helmet.position);
  rider.add(visor);

  // Underglow — tight, sharp
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(1.15, 28),
    new THREE.MeshBasicMaterial({
      color: colorHex, transparent: true, opacity: 0.10,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.03;
  chassis.add(pool);

  // Headlight cone — subtler
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.7, 4.8, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: colorHex, transparent: true, opacity: 0.04,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    })
  );
  cone.rotation.x = Math.PI / 2;
  cone.position.set(0, 0.85, 4.0);
  chassis.add(cone);

  let shield = null;
  if (isPlayer) {
    const light = new THREE.PointLight(colorHex, 12, 22, 2);
    light.position.set(0, 1.8, 0.4);
    group.add(light);

    shield = new THREE.Group();
    const bubble = new THREE.Mesh(
      new THREE.SphereGeometry(1.85, 24, 16),
      new THREE.MeshBasicMaterial({
        color: 0x9df8ff, transparent: true, opacity: 0.12,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      })
    );
    const rimS = new THREE.Mesh(
      new THREE.TorusGeometry(1.82, 0.035, 6, 56),
      new THREE.MeshBasicMaterial({
        color: 0xbdf9ff, transparent: true, opacity: 0.85,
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
    this.group.scale.setScalar(1.22);
    scene.add(this.group);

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
      x: this.pos.x - this.dir.x * 1.55,
      z: this.pos.y - this.dir.y * 1.55,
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
      this.grade = ground.ramp
        ? ground.slope * (ground.ramp.dir > 0 ? this.dir.y : -this.dir.y)
        : 0;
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
    this.rider.rotation.z = this.lean * 0.4;
    this.boostVisual += ((wantBoost ? 1 : 0) - this.boostVisual) * Math.min(1, dt * 6);
    const wheelie = this.boostVisual * 0.17;
    const pitchTarget = this.airborne
      ? THREE.MathUtils.clamp(-this.vy * 0.03, -0.3, 0.2)
      : -Math.atan(this.grade) - wheelie - 0.02 * this.boostVisual;
    this.chassis.rotation.x += (pitchTarget - this.chassis.rotation.x) * Math.min(1, dt * 8);
    this.chassis.position.y = 0.02 * this.boostVisual + 0.05 * this.boostVisual;

    if (this.flames) {
      const lit = this.boostVisual > 0.06;
      this.flames.visible = lit;
      if (lit) {
        const flick = 0.75 + Math.random() * 0.5;
        this.flames.scale.set(
          1 + this.boostVisual * 0.3,
          1,
          (0.3 + this.boostVisual * 0.9) * flick
        );
        for (const c of this.flames.children) {
          c.scale.y = 0.7 + Math.random() * 0.5 + this.boostVisual * 0.35;
        }
        this.flames.rotation.z = Math.sin(performance.now() * 0.04) * 0.06;
      }
      if (this.flameLight) this.flameLight.intensity = this.boostVisual * 9;
    }
    if (this.flameSprite) {
      const lit = this.boostVisual > 0.06;
      this.flameSprite.visible = lit;
      if (lit) {
        const flick = 0.75 + Math.random() * 0.5;
        this.flameSprite.scale.set(0.9 + flick * 0.5, 1.3 + flick * 0.7, 1);
        this.flameSprite.material.opacity = 0.3 + flick * 0.3;
        this.flameSprite.material.rotation = Math.sin(performance.now() * 0.02) * 0.15;
      }
    }

    this.wheelSpin += (this.speed * dt) / 0.54;
    for (const w of this.wheels) w.rotation.z = -this.wheelSpin;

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
