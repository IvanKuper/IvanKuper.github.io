// The snowboarder: a figure of rounded parts with real joints. Nothing is stored as an animation clip:
// on every frame the pose is worked out from what the ride is doing (speed, edge, air, grab, fall),
// hips and hands move on springs, knees and elbows are solved so that feet stay on the board and hands reach their goal.
// Board frame: z = nose, y = up, x = heel side (the chest faces -x, toward the toes; left foot forward).
import * as THREE from "three";
import { clamp, lerp, damp } from "./core.js";

const UP = new THREE.Vector3(0, 1, 0);
const THIGH = 0.43, SHIN = 0.42, UPPER = 0.29, FORE = 0.27;
const v = () => new THREE.Vector3();
const [dir, perp, mid] = [v(), v(), v()];
const m4 = new THREE.Matrix4();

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
const between = (mesh, a, b) => {
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, dir.subVectors(b, a).normalize());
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
    thigh: new THREE.CapsuleGeometry(0.102, THIGH, 5, 12),
    shin: new THREE.CapsuleGeometry(0.092, SHIN, 5, 12),
    upper: new THREE.CapsuleGeometry(0.064, UPPER, 5, 10),
    fore: new THREE.CapsuleGeometry(0.056, FORE, 5, 10),
    ball: new THREE.SphereGeometry(1, 18, 12),
    foot: new THREE.CapsuleGeometry(0.066, 0.15, 5, 10).rotateZ(Math.PI / 2),
    box: new THREE.BoxGeometry(1, 1, 1),
    // Jacket: hem below the hips, chest, shoulders, collar
    torso: new THREE.LatheGeometry([[0, -0.15], [0.14, -0.14], [0.152, -0.03], [0.14, 0.12], [0.156, 0.3], [0.15, 0.4], [0.105, 0.47], [0.072, 0.5], [0, 0.51]].map(([r, y]) => new THREE.Vector2(r, y)), 20).scale(0.8, 1, 1.16),
    helmet: new THREE.SphereGeometry(0.134, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.45),
    lens: new THREE.SphereGeometry(0.125, 16, 6, -0.8, 1.6, Math.PI * 0.37, Math.PI * 0.2),
    frame: new THREE.SphereGeometry(0.1235, 16, 6, -0.9, 1.8, Math.PI * 0.35, Math.PI * 0.235),
    strap: new THREE.TorusGeometry(0.136, 0.015, 6, 24).rotateX(Math.PI / 2),
    collar: new THREE.CylinderGeometry(0.074, 0.088, 0.1, 14),
  });
const cloth = (color) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.84, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.4) });

