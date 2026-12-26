// The snowboarder. Clothes are soft tubes rebuilt on every frame around a small skeleton, so sleeves and trouser legs
// bend like fabric instead of showing joints; the jacket twists and leans with the spine. Nothing is stored as an
// animation clip: the pose is worked out from what the ride is doing (speed, edge, air, grab, fall). Hips, hands and
// the hem of the jacket hang on springs, knees and elbows are solved so that feet stay strapped in and hands reach their goal.
// Board frame: z = nose, y = up, x = heel side (the chest faces -x, toward the toes; left foot forward).
import * as THREE from "three";
import { clamp, lerp, damp, patch } from "./core.js";

const UP = new THREE.Vector3(0, 1, 0);
const THIGH = 0.43, SHIN = 0.42, UPPER = 0.29, FORE = 0.27, SPINE = 0.46;
const v = () => new THREE.Vector3();
const [dir, perp, mid, d1, d2, T, N, B, C] = Array.from({ length: 9 }, v);
const m4 = new THREE.Matrix4();
const SIDES = 12;
const COS = Array.from({ length: SIDES + 1 }, (_, j) => Math.cos((j / SIDES) * Math.PI * 2));
const SIN = Array.from({ length: SIDES + 1 }, (_, j) => Math.sin((j / SIDES) * Math.PI * 2));

// Middle joint of a two-bone limb (knee, elbow): a = root, c = end, pole = the side it bends toward
const bend = (a, c, l1, l2, pole, out) => {
  dir.subVectors(c, a);
  let dist = dir.length();
  dir.divideScalar(dist || 1);
  const reach = (l1 + l2) * 0.998;
  if (dist > reach) c.copy(a).addScaledVector(dir, (dist = reach));
  const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist || 1);
  perp.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  return out.copy(a).addScaledVector(dir, along).addScaledVector(perp, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
};

