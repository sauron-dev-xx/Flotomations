// Sportbike + light ribbon trail.
import * as THREE from 'three';
import { makeBikeMesh } from './bike_model.js?v=20261220f';

const TRAIL_SPACING = 1.0;
const MAX_POINTS = 48;          // ~60 m of live trail
const TRAIL_HALF_WIDTH = 0.13;
const TRAIL_GLOW_HALF_WIDTH = 0.62;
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
    this.glowPositions = new Float32Array(MAX_POINTS * 2 * 3);
    this.glowColors = new Float32Array(MAX_POINTS * 2 * 4);
    const indices = new Uint16Array((MAX_POINTS - 1) * 6);
    for (let i = 0; i < MAX_POINTS - 1; i++) {
      const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
      const o = i * 6;
      indices[o] = a; indices[o + 1] = b; indices[o + 2] = c;
      indices[o + 3] = b; indices[o + 4] = d; indices[o + 5] = c;
    }

    // ---- core ribbon: crisp bright line -----------------------------------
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
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
    this.geometry = geo;

    // ---- wide halo ribbon: cheap bloom-friendly glow on the floor ----------
    const glowGeo = new THREE.BufferGeometry();
    this.glowPosAttr = new THREE.BufferAttribute(this.glowPositions, 3);
    this.glowPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.glowColAttr = new THREE.BufferAttribute(this.glowColors, 4);
    this.glowColAttr.setUsage(THREE.DynamicDrawUsage);
    glowGeo.setAttribute('position', this.glowPosAttr);
    glowGeo.setAttribute('color', this.glowColAttr);
    glowGeo.setIndex(new THREE.BufferAttribute(indices.slice(), 1));
    glowGeo.setDrawRange(0, 0);
    this.glowMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    this.glowMesh = new THREE.Mesh(glowGeo, this.glowMaterial);
    this.glowMesh.frustumCulled = false;
    this.glowMesh.visible = false;
    this.glowMesh.renderOrder = 2;
    scene.add(this.glowMesh);
    this.glowGeometry = glowGeo;
  }

  reset() {
    this.points.length = 0;
    this.mesh.visible = false;
    this.glowMesh.visible = false;
    this.geometry.setDrawRange(0, 0);
    this.glowGeometry.setDrawRange(0, 0);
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
    if (n < 2) {
      this.mesh.visible = false;
      this.glowMesh.visible = false;
      this.geometry.setDrawRange(0, 0);
      this.glowGeometry.setDrawRange(0, 0);
      return;
    }

    const pos = this.positions, col = this.colors;
    const gpos = this.glowPositions, gcol = this.glowColors;
    const r = this.color.r * 1.55 + 0.10, g = this.color.g * 1.55 + 0.10, b = this.color.b * 1.55 + 0.10;
    const fadeSpan = Math.max(2, Math.floor(n * 0.35));

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const nx = -p.dz * TRAIL_HALF_WIDTH;
      const nz = p.dx * TRAIL_HALF_WIDTH;
      const o = i * 6;
      pos[o] = p.x + nx; pos[o + 1] = TRAIL_HEIGHT; pos[o + 2] = p.z + nz;
      pos[o + 3] = p.x - nx; pos[o + 4] = TRAIL_HEIGHT; pos[o + 5] = p.z - nz;

      const gnx = -p.dz * TRAIL_GLOW_HALF_WIDTH;
      const gnz = p.dx * TRAIL_GLOW_HALF_WIDTH;
      gpos[o] = p.x + gnx; gpos[o + 1] = TRAIL_HEIGHT - 0.012; gpos[o + 2] = p.z + gnz;
      gpos[o + 3] = p.x - gnx; gpos[o + 4] = TRAIL_HEIGHT - 0.012; gpos[o + 5] = p.z - gnz;

      // fade the oldest tail out so it visually dissolves instead of popping
      const t = i / fadeSpan;
      const fade = t >= 1 ? 1 : t * t * (3 - 2 * t);
      const c = i * 8;
      col[c] = r; col[c + 1] = g; col[c + 2] = b; col[c + 3] = fade;
      col[c + 4] = r; col[c + 5] = g; col[c + 6] = b; col[c + 7] = fade;
      const ga = 0.32 * fade;
      gcol[c] = this.color.r; gcol[c + 1] = this.color.g; gcol[c + 2] = this.color.b; gcol[c + 3] = ga;
      gcol[c + 4] = this.color.r; gcol[c + 5] = this.color.g; gcol[c + 6] = this.color.b; gcol[c + 7] = ga;
    }

    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.glowPosAttr.needsUpdate = true;
    this.glowColAttr.needsUpdate = true;
    this.geometry.setDrawRange(0, (n - 1) * 6);
    this.glowGeometry.setDrawRange(0, (n - 1) * 6);
    this.mesh.visible = true;
    this.glowMesh.visible = true;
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

  /** Squared distance from (x,z) to the closest live segment (near-miss scoring). */
  minDistSq(x, z) {
    const pts = this.points;
    let best = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const d = distToSegmentSq(x, z, a.x, a.z, b.x, b.z);
      if (d < best) best = d;
    }
    return best;
  }
}