export function makeRider({ board = "#ff5a36", stripe = "#ffd166", jacket = 0x1f9e8f, pants = 0x33435c, helmet = 0xf2efe9, lens = 0xff9a2e, pack = 0x22404d } = {}) {
  const G = parts();
  const root = new THREE.Group(); // on the snow, turned with the board
  const spinner = new THREE.Group(); // tricks turn the whole figure around its middle
  const rig = new THREE.Group();
  spinner.position.y = 0.6;
  rig.position.y = -0.6;
  spinner.add(rig);
  root.add(spinner);
  const M = {
    jacket: cloth(jacket),
    pants: cloth(pants),
    dark: new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.7 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xe0a987, roughness: 0.65 }),
    helmet: new THREE.MeshPhysicalMaterial({ color: helmet, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 }),
    lens: new THREE.MeshStandardMaterial({ color: lens, metalness: 1, roughness: 0.12 }),
    pack: cloth(pack),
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
  const ANKLE = [v().set(-0.01, 0.21, 0.27), v().set(-0.01, 0.21, -0.27)];
  for (const [i, z] of [0.27, -0.27].entries()) {
    const foot = new THREE.Group();
    foot.position.set(0, 0, z);
    foot.rotation.y = i ? -0.16 : 0.26; // duck stance
    add(G.box, M.dark, foot, [0, 0.022, 0], [0.3, 0.03, 0.13]);
    add(G.box, M.dark, foot, [0.125, 0.16, 0], [0.03, 0.24, 0.12]).rotation.z = -0.2;
    add(G.foot, M.dark, foot, [-0.03, 0.11, 0], [1.1, 1.2, 1.15]);
    add(G.ball, M.dark, foot, [0.02, 0.21, 0], [0.09, 0.12, 0.088]);
    add(G.box, M.helmet, foot, [-0.07, 0.165, 0], [0.035, 0.02, 0.15]);
    add(G.box, M.helmet, foot, [0.03, 0.2, 0], [0.03, 0.02, 0.15]).rotation.z = 0.7;
    rig.add(foot);
  }
  const thigh = [add(G.thigh, M.pants), add(G.thigh, M.pants)];
  const shin = [add(G.shin, M.pants), add(G.shin, M.pants)];
  const hips = add(G.ball, M.pants, rig, null, [0.125, 0.115, 0.16]);
  const chest = new THREE.Group();
  rig.add(chest);
  add(G.torso, M.jacket, chest);
  add(G.ball, M.pack, chest, [0.13, 0.25, 0], [0.085, 0.17, 0.125]);
  add(G.collar, M.pack, chest, [0, 0.53, 0]);
  const shoulder = [add(G.ball, M.jacket, rig, null, [0.084, 0.084, 0.084]), add(G.ball, M.jacket, rig, null, [0.084, 0.084, 0.084])];
  const upper = [add(G.upper, M.jacket), add(G.upper, M.jacket)];
  const fore = [add(G.fore, M.jacket), add(G.fore, M.jacket)];
  const mitt = [add(G.ball, M.dark, rig, null, [0.062, 0.078, 0.055]), add(G.ball, M.dark, rig, null, [0.062, 0.078, 0.055])];
  const head = new THREE.Group();
  rig.add(head);
  add(G.ball, M.skin, head, null, [0.117, 0.122, 0.114]);
  add(G.helmet, M.helmet, head, [0.006, 0.012, 0]).rotation.z = -0.38;
  add(G.frame, M.dark, head);
  add(G.lens, M.lens, head);
  add(G.strap, M.dark, head, [0, 0.022, 0]);

  // Springs: what the body remembers between frames
  const S = { hipY: 0.88, hipX: 0, hipZ: 0, flex: 0.2, twist: 0.4, headYaw: 0.8, headPitch: 0, roll: 0, hand: [v().set(-0.1, 1, 0.45), v().set(-0.1, 1, -0.45)], ready: false };
  const [pel, top, face, axis, spine, knee, elbow, pole, goal, hip, sh] = Array.from({ length: 11 }, v);

  // p: crouch 0..1, edge -1 (heels) .. 1 (toes), lean -1 (tail) .. 1 (nose), turn -1..1 (where the rider wants to go),
  // air 0..1 (arms up for balance), grab 0..1 with kind 0 Indy / 1 Method / 2 Nose grab, tuck 0..1, sit 0..1 (a fall),
  // rest 0..1 (standing still), time in seconds
  const pose = (p, dt) => {
    const k = S.ready ? dt : 1e3;
    S.ready = true;
    const heel = Math.max(0, -p.edge), toe = Math.max(0, p.edge);
    const breath = Math.sin(p.time * 1.7) * 0.006 * (0.3 + p.rest);
    S.hipY = damp(S.hipY, lerp(0.89, 0.55, clamp(p.crouch, 0, 1)) - p.grab * 0.11 - heel * 0.07 - p.sit * 0.3 + breath, 13, k);
    S.hipX = damp(S.hipX, -0.02 - toe * 0.07 + heel * 0.13 + p.sit * 0.18 - p.tuck * 0.03, 11, k);
    S.hipZ = damp(S.hipZ, 0.02 + p.lean * 0.09, 9, k);
    S.flex = damp(S.flex, 0.17 + p.crouch * 0.5 + p.grab * (p.kind === 1 ? 0.05 : 0.42) + heel * 0.3 - toe * 0.07 + p.tuck * 0.5 + p.sit * 0.45, 10, k);
    S.twist = damp(S.twist, 0.42 + p.turn * 0.28 - p.rest * 0.2 - p.tuck * 0.2 + (p.kind === 1 ? p.grab * 0.35 : 0), 8, k);
    S.headYaw = damp(S.headYaw, 0.82 - p.rest * (0.5 + 0.35 * Math.sin(p.time * 0.37)) + p.turn * 0.2, 6, k);
    S.headPitch = damp(S.headPitch, p.crouch * 0.12 - p.air * 0.1 + p.tuck * 0.3, 8, k);
    S.roll = damp(S.roll, -p.sit * 1.2 - p.edge * 0.16 * (1 - p.sit), 12, k);

    // A fall is a sit-down slide on the heel side: the whole figure rolls back around the heel edge
    rig.rotation.z = S.roll;
    rig.position.x = p.sit * 0.12;
    pel.set(S.hipX, S.hipY, S.hipZ);
    face.set(-Math.cos(S.twist), 0, Math.sin(S.twist)); // where the chest points
    axis.set(Math.sin(S.twist), 0, Math.cos(S.twist)); // from the back shoulder to the front one
    spine.copy(UP).multiplyScalar(Math.cos(S.flex)).addScaledVector(face, Math.sin(S.flex));
    top.copy(pel).addScaledVector(spine, 0.46);
    hips.position.copy(pel);
    hips.rotation.y = S.twist * 0.3;
    chest.position.copy(pel);
    chest.quaternion.setFromRotationMatrix(m4.makeBasis(dir.crossVectors(spine, axis), spine, axis));
    head.position.copy(top).addScaledVector(spine, 0.1).addScaledVector(UP, 0.12);
    head.rotation.set(0, S.twist * 0.5 + S.headYaw, 0);
    head.rotateZ(S.headPitch * 0.6);

    for (let i = 0; i < 2; i++) {
      const sd = i ? -1 : 1; // front, back
      // Legs: feet stay strapped in, knees point over the toes and a little apart
      hip.copy(pel).addScaledVector(axis, sd * 0.09);
      hip.y -= 0.03;
      bend(hip, goal.copy(ANKLE[i]), THIGH, SHIN, pole.set(-1, 0.1, sd * (0.32 + heel * 0.2)), knee);
      between(thigh[i], hip, knee);
      between(shin[i], knee, ANKLE[i]);

      // Arms: loose and low for balance, up in the air, down to the board for a grab
      sh.copy(top).addScaledVector(axis, sd * 0.19).addScaledVector(spine, -0.045);
      shoulder[i].position.copy(sh);
      const sway = Math.sin(p.time * 2.1 + i * 2) * 0.012;
      goal.copy(pel).addScaledVector(axis, sd * (0.4 + p.air * 0.1)).addScaledVector(face, 0.13 + heel * 0.2 + toe * 0.1 - p.rest * 0.08);
      goal.y += 0.1 + sway + p.air * 0.3 + heel * 0.06 - toe * (i ? 0.02 : 0.16) + p.crouch * 0.06 - p.rest * 0.13 - p.edge * sd * 0.05;
      if (p.rest > 0) goal.addScaledVector(axis, -sd * 0.1 * p.rest);
      if (p.tuck > 0) goal.lerp(mid.copy(pel).addScaledVector(face, 0.34).addScaledVector(axis, sd * 0.07).setY(pel.y + 0.06), p.tuck);
      if (p.sit > 0) goal.lerp(mid.set(0.42, 0.02, sd * 0.36), p.sit);
      if (p.grab > 0) {
        const mine = p.kind === 0 ? i === 1 : i === 0; // Indy: back hand on the toe edge. Method and nose grab: front hand.
        if (mine) goal.lerp(p.kind === 0 ? mid.set(-0.15, 0.04, -0.02) : p.kind === 1 ? mid.set(0.15, 0.04, 0.06) : mid.set(-0.02, 0.1, 0.66), p.grab);
        else goal.y += 0.22 * p.grab;
      }
      S.hand[i].x = damp(S.hand[i].x, goal.x, 12, k);
      S.hand[i].y = damp(S.hand[i].y, goal.y, 12, k);
      S.hand[i].z = damp(S.hand[i].z, goal.z, 12, k);
      goal.copy(S.hand[i]);
      bend(sh, goal, UPPER, FORE, pole.set(0.55, -0.6, sd * 0.5), elbow);
      between(upper[i], sh, elbow);
      between(fore[i], elbow, goal);
      mitt[i].position.copy(goal).addScaledVector(dir, 0.045);
      mitt[i].quaternion.copy(fore[i].quaternion);
    }
  };
  pose({ crouch: 0.2, edge: 0, lean: 0, turn: 0, air: 0, grab: 0, kind: 0, tuck: 0, sit: 0, rest: 1, time: 0 }, 0);
  return { root, spinner, rig, pose };
}