// A skin of rings: `rings` x (SIDES + 1) points with their normals, colours and a cloth coordinate (around, along)
const skin = (rings, material) => {
  const n = rings.length * (SIDES + 1);
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), fab = new Float32Array(n * 2), idx = [];
  rings.forEach((r, i) => {
    for (let j = 0; j <= SIDES; j++) {
      const k = i * (SIDES + 1) + j;
      col.set(r.col, k * 3);
      fab.set([j / SIDES, r.v], k * 2);
      if (i < rings.length - 1 && j < SIDES) idx.push(k, k + 1, k + SIDES + 1, k + 1, k + SIDES + 2, k + SIDES + 1);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("aFab", new THREE.BufferAttribute(fab, 2));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  return { mesh, geo, pos, nrm, rings };
};
// One ring of a skin: centre C, along T, half-sizes rn (toward N) and rb (toward B), how fast it widens (for the normal)
const ring = (s, i, rn, rb, slope) => {
  let k = i * (SIDES + 1) * 3;
  const { pos, nrm } = s;
  for (let j = 0; j <= SIDES; j++, k += 3) {
    const cs = COS[j], sn = SIN[j], x = cs * rn, y = sn * rb;
    pos[k] = C.x + N.x * x + B.x * y;
    pos[k + 1] = C.y + N.y * x + B.y * y;
    pos[k + 2] = C.z + N.z * x + B.z * y;
    const nx = N.x * cs * rb + B.x * sn * rn - T.x * slope * rn, ny = N.y * cs * rb + B.y * sn * rn - T.y * slope * rn, nz = N.z * cs * rb + B.z * sn * rn - T.z * slope * rn;
    const l = Math.hypot(nx, ny, nz) || 1;
    nrm[k] = nx / l;
    nrm[k + 1] = ny / l;
    nrm[k + 2] = nz / l;
  }
};
const done = (s) => (s.geo.attributes.position.needsUpdate = s.geo.attributes.normal.needsUpdate = true);

// A sleeve or a trouser leg. prof: [u, radius toward the bend, radius across, colour] with u = 0..1 on the first bone, 1..2 on the second
const limb = (prof, l1, l2, material) => {
  const rings = prof.map(([u, rn, rb, col], i) => {
    const a = prof[Math.max(i - 1, 0)], b = prof[Math.min(i + 1, prof.length - 1)];
    const len = (Math.min(b[0], 1) - Math.min(a[0], 1)) * l1 + (Math.max(b[0], 1) - Math.max(a[0], 1)) * l2;
    return { u, rn, rb, col, v: u / 2, slope: clamp((b[1] - a[1]) / Math.max(len, 0.004), -3, 3) };
  });
  return skin(rings, material);
};
const sweep = (s, a, b, c, pole) => {
  d1.subVectors(b, a);
  const l1 = d1.length() || 1;
  d1.divideScalar(l1);
  d2.subVectors(c, b);
  const l2 = d2.length() || 1;
  d2.divideScalar(l2);
  s.rings.forEach((r, i) => {
    const first = r.u <= 1;
    const w = clamp(0.5 + ((r.u - 1) * (first ? l1 : l2)) / 0.17, 0, 1); // the cloth turns the corner over a hand's width
    T.copy(d1).lerp(d2, w * w * (3 - 2 * w)).normalize();
    if (first) C.copy(a).addScaledVector(d1, r.u * l1);
    else C.copy(b).addScaledVector(d2, (r.u - 1) * l2);
    N.copy(pole).addScaledVector(T, -pole.dot(T)).normalize();
    B.crossVectors(T, N);
    ring(s, i, r.rn / Math.max(0.6, T.dot(first ? d1 : d2)), r.rb, r.slope); // a little wider at the joint, so the tube never pinches
  });
  done(s);
};

// Twin-tip board: narrow waist, round lifted tips
const boardShape = () => {
  const NS = 30, NW = 6, L = 1.56, pos = [], uv = [], idx = [];
  for (let i = 0; i <= NS; i++) {
    const u = (i / NS) * 2 - 1;
    const tip = Math.max(0, (Math.abs(u) - 0.74) / 0.26);
    const half = (0.124 + 0.024 * u * u) * Math.sqrt(Math.max(0, 1 - tip ** 2.6));
    for (let j = 0; j <= NW; j++) {
      pos.push(((j / NW) * 2 - 1) * half, 0.075 * tip * tip, (u * L) / 2);
      uv.push(j / NW, i / NS);
    }
  }
  for (let i = 0; i < NS; i++)
    for (let j = 0; j < NW; j++) {
      const a = i * (NW + 1) + j, b = a + 1, c = a + NW + 1;
      idx.push(a, c, b, b, c, c + 1);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
};
const topsheet = (base, stripe) => {
  const cv = document.createElement("canvas");
  cv.width = 64;
  cv.height = 256;
  const g = cv.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#1a2433");
  grad.addColorStop(0.16, base);
  grad.addColorStop(0.84, base);
  grad.addColorStop(1, "#1a2433");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 256);
  g.fillStyle = stripe;
  g.beginPath();
  g.moveTo(0, 150); g.lineTo(64, 96); g.lineTo(64, 118); g.lineTo(0, 172);
  g.fill();
  g.globalAlpha = 0.6;
  g.beginPath();
  g.moveTo(0, 182); g.lineTo(64, 128); g.lineTo(64, 136); g.lineTo(0, 190);
  g.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};

let shared = null;
const parts = () =>
  (shared ||= {
    board: boardShape(),
    ball: new THREE.SphereGeometry(1, 20, 14),
    foot: new THREE.CapsuleGeometry(0.07, 0.16, 5, 12).rotateZ(Math.PI / 2),
    box: new THREE.BoxGeometry(1, 1, 1),
    // The head looks toward -x: helmet shell, goggles that wrap around the face, a strap, a warm tube over nose and neck
    helmet: new THREE.SphereGeometry(0.139, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
    rim: new THREE.TorusGeometry(0.136, 0.012, 6, 28).rotateX(Math.PI / 2),
    lens: new THREE.SphereGeometry(0.129, 18, 6, -0.92, 1.84, Math.PI * 0.385, Math.PI * 0.2),
    frame: new THREE.SphereGeometry(0.1265, 18, 6, -1.02, 2.04, Math.PI * 0.36, Math.PI * 0.25),
    strap: new THREE.TorusGeometry(0.141, 0.017, 6, 28).rotateX(Math.PI / 2),
    gaiter: new THREE.CylinderGeometry(0.1, 0.082, 0.16, 16),
    cuff: new THREE.CylinderGeometry(0.058, 0.07, 0.07, 12),
  });
// Fabric: soft sheen, and small folds pressed into the light where a sleeve or a leg bends
const cloth = () =>
  patch(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.82, sheen: 1, sheenRoughness: 0.45, sheenColor: 0x8a94a3 }), "cloth", {
    vhead: "attribute vec2 aFab; varying vec2 vFab;\n",
    vert: "vFab = aFab;\n",
    head: "varying vec2 vFab;\n",
    frag: `{
      float crease = exp(-pow((vFab.y - 0.5) * 6.0, 2.0));
      float h = sin(vFab.y * 110.0 + sin(vFab.x * 12.566) * 1.7) * crease * 0.0035 + sin(vFab.y * 31.0 + vFab.x * 12.566) * 0.0012 + (vnoise2(vFab * vec2(70.0, 240.0)) - 0.5) * 0.0012;
      vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
      vec3 r1 = cross(py, normal), r2 = cross(normal, px);
      float det = dot(px, r1);
      normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
    }`,
  });
const rgb = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k).toArray();