// ---------------------------------------------------------------------------
// mesh construction
// ---------------------------------------------------------------------------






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
    this.flameSprites = m.flameSprites || [];
    this.pool = m.pool;
    this.shadow = m.shadow;
    this.sonicAura = m.sonicAura;
    this.group.scale.setScalar(1.04);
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
    this.streak = 0;
    this.eliminated = false;
    this.stunt = null;
    this.stuntCd = 0;
    this.stuntStart = null;
    this._stuntSide = 1;
    this.sonicTime = 0;
  }

  reset(spawn) {
    this.lives = 3;
    this.frags = 0;
    this.streak = 0;
    this.eliminated = false;
    this.aiSteer = 0;
    this.stunt = null;
    this.stuntCd = 0;
    this.stuntStart = null;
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
    this.stunt = null;
    this.stuntCd = 0;
    this.stuntStart = null;
    this.sonicTime = 0;
    this._slowT = 0;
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
      x: this.pos.x - this.dir.x * 1.05,
      z: this.pos.y - this.dir.y * 1.05,
    };
  }

  update(dt, input, groundAt = null) {
    if (!this.alive) return;

    if (this.stuntCd > 0) this.stuntCd = Math.max(0, this.stuntCd - dt);
    if (!this.stunt && this.speed > 14 && !this.airborne) {
      if (input.wheelie) this.startStunt('wheelie');
      else if (input.stoppie) this.startStunt('stoppie');
    }
    let stuntK = 0;
    if (this.stunt) {
      const s = this.stunt;
      s.t += dt;
      const rampIn = Math.min(1, s.t / 0.16);
      const rampOut = Math.min(1, Math.max(0, (s.dur - s.t) / 0.26));
      stuntK = Math.min(rampIn, rampOut);
      stuntK = stuntK * stuntK * (3 - 2 * stuntK);
      if (s.t >= s.dur) { this.stunt = null; stuntK = 0; }
    }

    const sonic = this.sonicTime > 0;
    const wantBoost = !!input.boost && this.boostMeter > 0.03 && !input.brake;
    const highSpeed = this.speed > 26;
    if (wantBoost) {
      // ignition kick: a punch of acceleration the instant boost engages
      if (!this._wasBoost) this.speed = Math.min((this.isPlayer ? 41 : 39), this.speed + 2.8);
      this.boostMeter = Math.max(0, this.boostMeter - dt * 0.38);
    } else {
      this.boostMeter = Math.min(1, this.boostMeter + dt * 0.18);
    }
    this._wasBoost = wantBoost;

    const streakBoost = 1 + Math.min(0.35, (this.streak || 0) * 0.05);
    const targetSpeed = (input.brake ? 16 : sonic ? 52 : wantBoost ? 39 : 27)
      * this.speedScale * (input.brake ? 1 : streakBoost);
    const accel = sonic ? 3.4 : targetSpeed > this.speed ? 2.6 : 4.2;
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * accel);
    if (this.stunt && this.stunt.type === 'stoppie') {
      this.speed = Math.max(12, this.speed - 10 * dt);
    }

    this.steer += (input.steer - this.steer) * Math.min(1, dt * 9);
    // Speed-sensitive bite: crisp low-speed turns, wide sweeping arcs at boost.
    const spNorm = Math.min(1, this.speed / 39);
    const stuntTurn = this.stunt ? (this.stunt.type === 'wheelie' ? 0.72 : 0.55) : 1;
    const sonicTurn = sonic ? 0.86 : 1;
    const turnRate = (this.isPlayer ? 2.5 : 2.32)
      * (1.14 - Math.min(1, spNorm) * 0.36) * (input.brake ? 1.34 : 1) * stuntTurn * sonicTurn;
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
        if (ground.signedSlope !== undefined) {
          this.grade = ground.signedSlope * (ground.ramp.axis === 'x' ? this.dir.x : this.dir.y);
        } else {
          this.grade = ground.slope * (ground.ramp.dir > 0 ? this.dir.y : -this.dir.y);
        }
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
        this.vy = this.speed * 0.38 + Math.max(0, this.grade) * this.speed * 0.90;
      }
      this.vy -= 30 * dt;
      this.y += this.vy * dt;
      this.grade = 0;
      if (this.y <= ground.h) {
        this.y = ground.h;
        this.vy = 0;
        this.airborne = false;
      }
    }

    this.syncTransform();

    // Low-speed stall fuse: if the bike is crawling/stopped too long, it
    // overheats and blows (mostly triggered after chained wall hits).
    if (!this.airborne && this.speed < 4 && this.alive) {
      this._slowT = (this._slowT || 0) + dt;
    } else {
      this._slowT = 0;
    }

    // body english
    const leanTarget = -this.steer * 0.40 * Math.min(1, this.speed / 26);
    this.lean += (leanTarget - this.lean) * Math.min(1, dt * 8);
    this.chassis.rotation.z = this.lean;
    this.boostVisual += (((wantBoost || sonic || highSpeed) ? 1 : 0) - this.boostVisual) * Math.min(1, dt * 6);
    if (this.pool) {
      const pv = this.boostVisual;
      this.pool.material.opacity = 0.06 + pv * 0.14 + (sonic ? 0.10 : 0) + Math.min(0.03, this.speed / 900);
      this.pool.scale.set(1 + pv * 0.18 + (sonic ? 0.15 : 0), 1 + pv * 0.26 + (sonic ? 0.20 : 0), 1);
    }
    if (this.sonicAura) {
      if (sonic) {
        this.sonicAura.visible = true;
        const pulse = 1 + Math.sin(performance.now() * 0.022) * 0.08;
        this.sonicAura.scale.setScalar(pulse);
        this.sonicAura.rotation.y += dt * 3.2;
      } else {
        this.sonicAura.visible = false;
      }
    }
    if (this.shadow) {
      this.shadow.material.opacity = 0.58 + this.boostVisual * 0.10;
    }
    const boostPitch = this.boostVisual * 0.06;
    let stuntAngle = 0;
    if (this.stunt) {
      const amp = this.stunt.type === 'wheelie' ? 0.50 : 0.40;
      stuntAngle = (this.stunt.type === 'wheelie' ? -amp : amp) * stuntK;
    }
    const pitchTarget = (this.airborne
      ? THREE.MathUtils.clamp(-this.vy * 0.03, -0.3, 0.2)
      : -Math.atan(this.grade) - boostPitch) + stuntAngle;
    this.chassis.rotation.x += (pitchTarget - this.chassis.rotation.x)
      * Math.min(1, dt * (this.stunt ? 14 : 8));
    // Rotate around the tire that stays on the road: rear for a wheelie,
    // front for a stoppie, so the lifted wheel reads clearly off the floor.
    const pivotLift = this.stunt ? 0.70 * Math.abs(Math.sin(stuntAngle)) : 0;
    this.chassis.position.y = 0.02 * this.boostVisual + 0.03 * this.boostVisual + pivotLift;

    if (this.flames) {
      const lit = this.boostVisual > 0.04 || this.speed > 26;
      this.flames.visible = lit;
      if (lit) {
        const tnow = performance.now();
        const heat = Math.min(1, Math.max(0, (this.speed - 24) / 18));
        const power = 0.34 + this.boostVisual * 0.36 + heat * 0.22;
        for (let i = 0; i < this.flames.children.length; i++) {
          const c = this.flames.children[i];
          const len = 0.55 + Math.random() * 0.35 + this.boostVisual * 0.35 + heat * 0.20;
          const width = (0.85 + Math.random() * 0.18) * power;
          c.scale.set(width, power * len, width);
        }
      }
      if (this.flameLight) this.flameLight.intensity = this.boostVisual * 1.1;
    }
    if (this.flameSprites && this.flameSprites.length) {
      const lit = this.boostVisual > 0.04 || this.speed > 26;
      for (const sp of this.flameSprites) {
        sp.visible = lit;
        if (lit) {
          const flick = 0.8 + Math.random() * 0.4;
          const heat = Math.min(1, Math.max(0, (this.speed - 24) / 18));
          sp.scale.set(
            (0.44 + this.boostVisual * 0.30 + heat * 0.16) * flick,
            (0.58 + this.boostVisual * 0.42 + heat * 0.22) * flick,
            1
          );
          sp.material.opacity = 0.22 + this.boostVisual * 0.22 * flick + heat * 0.10;
          sp.material.rotation = Math.sin(performance.now() * 0.025) * 0.2;
        }
      }
    }

    this.wheelSpin += (this.speed * dt) / 0.35;
    for (const w of this.wheels) w.rotation.x = this.wheelSpin;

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

  startStunt(type) {
    if (!this.alive || this.airborne || this.stunt || this.stuntCd > 0) return false;
    if (this.speed < 14) return false;
    this._stuntSide = -(this._stuntSide || 1);
    const dur = type === 'wheelie' ? 0.95 : 0.85;
    this.stunt = { type, t: 0, dur, side: this._stuntSide };
    this.stuntCd = dur + 0.9;
    this.stuntStart = type;
    return true;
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
    this.streak = 0;
    this.stunt = null;
    this.stuntCd = 0;
    this.stuntStart = null;
    this.sonicTime = 0;
    if (this.sonicAura) this.sonicAura.visible = false;
    this.group.visible = false;
    if (this.shield) this.shield.visible = false;
    this.trail.reset();
  }

  hide() {
    this.group.visible = false;
    this.trail.reset();
  }
}
