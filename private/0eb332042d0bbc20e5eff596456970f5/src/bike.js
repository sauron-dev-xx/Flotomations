// Light cycle + light ribbon trail.
import * as THREE from 'three';

const TRAIL_SPACING = 1.0;
const MAX_POINTS = 62;          // ~60 m of live trail
const TRAIL_HALF_WIDTH = 0.42;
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
    const r = this.color.r * 0.25, g = this.color.g * 0.25, b = this.color.b * 0.25;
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

  const dark = new THREE.MeshStandardMaterial({
    color: 0x0e1827, metalness: 0.9, roughness: 0.32,
    emissive: 0x071826, emissiveIntensity: 0.55,
  });
  const darker = new THREE.MeshStandardMaterial({ color: 0x04070d, metalness: 0.7, roughness: 0.5 });
  const glow = new THREE.MeshStandardMaterial({
    color: 0x04060c, emissive: colorHex, emissiveIntensity: 1.15, metalness: 0.5, roughness: 0.35,
  });
  const glowSoft = new THREE.MeshBasicMaterial({ color: colorHex, toneMapped: false });
  const rimMat = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.4,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });

  // chassis core
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 2.75), dark);
  body.position.y = 0.80;
  chassis.add(body);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 1.0), dark);
  nose.position.set(0, 0.94, 1.58);
  nose.rotation.x = -0.1;
  chassis.add(nose);

  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.8), darker);
  tail.position.set(0, 0.70, -1.55);
  chassis.add(tail);

  // glowing flank strips
  for (const sx of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, 2.3), glow);
    strip.position.set(sx * 0.31, 0.80, 0.05);
    chassis.add(strip);

    const bellyStrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 2.0), glowSoft);
    bellyStrip.position.set(sx * 0.35, 0.52, 0);
    chassis.add(bellyStrip);
  }

  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 2.2), glow);
  spine.position.set(0, 1.04, 0.08);
  chassis.add(spine);

  // rear light bar
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.05), glow);
  bar.position.set(0, 0.88, -1.98);
  chassis.add(bar);

  // afterburner flame, visible while boosting
  const flames = new THREE.Group();
  flames.position.set(0, 0.80, -2.04);
  const flameOuter = new THREE.MeshBasicMaterial({
    color: 0xff5a12, transparent: true, opacity: 0.7,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    side: THREE.DoubleSide,
  });
  const flameCore = new THREE.MeshBasicMaterial({
    color: 0xffc46a, transparent: true, opacity: 0.75,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 3; i++) {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.20 + i * 0.06, 1.7 + i * 0.4, 8, 1, true),
      i === 0 ? flameCore : flameOuter
    );
    cone.rotation.x = -Math.PI / 2;
    cone.position.set((i - 1) * 0.16, (i - 1) * 0.04, -0.2);
    flames.add(cone);
  }
  const nozzle = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), flameOuter);
  nozzle.position.set(0, 0, 0.05);
  flames.add(nozzle);
  flames.visible = false;
  chassis.add(flames);

  const flameSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: flameTexture(), color: 0xffd2a0, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  flameSprite.position.set(0, 0.58, -2.35);
  flameSprite.scale.set(1.6, 2.3, 1);
  flameSprite.visible = false;
  chassis.add(flameSprite);

  let flameLight = null;
  if (isPlayer) {
    flameLight = new THREE.PointLight(0xff8a2e, 0, 12, 2);
    flameLight.position.set(0, 0.9, -2.4);
    group.add(flameLight);
  }

  // headlight
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.05), glowSoft);
  lamp.position.set(0, 0.96, 2.1);
  chassis.add(lamp);

  // wheels
  const wheels = [];
  for (const z of [1.3, -1.3]) {
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.70, z);
    pivot.rotation.y = Math.PI / 2;
    chassis.add(pivot);

    const spin = new THREE.Group();
    pivot.add(spin);

    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.15, 10, 30), darker);
    spin.add(tire);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.05, 6, 34), glow);
    rim.position.z = 0.02;
    spin.add(rim);

    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.70, 0.03, 4, 40), rimMat);
    spin.add(halo);

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.44, 28),
      new THREE.MeshBasicMaterial({
        color: colorHex, transparent: true, opacity: 0.26,
        blending: THREE.AdditiveBlending, depthWrite: false,
        side: THREE.DoubleSide, toneMapped: false,
      })
    );
    spin.add(disc);

    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), dark);
      spoke.rotation.z = (i / 3) * Math.PI;
      spin.add(spoke);
    }

    wheels.push(spin);
  }

  // rider
  const rider = new THREE.Group();
  rider.position.set(0, 0.30, -0.05);
  chassis.add(rider);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10), dark);
  torso.position.set(0, 1.02, -0.10);
  torso.rotation.x = 1.0;
  rider.add(torso);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.215, 18, 14), dark);
  helmet.position.set(0, 1.30, 0.40);
  rider.add(helmet);

  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.223, 18, 14, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.35, Math.PI * 0.35),
    new THREE.MeshBasicMaterial({ color: colorHex, toneMapped: false })
  );
  visor.position.copy(helmet.position);
  rider.add(visor);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 5, 20), glow);
  collar.position.set(0, 1.18, 0.26);
  collar.rotation.x = Math.PI / 2;
  rider.add(collar);

  // arms
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.36, 3, 6), dark);
    arm.position.set(sx * 0.25, 1.06, 0.48);
    arm.rotation.set(1.15, 0, sx * 0.35);
    rider.add(arm);
  }

  // underglow pool
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(1.6, 24),
    new THREE.MeshBasicMaterial({
      color: colorHex, transparent: true, opacity: 0.07,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.04;
  chassis.add(pool);

  // soft headlight cone
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.9, 5.4, 18, 1, true),
    new THREE.MeshBasicMaterial({
      color: colorHex, transparent: true, opacity: 0.035,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    })
  );
  cone.rotation.x = Math.PI / 2;
  cone.position.set(0, 0.95, 4.4);
  chassis.add(cone);

  // wireframe accents
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.56, 0.52, 2.32)),
    new THREE.LineBasicMaterial({ color: 0xbfefff, transparent: true, opacity: 0.45, toneMapped: false })
  );
  edges.position.y = 0.82;
  chassis.add(edges);

  let shield = null;
  if (isPlayer) {
    const light = new THREE.PointLight(0x9df8ff, 16, 24, 2);
    light.position.set(0, 2.2, 0);
    group.add(light);

    shield = new THREE.Group();
    const bubble = new THREE.Mesh(
      new THREE.SphereGeometry(2.0, 20, 14),
      new THREE.MeshBasicMaterial({
        color: 0x9df8ff, transparent: true, opacity: 0.16,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      })
    );
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(1.95, 0.05, 6, 48),
      new THREE.MeshBasicMaterial({
        color: 0xbdf9ff, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    rim.rotation.x = Math.PI / 2;
    shield.add(bubble, rim);
    shield.visible = false;
    group.add(shield);
  }

  return { group, chassis, rider, wheels, shield, flames, flameLight,
    flameSprite };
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
    this.group.scale.setScalar(1.18);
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