export function makeRider({ board = "#ff5a36", stripe = "#ffd166", jacket = 0x18a08f, pants = 0xd2a04a, helmet = 0xf2efe9, lens = 0xff9a2e, pack = 0x1d3b4a } = {}) {
  const G = parts();
  const root = new THREE.Group(); // on the snow, turned with the board
  const spinner = new THREE.Group(); // tricks turn the whole figure around its middle
  const rig = new THREE.Group();
  spinner.position.y = 0.6;
  rig.position.y = -0.6;
  spinner.add(rig);
  root.add(spinner);
  const fabric = cloth();
  const M = {
    dark: new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.7 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xd9a183, roughness: 0.65 }),
    helmet: new THREE.MeshPhysicalMaterial({ color: helmet, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 }),
    lens: new THREE.MeshStandardMaterial({ color: lens, metalness: 1, roughness: 0.1 }),
    trim: new THREE.MeshPhysicalMaterial({ color: new THREE.Color(jacket).multiplyScalar(0.55), roughness: 0.85, sheen: 1, sheenRoughness: 0.5, sheenColor: 0x8a94a3 }),
    neck: new THREE.MeshStandardMaterial({ color: pack, roughness: 0.9 }),
    top: new THREE.MeshPhysicalMaterial({ map: topsheet(board, stripe), roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.25 }),
    base: new THREE.MeshStandardMaterial({ color: 0x10151c, roughness: 0.35, side: THREE.BackSide }),
  };
  const add = (geo, material, parent = rig, at = null, scale = null) => {
    const mesh = new THREE.Mesh(geo, material);
    if (at) mesh.position.fromArray(at);
    if (scale) mesh.scale.fromArray(scale);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  // Board, bindings and boots never change shape
  add(G.board, M.top);
  add(G.board, M.base, rig, [0, -0.012, 0]);
  const ANKLE = [v().set(-0.012, 0.22, 0.27), v().set(-0.012, 0.22, -0.27)];
  for (const [i, z] of [0.27, -0.27].entries()) {
    const foot = new THREE.Group();
    foot.position.set(0, 0, z);
    foot.rotation.y = i ? -0.16 : 0.26; // duck stance
    add(G.box, M.dark, foot, [0, 0.022, 0], [0.3, 0.03, 0.14]);
    add(G.box, M.dark, foot, [0.13, 0.17, 0], [0.03, 0.26, 0.125]).rotation.z = -0.2;
    add(G.foot, M.dark, foot, [-0.03, 0.115, 0], [1.1, 1.2, 1.15]);
    add(G.ball, M.dark, foot, [0.022, 0.22, 0], [0.098, 0.13, 0.094]);
    add(G.box, M.helmet, foot, [-0.075, 0.17, 0], [0.035, 0.02, 0.165]);
    add(G.box, M.helmet, foot, [0.03, 0.21, 0], [0.03, 0.02, 0.165]).rotation.z = 0.7;
    rig.add(foot);
  }
  // Clothes: baggy trousers with a cuff over the boot, a jacket with a darker yoke and a high collar, sleeves that match
  const cP = rgb(pants), cP2 = rgb(pants, 0.72), cJ = rgb(jacket), cT = rgb(jacket, 0.55), cD = rgb(0x14181f);
  const legProf = [[0, 0.122, 0.118, cP], [0.3, 0.122, 0.116, cP], [0.62, 0.113, 0.108, cP], [0.86, 0.109, 0.104, cP], [1, 0.113, 0.105, cP], [1.14, 0.107, 0.103, cP], [1.45, 0.105, 0.103, cP], [1.72, 0.113, 0.113, cP], [1.9, 0.127, 0.127, cP2], [1.95, 0.127, 0.127, cP2], [1.96, 0.08, 0.08, cD]];
  const armProf = [[0, 0.088, 0.088, cT], [0.36, 0.085, 0.085, cT], [0.42, 0.084, 0.084, cJ], [0.75, 0.076, 0.076, cJ], [1, 0.075, 0.072, cJ], [1.3, 0.07, 0.07, cJ], [1.7, 0.066, 0.066, cJ], [1.88, 0.069, 0.069, cJ], [1.93, 0.069, 0.069, cT], [1.94, 0.04, 0.04, cD]];
  const legs = [limb(legProf, THIGH, SHIN, fabric), limb(legProf, THIGH, SHIN, fabric)];
  const arms = [limb(armProf, UPPER, FORE, fabric), limb(armProf, UPPER, FORE, fabric)];
  // Jacket: [place along the spine (0 = hips, 1 = shoulder line), half width, half depth, colour]
  const coat = [[-0.4, 0.1, 0.08, cD], [-0.43, 0.19, 0.154, cJ], [-0.2, 0.192, 0.157, cJ], [0.08, 0.18, 0.147, cJ], [0.42, 0.193, 0.157, cJ], [0.7, 0.21, 0.155, cJ], [0.73, 0.212, 0.155, cT], [0.93, 0.2, 0.136, cT], [1.04, 0.14, 0.112, cT], [1.1, 0.094, 0.096, cT], [1.25, 0.086, 0.092, cT], [1.25, 0.001, 0.001, cD]];
  const torso = skin(coat.map(([t, rx, rz, col], i) => {
    const a = coat[Math.max(i - 1, 0)], b = coat[Math.min(i + 1, coat.length - 1)];
    return { t, rx, rz, col, v: 0.46 + t * 0.5, slope: clamp((b[2] - a[2]) / Math.max((b[0] - a[0]) * SPINE, 0.004), -3, 3) };
  }), fabric);
  rig.add(torso.mesh, ...legs.map((l) => l.mesh), ...arms.map((l) => l.mesh));
  const hips = add(G.ball, fabric.clone(), rig, null, [0.14, 0.12, 0.17]);
  hips.material.vertexColors = false;
  hips.material.color.set(pants);
  hips.material.onBeforeCompile = () => {};
  hips.material.customProgramCacheKey = () => "seat";
  const chest = new THREE.Group(); // carries what is sewn to the jacket: the hood on the back
  rig.add(chest);
  add(G.ball, M.trim, chest, [0.098, SPINE + 0.015, 0], [0.062, 0.1, 0.14]);
  // A round shoulder under each sleeve head, so the open end of the tube never shows at the outline of the body
  const pads = [0, 1].map(() => add(G.ball, M.trim, rig, null, [0.093, 0.093, 0.093]));
  const mitt = [0, 1].map(() => {
    const g = new THREE.Group();
    add(G.ball, M.dark, g, [0, 0.055, 0], [0.058, 0.088, 0.068]);
    add(G.ball, M.dark, g, [-0.045, 0.03, 0.01], [0.03, 0.045, 0.03]);
    add(G.cuff, M.dark, g, [0, -0.015, 0]);
    rig.add(g);
    return g;
  });
  const head = new THREE.Group();
  rig.add(head);
  add(G.ball, M.skin, head, [0, -0.004, 0], [0.108, 0.12, 0.108]);
  add(G.gaiter, M.neck, head, [0.006, -0.15, 0]);
  add(G.ball, M.skin, head, [-0.1, -0.03, 0], [0.022, 0.026, 0.02]);
  head.scale.setScalar(1.08);
  const shell = add(G.helmet, M.helmet, head, [0.008, 0.012, 0], [1.06, 1, 1]);
  shell.rotation.z = -0.3;
  add(G.rim, M.dark, shell, [0, -0.026, 0]);
  for (const sd of [-1, 1]) add(G.ball, M.helmet, head, [0.02, -0.03, sd * 0.118], [0.06, 0.07, 0.03]);
  add(G.frame, M.dark, head);
  add(G.lens, M.lens, head);
  add(G.strap, M.dark, head, [0, 0.024, 0]);

  // Springs: what the body remembers between frames (place and speed)
  const S = { hipY: 0.88, hipX: 0, hipZ: 0, flex: 0.2, twist: 0.4, headYaw: 0.8, headPitch: 0, roll: 0, lean: 0 };
  const V = { hipY: 0, hipX: 0, hipZ: 0, flex: 0, twist: 0 };
  const hand = [v().set(-0.1, 1, 0.45), v().set(-0.1, 1, -0.45)], handV = [v(), v()];
  let ready = false;
  const [pel, top, face, axis, axis0, spine, knee, elbow, pole, goal, hip, sh, side, front] = Array.from({ length: 14 }, v);
  const qz = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
  const spring = (key, to, k, c, dt) => {
    if (!ready) return (S[key] = to), (V[key] = 0);
    V[key] += ((to - S[key]) * k - V[key] * c) * dt;
    S[key] += V[key] * dt;
  };

  // p: crouch 0..1, edge -1 (heels) .. 1 (toes), lean -1 (tail) .. 1 (nose), turn -1..1 (where the rider wants to go),
  // air 0..1 (arms up for balance), grab 0..1 with kind 0 Indy / 1 Method / 2 Nose grab, tuck 0..1, sit 0..1 (a fall),
  // rest 0..1 (standing still), time in seconds
  const step = (p, dt) => {
    const heel = Math.max(0, -p.edge), toe = Math.max(0, p.edge);
    const breath = Math.sin(p.time * 1.7) * 0.007 * (0.3 + p.rest);
    const shift = Math.sin(p.time * 0.43) * p.rest; // standing: the weight wanders from one foot to the other
    // Hips ride on a soft spring: they sink into a turn and a landing and come back up with a little bounce
    spring("hipY", lerp(0.89, 0.55, clamp(p.crouch, 0, 1)) - p.grab * 0.11 - heel * 0.07 - p.sit * 0.3 + breath, 150, 17, dt);
    spring("hipX", -0.02 - toe * 0.08 + heel * 0.14 + p.sit * 0.18 - p.tuck * 0.03, 120, 16, dt);
    spring("hipZ", 0.02 + p.lean * 0.09 + shift * 0.035, 90, 15, dt);
    spring("flex", 0.16 + p.crouch * 0.5 + p.grab * (p.kind === 1 ? 0.05 : 0.42) + heel * 0.3 - toe * 0.08 + p.tuck * 0.5 + p.sit * 0.45 - p.rest * 0.05, 100, 15, dt);
    spring("twist", 0.42 + p.turn * 0.34 - p.rest * 0.2 - p.tuck * 0.2 + (p.kind === 1 ? p.grab * 0.35 : 0), 70, 12, dt);
    const k = ready ? dt : 1e3;
    S.headYaw = damp(S.headYaw, 0.82 - p.rest * (0.5 + 0.35 * Math.sin(p.time * 0.37)) + p.turn * 0.3, 6, k);
    S.headPitch = damp(S.headPitch, p.crouch * 0.12 - p.air * 0.1 + p.tuck * 0.3 + p.rest * 0.04 * Math.sin(p.time * 0.23), 8, k);
    S.roll = damp(S.roll, -p.sit * 1.2 - p.edge * 0.16 * (1 - p.sit), 12, k);
    S.lean = damp(S.lean, p.edge * (1 - p.sit), 9, k);
    for (let i = 0; i < 2; i++) {
      const sd = i ? -1 : 1;
      // Arms: loose and low for balance, up in the air, down to the board for a grab
      const tw = S.twist, fx = -Math.cos(tw), fz = Math.sin(tw), ax = Math.sin(tw), az = Math.cos(tw);
      const out = sd * (0.38 + (i ? 0.04 : 0) + p.air * 0.12 - p.rest * 0.13), fwd = 0.13 + heel * 0.2 + toe * 0.1 - p.rest * 0.07;
      const sway = Math.sin(p.time * 2.1 + i * 2) * (0.012 + p.air * 0.03);
      goal.set(S.hipX + ax * out + fx * fwd, S.hipY + 0.08 + (i ? 0.05 : 0) + sway + p.air * 0.3 + heel * 0.06 - toe * (i ? 0.02 : 0.2) + p.crouch * 0.06 - p.rest * 0.14 - p.edge * sd * 0.05, S.hipZ + az * out + fz * fwd);
      if (p.tuck > 0) goal.lerp(mid.set(S.hipX + fx * 0.34 + ax * sd * 0.07, S.hipY + 0.06, S.hipZ + fz * 0.34 + az * sd * 0.07), p.tuck);
      if (p.sit > 0) goal.lerp(mid.set(0.42, 0.02, sd * 0.36), p.sit);
      if (p.grab > 0) {
        const mine = p.kind === 0 ? i === 1 : i === 0; // Indy: back hand on the toe edge. Method and nose grab: front hand.
        if (mine) goal.lerp(p.kind === 0 ? mid.set(-0.15, 0.04, -0.02) : p.kind === 1 ? mid.set(0.15, 0.04, 0.06) : mid.set(-0.02, 0.1, 0.66), p.grab);
        else goal.y += 0.24 * p.grab;
      }
      if (!ready) hand[i].copy(goal), handV[i].set(0, 0, 0);
      const stiff = 95 + p.grab * 160; // a grab is quick and firm, a loose arm trails behind the body
      handV[i].addScaledVector(mid.subVectors(goal, hand[i]), stiff * dt).multiplyScalar(Math.exp(-(11 + p.grab * 9) * dt));
      hand[i].addScaledVector(handV[i], dt);
    }
    ready = true;
  };
  const pose = (p, dt) => {
    const n = dt > 0.022 ? 2 : 1;
    for (let i = 0; i < n; i++) step(p, dt / n);
    // A fall is a sit-down slide on the heel side: the whole figure rolls back around the heel edge
    rig.rotation.z = S.roll;
    rig.position.x = p.sit * 0.12;
    pel.set(S.hipX, S.hipY, S.hipZ);
    face.set(-Math.cos(S.twist), 0, Math.sin(S.twist)); // where the chest points
    axis.set(Math.sin(S.twist), 0, Math.cos(S.twist)); // from the back shoulder to the front one
    axis0.set(Math.sin(S.twist * 0.4), 0, Math.cos(S.twist * 0.4)); // the hips turn less than the shoulders
    spine.copy(UP).multiplyScalar(Math.cos(S.flex)).addScaledVector(face, Math.sin(S.flex));
    top.copy(pel).addScaledVector(spine, SPINE);
    hips.position.copy(pel);
    hips.rotation.y = S.twist * 0.4;
    chest.position.copy(pel);
    chest.quaternion.setFromRotationMatrix(m4.makeBasis(dir.crossVectors(spine, axis), spine, axis));
    // Jacket: every ring leans a little more forward and turns a little more than the one below it
    torso.rings.forEach((r, i) => {
      const t = clamp(r.t, 0, 1), up = t * t * (3 - 2 * t);
      T.copy(UP).lerp(spine, up).normalize();
      C.copy(pel).addScaledVector(UP, SPINE * r.t * (1 - up)).addScaledVector(spine, SPINE * r.t * up);
      side.copy(axis0).lerp(axis, t).addScaledVector(T, -T.dot(side)).normalize();
      // (the pattern of a ring starts at the chest: N = forward, B = toward the front shoulder)
      B.copy(side).addScaledVector(T, -T.dot(side)).normalize();
      N.crossVectors(B, T);
      ring(torso, i, r.rz, r.rx, r.slope);
    });
    done(torso);
    head.position.copy(top).addScaledVector(spine, 0.11).addScaledVector(UP, 0.125);
    head.rotation.set(0, S.twist * 0.5 + S.headYaw, 0);
    head.rotateZ(S.headPitch * 0.6);
    head.quaternion.premultiply(qz.setFromAxisAngle(Z, -(S.lean * 0.62 + S.roll) * 0.55)); // the head stays level while the body leans into a turn

    const heel = Math.max(0, -p.edge);
    for (let i = 0; i < 2; i++) {
      const sd = i ? -1 : 1; // front, back
      // Legs: feet stay strapped in, knees point over the toes and a little apart
      hip.copy(pel).addScaledVector(axis0, sd * 0.095);
      hip.y -= 0.03;
      bend(hip, goal.copy(ANKLE[i]), THIGH, SHIN, pole.set(-1, 0.1, sd * (0.34 + heel * 0.2)), knee);
      sweep(legs[i], hip, knee, ANKLE[i], pole);
      sh.copy(top).addScaledVector(axis, sd * 0.185).addScaledVector(spine, -0.05);
      pads[i].position.copy(sh);
      goal.copy(hand[i]);
      bend(sh, goal, UPPER, FORE, pole.set(0.55, -0.6, sd * 0.5), elbow);
      sweep(arms[i], sh, elbow, goal, pole);
      mitt[i].position.copy(goal);
      mitt[i].quaternion.setFromUnitVectors(UP, dir.subVectors(goal, elbow).normalize());
    }
  };
  pose({ crouch: 0.2, edge: 0, lean: 0, turn: 0, air: 0, grab: 0, kind: 0, tuck: 0, sit: 0, rest: 1, time: 0 }, 0);
  return { root, spinner, rig, pose };
}
