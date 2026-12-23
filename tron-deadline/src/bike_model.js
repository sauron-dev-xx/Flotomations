// Procedural sportbike + rider for DEADLINE.
// Forward = +Z, up = +Y. All parts below are in metres-ish bike units.
import * as THREE from 'three';

const WHEEL_R = 0.35;     // wheel centre height / outer radius
const TIRE_RADIAL = 0.062; // radial half-thickness of the tyre
const WHEEL_Z = 0.70;     // half wheelbase
const FRONT_TIRE_W = 0.20;
const REAR_TIRE_W = 0.28;

let _flameTex = null;
function flameTexture() {
  if (_flameTex) return _flameTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 3, 64, 64, 62);
  g.addColorStop(0.00, 'rgba(255,255,255,1)');
  g.addColorStop(0.24, 'rgba(255,255,255,0.82)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.28)');
  g.addColorStop(1.00, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  _flameTex = new THREE.CanvasTexture(c);
  _flameTex.colorSpace = THREE.SRGBColorSpace;
  return _flameTex;
}

let _shadowTex = null;
function shadowTexture() {
  if (_shadowTex) return _shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(0,0,0,0.92)');
  g.addColorStop(0.52, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.82, 'rgba(0,0,0,0.14)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  _shadowTex = new THREE.CanvasTexture(c);
  return _shadowTex;
}

let _glowTex = null;
function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.42)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.10)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  _glowTex.colorSpace = THREE.SRGBColorSpace;
  return _glowTex;
}

/** Side-view profile in (z forward, y up), extruded across X with soft bevels. */
function profileGeo(pts, depth, bevel = 0.026) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
    steps: 1,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);   // profile X -> world +Z, extrusion -> world X
  geo.computeVertexNormals();
  return geo;
}

/** Cylinder strut between two [x,y,z] points. */
function strut(a, b, r, mat, seg = 10) {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

/** Rounded limb (capsule) from a to b — used for the rider. */
function limb(a, b, r, mat) {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(r, Math.max(0.005, len - 2 * r), 6, 14),
    mat
  );
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

/** Arc of a torus over a wheel (fender/hugger). Centred at `centerAngle` rad. */
function fenderArc(radius, tube, arc, centerAngle, mat, widthScale = 1) {
  const grp = new THREE.Group();
  const m = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 28, arc), mat);
  m.rotation.y = Math.PI / 2;
  m.scale.z = widthScale;
  grp.rotation.x = centerAngle - arc / 2;
  grp.add(m);
  return grp;
}

// Merge direct static Mesh children of a group by material. Flattens the
// transform into vertex data so e.g. a whole chassis becomes ~12 draw calls
// instead of ~70. InstancedMeshes (spokes/tread) are left intact.
function mergeStaticChildren(parent) {
  const buckets = new Map();
  const remove = [];
  for (const child of parent.children) {
    if (!child.isMesh || child.isInstancedMesh || child.userData.noMerge) continue;
    if (Array.isArray(child.material)) continue;
    const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(
        new Float32Array(g.attributes.position.count * 2), 2));
    }
    child.updateMatrix();
    g.applyMatrix4(child.matrix);
    const key = child.material.uuid;
    let b = buckets.get(key);
    if (!b) { b = { mat: child.material, geos: [] }; buckets.set(key, b); }
    b.geos.push(g);
    remove.push(child);
  }
  for (const c of remove) parent.remove(c);
  for (const { mat, geos } of buckets.values()) {
    if (geos.length === 1) {
      parent.add(new THREE.Mesh(geos[0], mat));
      continue;
    }
    let total = 0;
    for (const g of geos) total += g.attributes.position.count;
    const pos = new Float32Array(total * 3);
    const nor = new Float32Array(total * 3);
    const uvArr = new Float32Array(total * 2);
    let o = 0;
    for (const g of geos) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      uvArr.set(g.attributes.uv.array, o * 2);
      o += n;
      g.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    parent.add(new THREE.Mesh(merged, mat));
  }
}

