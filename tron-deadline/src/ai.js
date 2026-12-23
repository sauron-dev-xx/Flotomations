// AI riders: probe the floor ahead, cut off opponents, stay off walls + trails.
import * as THREE from 'three';

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function probeClearance(bike, heading, ctx, maxDist = 30) {
  const dx = Math.sin(heading);
  const dz = Math.cos(heading);
  const wall = ctx.wall;
  for (let d = 3; d <= maxDist; d += 3) {
    const x = bike.pos.x + dx * d;
    const z = bike.pos.y + dz * d;
    if (Math.abs(x) > wall || Math.abs(z) > wall) return d;
    if (ctx.blocked(x, z, bike)) return d;
    for (const o of ctx.bikes) {
      if (o === bike || !o.alive) continue;
      const ox = x - o.pos.x, oz = z - o.pos.y;
      if (ox * ox + oz * oz < 4.2 * 4.2) return d;
    }
  }
  return maxDist;
}

/**
 * ctx: { bikes, wall, blocked(x, z, selfBike) }
 * returns { steer, brake, boost }
 */
export function aiThink(bike, ctx, dt) {
  if (!bike.alive) return { steer: 0, brake: false, boost: false };

  // pick rival: a rider on a kill streak becomes everyone's shared target;
  // otherwise prefer the player, then the nearest opponent.
  let target = null;
  let bestDist = Infinity;
  let maxStreak = 0, maxFrags = 0;
  for (const b of ctx.bikes) {
    if (b === bike || !b.alive) continue;
    maxStreak = Math.max(maxStreak, b.streak || 0);
    maxFrags = Math.max(maxFrags, b.frags || 0);
  }
  for (const b of ctx.bikes) {
    if (b === bike || !b.alive) continue;
    const d = (b.pos.x - bike.pos.x) ** 2 + (b.pos.y - bike.pos.y) ** 2;
    let score = d;
    if (b.isPlayer) score *= 0.62;
    if ((b.streak || 0) >= 2) score *= 0.28;
    if (maxStreak >= 2 && (b.streak || 0) === maxStreak) score *= 0.55;
    if (maxFrags >= 2 && (b.frags || 0) === maxFrags) score *= 0.82;
    if (score < bestDist) { bestDist = score; target = b; }
  }
  const dist = Math.sqrt(bestDist);
  const hunter = !!(target && (target.streak || 0) >= 2);

  // emergency: don't trade paint head-on with another cycle
  for (const o of ctx.bikes) {
    if (o === bike || !o.alive) continue;
    const rx = o.pos.x - bike.pos.x;
    const rz = o.pos.y - bike.pos.y;
    const d2 = rx * rx + rz * rz;
    if (rx * bike.dir.x + rz * bike.dir.y <= 0) continue; // not ahead
    const rvx = o.dir.x * o.speed - bike.dir.x * bike.speed;
    const rvz = o.dir.y * o.speed - bike.dir.y * bike.speed;
    if (rvx * rx + rvz * rz >= 0) continue; // separating
    const closing = Math.hypot(rvx, rvz);
    const trigger = Math.min(60, 10 + closing * 0.9);
    if (d2 > trigger * trigger) continue;
    // swing to whichever side opens the angle most
    let pick = 0, bestOpen = -Infinity;
    for (const off of [-1.2, -0.9, -0.6, 0.6, 0.9, 1.2]) {
      const h = bike.heading + off;
      const nx = Math.sin(h), nz = Math.cos(h);
      const open = -(nx * rx + nz * rz);
      if (open > bestOpen && probeClearance(bike, h, ctx, 20) > 14) {
        bestOpen = open;
        pick = off;
      }
    }
    if (pick !== 0) return { steer: THREE.MathUtils.clamp(pick * 2.5, -1, 1), brake: false, boost: false };
  }

  // aim: chase when far, cut across the target's nose when close
  let aimX = 0, aimZ = 0;
  if (target) {
    const lead = (hunter ? 10 : 14) + Math.min(dist, 30) * 0.2;
    const spread = dist > 34 ? 9 : (hunter ? 3.5 : 5);
    const px = -target.dir.y * bike.aiSide * spread;
    const pz = target.dir.x * bike.aiSide * spread;
    aimX = target.pos.x + target.dir.x * lead + px;
    aimZ = target.pos.y + target.dir.y * lead + pz;
  } else {
    // no rivals: patrol centre
    aimX = Math.sin(bike.heading + 0.6) * 30;
    aimZ = Math.cos(bike.heading + 0.6) * 30;
  }

  const aimAngle = Math.atan2(aimX - bike.pos.x, aimZ - bike.pos.y);
  // imperfect aim so hunters don't lay surgically perfect cut-offs
  bike.aimJitter = bike.aimJitter || { t: 0, off: 0 };
  bike.aimJitter.t -= dt;
  if (bike.aimJitter.t <= 0) {
    bike.aimJitter.t = 1.1 + Math.random() * 1.2;
    bike.aimJitter.off = (Math.random() - 0.5) * 0.9;
  }
  const aimDelta = wrapAngle(aimAngle - bike.heading) + bike.aimJitter.off;

  // scan candidate headings around the current one
  let bestScore = -Infinity;
  let bestOffset = 0;
  let bestClear = 0;
  for (let off = -1.08; off <= 1.081; off += 0.18) {
    const clear = probeClearance(bike, bike.heading + off, ctx);
    if (clear <= 7) continue;
    const aimScore = -Math.abs(wrapAngle(aimDelta - off)) * 6.5;
    const turnPenalty = -Math.abs(off) * 1.4;
    const wallPenalty = clear < 22 ? (22 - clear) * 1.8 : 0;
    const score = Math.min(clear, 30) + aimScore + turnPenalty - wallPenalty;
    if (score > bestScore) { bestScore = score; bestOffset = off; bestClear = clear; }
  }

  if (bestScore === -Infinity) {
    // boxed in: hard brake and yank toward the clearest direction
    let widest = 0, widestOff = 0;
    for (let off = -1.6; off <= 1.61; off += 0.2) {
      const clear = probeClearance(bike, bike.heading + off, ctx, 18);
      if (clear > widest) { widest = clear; widestOff = off; }
    }
    return { steer: Math.sign(widestOff) * 1, brake: true, boost: false };
  }

  const boost = !!target && dist > (hunter ? 24 : 30) && bestClear > 16
    && bike.boostMeter > (hunter ? 0.4 : 0.7);
  const steer = THREE.MathUtils.clamp(bestOffset * 2.4, -1, 1);

  return { steer, brake: bestClear <= 9 && Math.abs(bestOffset) > 0.7, boost };
}