export function makeBikeMesh(colorHex, isPlayer) {
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);

  const team = new THREE.Color(colorHex);
  const paintColor = team.clone().multiplyScalar(0.86);
  paintColor.lerp(new THREE.Color(0x141820), 0.10);

  // ---------------------------------------------------------------- materials
  const mats = {
    paint: new THREE.MeshPhysicalMaterial({
      color: paintColor, metalness: 0.32, roughness: 0.28,
      clearcoat: 1.0, clearcoatRoughness: 0.07, envMapIntensity: 1.15,
      side: THREE.DoubleSide,
    }),
    paintDark: new THREE.MeshPhysicalMaterial({
      color: paintColor.clone().multiplyScalar(0.5), metalness: 0.3,
      roughness: 0.36, clearcoat: 0.7, clearcoatRoughness: 0.12,
      envMapIntensity: 0.9,
    }),
    carbon: new THREE.MeshPhysicalMaterial({
      color: 0x0b0d12, metalness: 0.45, roughness: 0.32,
      clearcoat: 0.85, clearcoatRoughness: 0.12, envMapIntensity: 1.4,
    }),
    engine: new THREE.MeshStandardMaterial({
      color: 0x20242c, metalness: 0.92, roughness: 0.42, envMapIntensity: 1.25,
    }),
    engineFin: new THREE.MeshStandardMaterial({
      color: 0x3a3f48, metalness: 0.95, roughness: 0.36, envMapIntensity: 1.35,
    }),
    alloy: new THREE.MeshStandardMaterial({
      color: 0xb2bac5, metalness: 1.0, roughness: 0.22, envMapIntensity: 1.7,
    }),
    alloyDark: new THREE.MeshStandardMaterial({
      color: 0x3a404b, metalness: 1.0, roughness: 0.34, envMapIntensity: 1.45,
    }),
    titanium: new THREE.MeshStandardMaterial({
      color: 0x7e8794, metalness: 1.0, roughness: 0.30, envMapIntensity: 1.55,
    }),
    gold: new THREE.MeshStandardMaterial({
      color: 0xa8874a, metalness: 1.0, roughness: 0.24, envMapIntensity: 1.5,
    }),
    frame: new THREE.MeshStandardMaterial({
      color: 0x242933, metalness: 0.95, roughness: 0.36, envMapIntensity: 1.35,
    }),
    swing: new THREE.MeshStandardMaterial({
      color: 0x7c848f, metalness: 1.0, roughness: 0.32, envMapIntensity: 1.45,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0x0a0b0e, metalness: 0.0, roughness: 0.88,
    }),
    rubberTrim: new THREE.MeshStandardMaterial({
      color: 0x121419, metalness: 0.0, roughness: 0.82,
    }),
    rim: new THREE.MeshStandardMaterial({
      color: 0x0d1015, metalness: 0.9, roughness: 0.32, envMapIntensity: 1.2,
    }),
    spoke: new THREE.MeshStandardMaterial({
      color: 0x8b94a1, metalness: 1.0, roughness: 0.32, envMapIntensity: 1.2,
    }),
    brake: new THREE.MeshStandardMaterial({
      color: 0x7d848e, metalness: 1.0, roughness: 0.45, envMapIntensity: 1.0,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x06101b, metalness: 0.25, roughness: 0.04,
      transparent: true, opacity: 0.68, clearcoat: 1.0,
      clearcoatRoughness: 0.02, envMapIntensity: 2.1, side: THREE.DoubleSide,
    }),
    neon: new THREE.MeshStandardMaterial({
      color: 0x030508, emissive: colorHex, emissiveIntensity: 1.9,
      metalness: 0.2, roughness: 0.35,
    }),
    wheelGlow: new THREE.MeshStandardMaterial({
      color: 0x030508, emissive: colorHex, emissiveIntensity: 3.4,
      metalness: 0.15, roughness: 0.28,
    }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xe6f3ff, emissive: 0xd3efff, emissiveIntensity: 2.3,
      metalness: 0.1, roughness: 0.2,
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0x2a0308, emissive: 0xff2446, emissiveIntensity: 2.2,
      metalness: 0.1, roughness: 0.3,
    }),
    // Rider racing leathers / helmet
    leather: new THREE.MeshPhysicalMaterial({
      color: 0x0d1016, metalness: 0.1, roughness: 0.55,
      clearcoat: 0.3, clearcoatRoughness: 0.35, envMapIntensity: 0.7,
    }),
    suitPaint: new THREE.MeshPhysicalMaterial({
      color: paintColor.clone().lerp(new THREE.Color(0x0d1016), 0.32),
      metalness: 0.12, roughness: 0.46, clearcoat: 0.35,
      clearcoatRoughness: 0.25, envMapIntensity: 0.75,
    }),
    suitWhite: new THREE.MeshPhysicalMaterial({
      color: 0x7a838f, metalness: 0.05, roughness: 0.58,
      clearcoat: 0.15, clearcoatRoughness: 0.3, envMapIntensity: 0.55,
    }),
    helmet: new THREE.MeshPhysicalMaterial({
      color: team.clone().lerp(new THREE.Color(0xffffff), 0.08),
      metalness: 0.25, roughness: 0.22, clearcoat: 0.85,
      clearcoatRoughness: 0.05, envMapIntensity: 1.05,
    }),
    visor: new THREE.MeshPhysicalMaterial({
      color: 0x02040a, metalness: 0.9, roughness: 0.06,
      clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.6,
    }),
  };

  // ---------------------------------------------------------------- wheels
  function makeWheel(z, tireWidth, isFront) {
    const pivot = new THREE.Group();
    pivot.position.set(0, WHEEL_R, z);
    const spin = new THREE.Group();
    pivot.add(spin);

    const ringR = WHEEL_R - TIRE_RADIAL;
    const halfW = tireWidth / 2;

    // Wide radial tyre — torus stretched along the axle.
    const tire = new THREE.Mesh(
      new THREE.TorusGeometry(ringR, TIRE_RADIAL, 18, 64),
      mats.rubber
    );
    tire.rotation.y = Math.PI / 2;
    tire.scale.z = halfW / TIRE_RADIAL;
    spin.add(tire);

    // Raised tread bands around the circumference (two rows + centre groove).
    const TREAD_COUNT = 56;
    const treadGeo = new THREE.BoxGeometry(tireWidth * 0.27, 0.0045, 0.016);
    const tread = new THREE.InstancedMesh(treadGeo, mats.rubberTrim, TREAD_COUNT);
    const tDummy = new THREE.Object3D();
    const treadR = ringR + TIRE_RADIAL * 0.955;
    for (let i = 0; i < TREAD_COUNT; i++) {
      const ang = (i / TREAD_COUNT) * Math.PI * 2;
      const row = i % 2 ? 1 : -1;
      tDummy.position.set(row * tireWidth * 0.19, Math.cos(ang) * treadR, Math.sin(ang) * treadR);
      tDummy.rotation.set(ang, 0, 0);
      tDummy.updateMatrix();
      tread.setMatrixAt(i, tDummy.matrix);
    }
    tread.instanceMatrix.needsUpdate = true;
    spin.add(tread);

    // Sidewall ribs (subtle moulded rubber detail).
    for (const sx of [-1, 1]) {
      for (const dr of [-0.022, 0.018]) {
        const rib = new THREE.Mesh(
          new THREE.TorusGeometry(ringR + dr, 0.0055, 5, 48),
          mats.rubberTrim
        );
        rib.rotation.y = Math.PI / 2;
        rib.position.x = sx * (halfW * 0.88);
        spin.add(rib);
      }
    }

    const rimR = ringR - TIRE_RADIAL * 0.94; // sits inside the tire bead
    // Slim hub drum only — the barrel no longer hides the spokes.
    const hubDrum = new THREE.Mesh(
      new THREE.CylinderGeometry(rimR * 0.34, rimR * 0.38, tireWidth * 0.62, 20),
      mats.rim
    );
    hubDrum.rotation.z = Math.PI / 2;
    spin.add(hubDrum);

    // Rim lips + bright Tron light rings on the tyre sidewalls.
    for (const sx of [-1, 1]) {
      const lip = new THREE.Mesh(
        new THREE.TorusGeometry(rimR + 0.004, 0.011, 8, 48),
        mats.spoke
      );
      lip.rotation.y = Math.PI / 2;
      lip.position.x = sx * tireWidth * 0.34;
      spin.add(lip);

      // Large glowing ring on the tyre sidewall (classic Tron wheel).
      const tireGlow = new THREE.Mesh(
        new THREE.TorusGeometry(ringR + TIRE_RADIAL * 0.12, 0.020, 8, 56),
        mats.wheelGlow
      );
      tireGlow.rotation.y = Math.PI / 2;
      tireGlow.position.x = sx * tireWidth * 0.455;
      spin.add(tireGlow);

      // Inner concentric rim glow.
      const rimGlow = new THREE.Mesh(
        new THREE.TorusGeometry(rimR * 0.55, 0.011, 8, 40),
        mats.wheelGlow
      );
      rimGlow.rotation.y = Math.PI / 2;
      rimGlow.position.x = sx * tireWidth * 0.43;
      spin.add(rimGlow);
    }

    // Five split spokes per side — instanced (3 draw calls per wheel).
    const dummy = new THREE.Object3D();
    const spokeGeo = new THREE.BoxGeometry(0.022, rimR * 0.78, 0.030);
    spokeGeo.translate(0, rimR * 0.54, 0);
    const spokes = new THREE.InstancedMesh(spokeGeo, mats.spoke, 10);
    const tipMeshes = [-1, 1].map((s) => {
      const g2 = new THREE.BoxGeometry(0.018, rimR * 0.30, 0.020);
      g2.rotateX(s * 0.42);
      g2.translate(0, rimR * 0.90, s * 0.022);
      return new THREE.InstancedMesh(g2, mats.spoke, 10);
    });
    let spokeIdx = 0;
    for (const sx of [-1, 1]) {
      const faceX = sx * tireWidth * 0.39;
      for (let i = 0; i < 5; i++) {
        dummy.position.set(faceX, 0, 0);
        dummy.rotation.set((i / 5) * Math.PI * 2, 0, 0);
        dummy.updateMatrix();
        spokes.setMatrixAt(spokeIdx, dummy.matrix);
        tipMeshes[0].setMatrixAt(spokeIdx, dummy.matrix);
        tipMeshes[1].setMatrixAt(spokeIdx, dummy.matrix);
        spokeIdx++;
      }
    }
    spokes.instanceMatrix.needsUpdate = true;
    spin.add(spokes);
    for (const tm of tipMeshes) {
      tm.instanceMatrix.needsUpdate = true;
      spin.add(tm);
    }

    for (const sx of [-1, 1]) {
      // Brake disc (front both sides, rear right side only) sits inboard.
      if (isFront || sx > 0) {
        const discR = isFront ? rimR * 0.82 : rimR * 0.68;
        const disc = new THREE.Mesh(
          new THREE.TorusGeometry(discR, isFront ? 0.017 : 0.014, 6, 40),
          mats.brake
        );
        disc.rotation.y = Math.PI / 2;
        disc.position.x = sx * tireWidth * 0.26;
        spin.add(disc);

        const caliper = new THREE.Mesh(
          new THREE.BoxGeometry(0.036, 0.085, 0.055),
          mats.alloyDark
        );
        caliper.position.set(sx * tireWidth * 0.29, isFront ? -0.09 : 0.10, -0.13);
        spin.add(caliper);
      }
    }

    // Hub + axle + centre accent.
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(rimR * 0.26, rimR * 0.30, tireWidth * 0.88, 20),
      mats.alloyDark
    );
    hub.rotation.z = Math.PI / 2;
    spin.add(hub);

    const axle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.021, 0.021, tireWidth + 0.05, 14),
      mats.alloy
    );
    axle.rotation.z = Math.PI / 2;
    spin.add(axle);

    for (const sx of [-1, 1]) {
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.042, 0.014, 18),
        mats.alloy
      );
      cap.rotation.z = Math.PI / 2;
      cap.position.x = sx * tireWidth * 0.45;
      spin.add(cap);
      const dot = new THREE.Mesh(
        new THREE.TorusGeometry(0.034, 0.009, 6, 20),
        mats.wheelGlow
      );
      dot.rotation.y = Math.PI / 2;
      dot.position.x = sx * (tireWidth * 0.45 + 0.009);
      spin.add(dot);
    }

    chassis.add(pivot);
    mergeStaticChildren(spin);
    return spin;
  }

  const wheels = [
    makeWheel(WHEEL_Z, FRONT_TIRE_W, true),
    makeWheel(-WHEEL_Z, REAR_TIRE_W, false),
  ];

  // ---------------------------------------------------------------- engine / frame
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.31, 0.42), mats.engine);
  engine.position.set(0, 0.47, 0.02);
  chassis.add(engine);

  for (const sx of [-1, 1]) {
    const cover = new THREE.Mesh(
      new THREE.CylinderGeometry(0.100, 0.100, 0.075, 24),
      mats.engine
    );
    cover.rotation.z = Math.PI / 2;
    cover.position.set(sx * 0.142, 0.46, 0.03);
    chassis.add(cover);
    const bolt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.034, 0.085, 16),
      mats.alloy
    );
    bolt.rotation.z = Math.PI / 2;
    bolt.position.set(sx * 0.154, 0.46, 0.03);
    chassis.add(bolt);
  }

  // Cylinder fins / top end.
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.020, 0.115),
      mats.engineFin
    );
    fin.position.set(0, 0.585 + i * 0.028, 0.15 - i * 0.014);
    fin.rotation.x = -0.42;
    chassis.add(fin);
  }
  const sump = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.055, 0.34), mats.carbon);
  sump.position.set(0, 0.305, 0.01);
  chassis.add(sump);

  // Trellis frame tubes visible either side of the engine.
  const framePairs = [
    [[0.10, 0.88, 0.38], [0.16, 0.58, 0.10]],
    [[0.16, 0.58, 0.10], [0.15, 0.46, -0.16]],
    [[0.10, 0.88, 0.38], [0.17, 0.72, 0.02]],
    [[0.17, 0.72, 0.02], [0.15, 0.46, -0.16]],
    [[0.17, 0.72, 0.02], [0.17, 0.46, 0.03]],
    [[0.16, 0.58, 0.10], [0.17, 0.46, 0.03]],
  ];
  for (const sx of [-1, 1]) {
    for (const [a, b] of framePairs) {
      chassis.add(strut([sx * a[0], a[1], a[2]], [sx * b[0], b[1], b[2]], 0.013, mats.frame));
    }
  }
  chassis.add(strut([-0.16, 0.58, 0.10], [0.16, 0.58, 0.10], 0.012, mats.frame));
  chassis.add(strut([-0.15, 0.46, -0.16], [0.15, 0.46, -0.16], 0.014, mats.frame));

  // Swingarm, chain, sprocket.
  for (const sx of [-1, 1]) {
    chassis.add(strut([sx * 0.155, 0.45, -0.16], [sx * 0.148, 0.35, -WHEEL_Z], 0.030, mats.swing));
  }
  const sprocket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.085, 0.022, 24),
    mats.alloyDark
  );
  sprocket.rotation.z = Math.PI / 2;
  sprocket.position.set(-0.165, 0.35, -WHEEL_Z);
  chassis.add(sprocket);
  chassis.add(strut([-0.165, 0.445, -0.08], [-0.165, 0.425, -WHEEL_Z], 0.010, mats.frame));
  chassis.add(strut([-0.165, 0.385, -0.08], [-0.165, 0.275, -WHEEL_Z], 0.010, mats.frame));

  // USD front forks + triple clamps.
  for (const sx of [-1, 1]) {
    chassis.add(strut([sx * 0.105, 0.93, 0.41], [sx * 0.112, 0.62, 0.55], 0.027, mats.frame));
    chassis.add(strut([sx * 0.112, 0.62, 0.55], [sx * 0.105, WHEEL_R, WHEEL_Z], 0.022, mats.gold));
  }
  const clampTop = new THREE.Mesh(new THREE.BoxGeometry(0.285, 0.045, 0.085), mats.alloyDark);
  clampTop.position.set(0, 0.925, 0.415);
  clampTop.rotation.x = -0.28;
  chassis.add(clampTop);
  const clampLow = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.04, 0.075), mats.alloyDark);
  clampLow.position.set(0, 0.76, 0.50);
  clampLow.rotation.x = -0.45;
  chassis.add(clampLow);

  // Riderless sci-fi cockpit: no clip-on bars or grips.

  // Twin exhaust headers + left/right mufflers.
  const mufflerStarts = [];
  const mufflerEnds = [];
  const mufflerDirs = [];
  for (const sx of [-1, 1]) {
    const headerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.055, 0.56, 0.23),
      new THREE.Vector3(sx * 0.095, 0.34, 0.24),
      new THREE.Vector3(sx * 0.065, 0.25, 0.06),
      new THREE.Vector3(sx * 0.16, 0.30, -0.14),
    ]);
    chassis.add(new THREE.Mesh(new THREE.TubeGeometry(headerCurve, 26, 0.022, 8), mats.titanium));

    const start = new THREE.Vector3(sx * 0.17, 0.32, -0.26);
    const end = new THREE.Vector3(sx * 0.225, 0.50, -0.68);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.070, len * 0.86, 18),
      mats.titanium
    );
    m.position.copy(start).lerp(end, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    chassis.add(m);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.055, 18), mats.carbon);
    tip.position.copy(end);
    tip.quaternion.copy(m.quaternion);
    chassis.add(tip);
    const glow = new THREE.Mesh(new THREE.TorusGeometry(0.051, 0.007, 6, 20), mats.neon);
    glow.position.copy(end).addScaledVector(dir.clone().normalize(), 0.03);
    glow.quaternion.copy(m.quaternion);
    chassis.add(glow);
    mufflerStarts.push(start);
    mufflerEnds.push(end);
    mufflerDirs.push(dir);
  }

  // ---------------------------------------------------------------- fairings
  // Full sculpted side fairing — smooth gloss shell over the power unit.
  const fairing = new THREE.Mesh(new THREE.SphereGeometry(1, 34, 24), mats.paint);
  fairing.scale.set(0.202, 0.225, 0.295);
  fairing.position.set(0, 0.60, 0.335);
  chassis.add(fairing);

  for (const sx of [-1, 1]) {
    // Dark radiator vent inset on each flank (sits just off the fairing skin).
    const vent = new THREE.Mesh(new THREE.CircleGeometry(0.080, 18), mats.carbon);
    vent.scale.set(1.12, 0.46, 1.0);
    vent.position.set(sx * 0.191, 0.575, 0.250);
    vent.rotation.y = sx * Math.PI / 2;
    chassis.add(vent);

    // Front winglet.
    const wl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.11), mats.carbon);
    wl.position.set(sx * 0.195, 0.72, 0.53);
    wl.rotation.z = sx * 0.18;
    chassis.add(wl);

    // Neon pinstripe that follows the fairing's curved flank.
    const stripePts = [
      [0.500, 0.155], [0.475, 0.275], [0.470, 0.405], [0.520, 0.530], [0.640, 0.575],
    ].map(([y, z]) => {
      const u = (y - 0.60) / 0.225;
      const v = (z - 0.335) / 0.295;
      const xSurf = 0.202 * Math.sqrt(Math.max(0.05, 1 - u * u - v * v));
      return new THREE.Vector3(sx * (xSurf + 0.010), y, z);
    });
    chassis.add(new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(stripePts), 24, 0.0075, 6, false),
      mats.neon
    ));
  }

  // Fuel tank hump.
  const tank = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), mats.paint);
  tank.scale.set(0.19, 0.115, 0.29);
  tank.position.set(0, 0.885, 0.19);
  chassis.add(tank);
  const tankCap = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.048, 0.018, 18), mats.alloyDark);
  tankCap.position.set(0, 0.995, 0.24);
  chassis.add(tankCap);
  const tankStripe = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.012, 0.42), mats.suitWhite);
  tankStripe.position.set(0, 0.998, 0.18);
  tankStripe.rotation.x = 0.04;
  chassis.add(tankStripe);

  // Nose cowl, windscreen, LED headlights.
  const nose = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), mats.paint);
  nose.scale.set(0.17, 0.15, 0.24);
  nose.position.set(0, 0.82, 0.44);
  chassis.add(nose);

  const noseStripe = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), mats.paintDark);
  noseStripe.scale.set(0.11, 0.09, 0.18);
  noseStripe.position.set(0, 0.895, 0.46);
  chassis.add(noseStripe);

  const screen = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mats.glass);
  screen.scale.set(0.125, 0.105, 0.15);
  screen.position.set(0, 0.945, 0.43);
  screen.rotation.x = -0.35;
  chassis.add(screen);

  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.018, 0.026), mats.headlight);
    hl.position.set(sx * 0.060, 0.80, 0.652);
    hl.rotation.z = sx * 0.28;
    hl.rotation.x = -0.2;
    chassis.add(hl);
    // winglet
    const wl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.11), mats.carbon);
    wl.position.set(sx * 0.195, 0.72, 0.53);
    wl.rotation.z = sx * 0.18;
    chassis.add(wl);
  }

  // Front fender + rear hugger.
  const frontFender = fenderArc(0.386, 0.030, Math.PI * 0.62, Math.PI / 2, mats.paint, 4.2);
  frontFender.position.set(0, WHEEL_R, WHEEL_Z);
  chassis.add(frontFender);

  const rearHugger = fenderArc(0.382, 0.022, Math.PI * 0.34, Math.PI * 0.70, mats.carbon, 3.2);
  rearHugger.position.set(0, WHEEL_R, -WHEEL_Z);
  chassis.add(rearHugger);

  // Tail section — tapered race tail, carbon undertray, taillight.
  const tailHull = new THREE.Mesh(new THREE.SphereGeometry(1, 30, 20), mats.paint);
  tailHull.scale.set(0.135, 0.105, 0.36);
  tailHull.position.set(0, 0.90, -0.47);
  tailHull.rotation.x = 0.10;
  chassis.add(tailHull);

  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 14), mats.paintDark);
  tailTip.scale.set(0.075, 0.055, 0.17);
  tailTip.position.set(0, 0.955, -0.77);
  chassis.add(tailTip);

  const tailTray = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.46), mats.carbon);
  tailTray.position.set(0, 0.80, -0.52);
  chassis.add(tailTray);

  // Rear subframe tubes visible from the side.
  for (const sx of [-1, 1]) {
    chassis.add(strut([sx * 0.11, 0.86, -0.52], [sx * 0.155, 0.52, -0.16], 0.014, mats.frame));
    chassis.add(strut([sx * 0.11, 0.80, -0.52], [sx * 0.16, 0.46, -0.12], 0.014, mats.frame));
  }

  const tailLight = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.020, 0.018), mats.taillight);
  tailLight.position.set(0, 0.935, -0.925);
  chassis.add(tailLight);

  // ---------------------------------------------------------------- sealed sci-fi cockpit
  // Riderless light-cycle hybrid: tinted energy canopy, dorsal spine and
  // stabiliser fins instead of a visible rider.
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), mats.glass);
  canopy.scale.set(0.160, 0.135, 0.36);
  canopy.position.set(0, 0.925, -0.06);
  canopy.rotation.x = -0.10;
  chassis.add(canopy);

  const canopyRim = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.009, 6, 40), mats.neon);
  canopyRim.rotation.x = Math.PI / 2;
  canopyRim.scale.set(1.0, 1.9, 1.0);
  canopyRim.position.set(0, 0.86, -0.06);
  chassis.add(canopyRim);

  const spineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.985, 0.36),
    new THREE.Vector3(0, 1.02, 0.12),
    new THREE.Vector3(0, 1.015, -0.18),
    new THREE.Vector3(0, 0.985, -0.48),
    new THREE.Vector3(0, 0.955, -0.74),
  ]);
  chassis.add(new THREE.Mesh(
    new THREE.TubeGeometry(spineCurve, 30, 0.020, 6, false), mats.neon));

  for (const sx of [-1, 1]) {
    // Tail stabiliser fins.
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.045, 0.26), mats.carbon);
    fin.position.set(sx * 0.135, 0.90, -0.52);
    fin.rotation.z = sx * 0.35;
    fin.rotation.x = 0.14;
    chassis.add(fin);

    // Side energy core strip.
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.035, 0.26), mats.neon);
    core.position.set(sx * 0.128, 0.78, -0.18);
    core.rotation.x = -0.10;
    chassis.add(core);
  }

  const ventRing = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.014, 6, 24), mats.neon);
  ventRing.position.set(0, 0.80, -0.72);
  ventRing.rotation.x = Math.PI / 2;
  chassis.add(ventRing);

  // No visible rider.
  const rider = new THREE.Group();
  rider.visible = false;
  chassis.add(rider);

  // ---------------------------------------------------------------- afterburner (twin)
  const flames = new THREE.Group();
  const flameTips = mufflerEnds.map((end, i) =>
    end.clone().addScaledVector(mufflerDirs[i].clone().normalize(), 0.02));

  const flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.82,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const flameMidMat = new THREE.MeshBasicMaterial({
    color: team.clone().lerp(new THREE.Color(0xffffff), 0.45),
    transparent: true, opacity: 0.52,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const flameOutMat = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.26,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  for (const tip of flameTips) {
    const jetCore = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.42, 10, 1, true), flameCoreMat);
    jetCore.rotation.x = -Math.PI / 2;
    jetCore.position.copy(tip);
    flames.add(jetCore);
    const jetMid = new THREE.Mesh(new THREE.ConeGeometry(0.066, 0.56, 10, 1, true), flameMidMat);
    jetMid.rotation.x = -Math.PI / 2;
    jetMid.position.copy(tip).add(new THREE.Vector3(0, 0, -0.05));
    flames.add(jetMid);
    const jetOut = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.70, 10, 1, true), flameOutMat);
    jetOut.rotation.x = -Math.PI / 2;
    jetOut.position.copy(tip).add(new THREE.Vector3(0, 0, -0.10));
    flames.add(jetOut);
  }
  flames.visible = false;
  chassis.add(flames);

  const flameSprites = [];
  for (let i = 0; i < 2; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flameTexture(), color: colorHex, transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    sp.position.copy(flameTips[i]).addScaledVector(mufflerDirs[i].clone().normalize(), 0.30);
    sp.scale.set(0.50, 0.68, 1);
    sp.visible = false;
    chassis.add(sp);
    flameSprites.push(sp);
  }

  let flameLight = null;
  if (isPlayer) {
    flameLight = new THREE.PointLight(colorHex, 0, 9, 2);
    flameLight.position.set(0, 0.52, -0.95);
    group.add(flameLight);
  }

  // ---------------------------------------------------------------- ground FX
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 3.1),
    new THREE.MeshBasicMaterial({
      map: glowTexture(), color: colorHex, transparent: true, opacity: 0.08,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.028;
  pool.userData.noMerge = true;
  chassis.add(pool);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 2.55),
    new THREE.MeshBasicMaterial({
      map: shadowTexture(), transparent: true, opacity: 0.64,
      depthWrite: false, toneMapped: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.022;
  shadow.renderOrder = 1;
  group.add(shadow);

  // ---------------------------------------------------------------- shield
  let shield = null;
  if (isPlayer) {
    shield = new THREE.Group();
    shield.position.set(0, 0.78, 0);
    const bubble = new THREE.Mesh(
      new THREE.SphereGeometry(1.0, 28, 18),
      new THREE.MeshBasicMaterial({
        color: 0x9df8ff, transparent: true, opacity: 0.075,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      })
    );
    bubble.scale.set(1.12, 1.16, 1.72);
    const rimS = new THREE.Mesh(
      new THREE.TorusGeometry(1.12, 0.018, 6, 48),
      new THREE.MeshBasicMaterial({
        color: 0xbdf9ff, transparent: true, opacity: 0.65,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    rimS.rotation.x = Math.PI / 2;
    rimS.position.y = -0.66;
    shield.add(bubble, rimS);
    shield.visible = false;
    group.add(shield);
  }

  // Super Sonic aura rings — hidden until the ultimate is active.
  const sonicAura = new THREE.Group();
  const auraMat = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.78,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const auraA = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.022, 6, 48), auraMat);
  auraA.rotation.x = Math.PI / 2;
  const auraB = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.018, 6, 48), auraMat.clone());
  auraB.rotation.x = Math.PI / 2;
  auraB.position.y = 0.28;
  const auraC = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.016, 6, 48), auraMat.clone());
  auraC.rotation.x = Math.PI / 2;
  auraC.position.y = -0.22;
  sonicAura.add(auraA, auraB, auraC);
  sonicAura.visible = false;
  group.add(sonicAura);

  mergeStaticChildren(chassis);

  return { group, chassis, rider, wheels, shield, flames, flameLight, flameSprites, pool, shadow, sonicAura };
}
