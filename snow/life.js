// Life on the mountain: the chairlift with people riding up, other snowboarders, birds, deer by the trees,
// smoke from the chimneys and a snowman at the start.
import * as THREE from "three";
import { START, END, ACCENT, pathX, height, makeRand, makeBatch, reduceMotion, clamp, U } from "./core.js";
import { LIFT_OFF } from "./scenery.js";
import { makeRider } from "./rider.js";

export async function makeLife(scene, { small, bake, smokeFrom }) {
  const rand = makeRand(99);
  const m = new THREE.Object3D();
  const c = new THREE.Color();
  const steel = new THREE.MeshStandardMaterial({ color: 0x5a6675, metalness: 0.7, roughness: 0.45, vertexColors: true });
  const flat = new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const tube = new THREE.CylinderGeometry(1, 1, 1, 10);
  const ball = new THREE.SphereGeometry(1, 16, 12);
  const b = makeBatch();

  // ---- Chairlift: towers keep their distance from the run, the cable runs straight between them ----
  const TOWERS = 20, TOWER_H = 11;
  const towers = [];
  for (let i = 0; i <= TOWERS; i++) {
    const d = 1300 - (1150 * i) / TOWERS, x = pathX(d) + LIFT_OFF;
    towers.push(new THREE.Vector3(x, height(x, d), -d));
  }
  const tops = [[], []];
  const across = [];
  towers.forEach((tw, i) => {
    const dir = towers[Math.min(i + 1, TOWERS)].clone().sub(towers[Math.max(i - 1, 0)]).setY(0).normalize();
    const ac = new THREE.Vector3(dir.z, 0, -dir.x);
    across.push(ac);
    const ry = Math.atan2(-ac.z, ac.x);
    b.add(new THREE.CylinderGeometry(0.24, 0.42, TOWER_H + 1, 8), steel, { at: [tw.x, tw.y + TOWER_H / 2 - 0.5, tw.z] });
    b.add(box, steel, { at: [tw.x, tw.y + TOWER_H, tw.z], rot: [0, ry, 0], scale: [6.6, 0.3, 0.4] });
    for (const sd of [-1, 1])
      for (const k of [-0.7, 0.7])
        b.add(tube, steel, { at: [tw.x + ac.x * sd * 2.9 + dir.x * k, tw.y + TOWER_H - 0.32, tw.z + ac.z * sd * 2.9 + dir.z * k], rot: [0, ry, Math.PI / 2], scale: [0.26, 0.12, 0.26], color: 0x2a323c });
    for (const s of [0, 1]) tops[s].push(tw.clone().addScaledVector(ac, s ? 2.9 : -2.9).setY(tw.y + TOWER_H - 0.12));
    bake.shadow(tw.x, -tw.z, TOWER_H, 1.2, 0.3);
  });
  for (const line of tops) scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(line), new THREE.LineBasicMaterial({ color: 0x1c2026 })));
  for (const i of [0, TOWERS]) {
    const tw = towers[i], ry = Math.atan2(-across[i].z, across[i].x);
    b.add(box, flat, { at: [tw.x, tw.y + 2.2, tw.z], rot: [0, ry, 0], scale: [9, 5, 7], color: 0x6b4a33 });
    b.add(box, flat, { at: [tw.x, tw.y + 0.5, tw.z], rot: [0, ry, 0], scale: [9.3, 1.6, 7.3], color: 0x4e5058 });
    b.add(box, flat, { at: [tw.x, tw.y + 3.3, tw.z], rot: [0, ry, 0], scale: [9.1, 0.9, 7.1], color: 0x3a281c });
    b.add(box, flat, { at: [tw.x, tw.y + 4.95, tw.z], rot: [0, ry, 0], scale: [10, 0.7, 8], color: 0xf2f5fa });
    b.add(tube, steel, { at: [tw.x, tw.y + TOWER_H - 0.1, tw.z], scale: [2.9, 0.35, 2.9] });
    bake.shadow(tw.x, -tw.z, 6, 10, 0.5);
  }
  const segLen = [];
  let liftLen = 0;
  for (let i = 0; i < TOWERS; i++) liftLen += segLen[i] = tops[0][i].distanceTo(tops[0][i + 1]);
  const CHAIRS = small ? 28 : 44;
  const inst = (geo, material) => {
    const mesh = new THREE.InstancedMesh(geo, material, CHAIRS);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d2630, roughness: 0.6, metalness: 0.3 });
  const chairParts = [
    new THREE.CylinderGeometry(0.045, 0.045, 2.6, 6).translate(0, -1.3, 0),
    new THREE.BoxGeometry(0.85, 0.12, 2.3).translate(0, -2.62, 0),
    new THREE.BoxGeometry(0.1, 0.95, 2.3).translate(-0.42, -2.15, 0),
    new THREE.BoxGeometry(0.05, 0.05, 2.3).translate(0.5, -2.2, 0),
  ].map((geo) => inst(geo, dark));
  // About two chairs in three carry someone, each in their own jacket and hat
  const seated = [
    [new THREE.CapsuleGeometry(0.3, 0.5, 4, 10).translate(-0.12, -1.98, 0.45), null],
    [new THREE.SphereGeometry(0.24, 12, 10).translate(-0.12, -1.3, 0.45), new THREE.MeshStandardMaterial({ color: 0xe0a987, roughness: 0.7 })],
    [new THREE.SphereGeometry(0.265, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(-0.12, -1.25, 0.45), null],
    [new THREE.CapsuleGeometry(0.13, 0.6, 3, 8).rotateZ(Math.PI / 2).translate(0.28, -2.42, 0.45), dark],
    [new THREE.CapsuleGeometry(0.12, 0.6, 3, 8).translate(0.66, -2.85, 0.45), dark],
  ].map(([geo, material]) => inst(geo, material || new THREE.MeshStandardMaterial({ roughness: 0.85 })));
  const coats = [0xc8323e, 0x248f82, 0xe0934f, 0x3d6f8f, 0x8a52cc, 0xe8ba4a, 0x05b386, 0xd63c5e];
  const riding = [];
  for (let i = 0; i < CHAIRS; i++) {
    riding.push(rand() < 0.66);
    seated[0].setColorAt(i, c.setHex(coats[i % coats.length]));
    seated[2].setColorAt(i, c.setHex(coats[(i * 3 + 2) % coats.length]));
  }
  const nobody = new THREE.Matrix4().makeScale(0, 0, 0);
  const moveChairs = (time) => {
    for (let i = 0; i < CHAIRS; i++) {
      const s = ((((i / CHAIRS) * 2 + time * (2.5 / liftLen)) % 2) + 2) % 2; // up the left cable, back down the right one
      const side = s < 1 ? 0 : 1;
      let L = (s < 1 ? s : 2 - s) * liftLen, k = 0;
      while (k < TOWERS - 1 && L > segLen[k]) L -= segLen[k++];
      const a = tops[side][k], e = tops[side][k + 1], dir = side ? -1 : 1;
      m.position.lerpVectors(a, e, Math.min(1, L / segLen[k]));
      m.rotation.set(0, Math.atan2(-(e.z - a.z) * dir, (e.x - a.x) * dir), reduceMotion ? 0 : Math.sin(time * 1.1 + i) * 0.04);
      m.scale.setScalar(1);
      m.updateMatrix();
      for (const mesh of chairParts) mesh.setMatrixAt(i, m.matrix);
      for (const mesh of seated) mesh.setMatrixAt(i, riding[i] ? m.matrix : nobody);
    }
    for (const mesh of [...chairParts, ...seated]) mesh.instanceMatrix.needsUpdate = true;
  };
  moveChairs(0);

  // ---- A snowman waving riders off at the start ----
  const smD = START + 30, smX = pathX(smD) + 15.5, smY = height(smX, smD) - 0.2;
  const sm = new THREE.Matrix4().compose(new THREE.Vector3(smX, smY, -smD), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -2.1), new THREE.Vector3(0.62, 0.62, 0.62));
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fc, roughness: 0.9, vertexColors: true });
  for (const [r, y] of [[1.45, 1.1], [1.05, 3.05], [0.72, 4.5]]) b.add(ball, snowMat, { inside: sm, at: [0, y, 0], scale: r });
  b.add(new THREE.ConeGeometry(0.13, 0.75, 8).rotateZ(-Math.PI / 2), flat, { inside: sm, at: [1.0, 4.5, 0], color: 0xff7a1a });
  b.add(new THREE.TorusGeometry(0.74, 0.17, 8, 20).rotateX(Math.PI / 2), flat, { inside: sm, at: [0, 3.9, 0], color: ACCENT });
  b.add(tube, flat, { inside: sm, at: [0, 5.15, 0], scale: [0.74, 0.1, 0.74], color: 0x10151c }).add(tube, flat, { inside: sm, at: [0, 5.6, 0], scale: [0.5, 0.85, 0.5], color: 0x10151c });
  for (const sd of [-1, 1]) b.add(tube, flat, { inside: sm, at: [0, 3.4, sd * 1.6], rot: [0.9, 0, 0], scale: [0.06, 1.8, 0.06], color: 0x4a3222 });
  for (const [y, z] of [[4.75, -0.27], [4.75, 0.27], [3.35, 0], [2.9, 0]]) b.add(ball, flat, { inside: sm, at: [Math.sqrt(Math.max(0, (y > 4 ? 0.72 : 1.05) ** 2 - (y - (y > 4 ? 4.5 : 3.05)) ** 2 - z * z)), y, z], scale: 0.09, color: 0x10151c });
  bake.shadow(smX, smD, 3.4, 2.4, 0.45);

  // ---- Deer at the edge of the trees: they lift their heads and watch the rider go by ----
  const fur = new THREE.MeshStandardMaterial({ roughness: 0.95, vertexColors: true });
  const cap = new THREE.CapsuleGeometry(1, 1, 5, 12);
  const deer = [[330, 19], [865, -20], [1185, 22]].map(([d, o], i) => {
    const x = pathX(d) + o, g = new THREE.Group(), body = makeBatch(), hb = makeBatch();
    body.add(cap, fur, { at: [0, 1.05, 0], rot: [Math.PI / 2, 0, 0], scale: [0.27, 0.5, 0.3], color: 0x6e4f33 });
    body.add(ball, fur, { at: [0, 1.12, -0.72], scale: [0.12, 0.14, 0.1], color: 0xe8e0d0 });
    for (const [lx, lz] of [[-0.15, 0.42], [0.15, 0.42], [-0.15, -0.45], [0.15, -0.45]]) body.add(cap, fur, { at: [lx, 0.42, lz], scale: [0.055, 0.62, 0.055], color: 0x4f3826 });
    body.add(cap, fur, { at: [0, 1.5, 0.62], rot: [0.5, 0, 0], scale: [0.13, 0.42, 0.13], color: 0x6e4f33 });
    body.build(g);
    const head = new THREE.Group();
    head.position.set(0, 1.95, 0.82);
    hb.add(cap, fur, { at: [0, 0, 0.12], rot: [Math.PI / 2, 0, 0], scale: [0.105, 0.17, 0.115], color: 0x7a593b }).add(ball, fur, { at: [0, -0.02, 0.36], scale: 0.05, color: 0x1a1410 });
    for (const sd of [-1, 1]) {
      hb.add(ball, fur, { at: [sd * 0.13, 0.12, -0.02], rot: [0, 0, sd * -0.6], scale: [0.045, 0.11, 0.03], color: 0x6e4f33 });
      if (i !== 1) for (const [y, z, len, tilt] of [[0.3, -0.05, 0.5, 0.35], [0.42, 0.06, 0.26, -0.5], [0.5, -0.12, 0.22, 0.9]]) hb.add(tube, fur, { at: [sd * (0.07 + y * 0.25), 0.1 + y * 0.8, z], rot: [tilt, 0, sd * -0.35], scale: [0.016, len, 0.016], color: 0xcdbfa5 });
    }
    hb.build(head);
    g.add(head);
    g.position.set(x, height(x, d) - 0.05, -d);
    g.rotation.y = rand() * 6.28;
    g.scale.setScalar(1.15);
    scene.add(g);
    bake.shadow(x, d, 1.6, 2, 0.4);
    return { g, head, d, x, look: 0 };
  });
  b.build(scene);

  // ---- Birds: small flocks circling ahead of the rider ----
  const BIRDS = small ? 9 : 16;
  const wing = new THREE.BufferGeometry();
  wing.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0.3, 0.1, 0, -0.2, -0.1, 0, -0.2, 0.08, 0, 0.1, 0.95, 0, -0.1, 0.08, 0, -0.16, -0.08, 0, 0.1, -0.08, 0, -0.16, -0.95, 0, -0.1], 3));
  wing.computeVertexNormals();
  const birdMat = new THREE.MeshBasicMaterial({ color: 0x0b0d12, side: THREE.DoubleSide });
  birdMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = "uniform float uTime;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.y += abs(position.x) * sin(uTime * 7.0 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.3) * 0.55;");
  };
  const birds = new THREE.InstancedMesh(wing, birdMat, BIRDS);
  birds.frustumCulled = false;
  scene.add(birds);
  const flight = Array.from({ length: BIRDS }, (_, i) => ({ r: 14 + rand() * 30, h: 22 + rand() * 26, w: (0.16 + rand() * 0.1) * (i % 2 ? 1 : -1), p: rand() * 6.28, side: i % 3 ? -1 : 1 }));
  const moveBirds = (time, d) => {
    flight.forEach((f, i) => {
      const cd = d + 70 + 60 * Math.sin(time * 0.05 + f.side), cx = pathX(cd) + f.side * 34;
      const a = time * f.w + f.p;
      m.position.set(cx + Math.cos(a) * f.r, height(cx, cd) + f.h + Math.sin(time * 0.4 + i) * 2, -cd + Math.sin(a) * f.r * 0.8);
      m.rotation.set(0, -a + (f.w > 0 ? Math.PI : 0), f.w > 0 ? -0.35 : 0.35);
      m.scale.setScalar(0.85);
      m.updateMatrix();
      birds.setMatrixAt(i, m.matrix);
    });
    birds.instanceMatrix.needsUpdate = true;
  };
  moveBirds(0, START);

  // ---- Chimney smoke: soft puffs that rise, drift with the wind and fade ----
  const PUFFS = 16, LIFE = 6;
  const smokeN = smokeFrom.length * PUFFS;
  const sPos = new Float32Array(smokeN * 3), sAge = new Float32Array(smokeN);
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
  smokeGeo.setAttribute("aAge", new THREE.BufferAttribute(sAge, 1));
  const smokeCol = { value: new THREE.Color(0.5, 0.5, 0.55) };
  const smoke = new THREE.Points(
    smokeGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uCol: smokeCol, uScale: { value: 600 } },
      vertexShader: `attribute float aAge; varying float vA; uniform float uScale;
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = (0.9 + aAge * 4.2) * uScale / -mv.z; vA = (1.0 - aAge) * smoothstep(0.0, 0.12, aAge); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; uniform vec3 uCol; void main() { float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uCol, smoothstep(0.5, 0.0, r) * vA * 0.34); }`,
    })
  );
  smoke.frustumCulled = false;
  scene.add(smoke);
  const moveSmoke = (time) => {
    for (let i = 0; i < smokeN; i++) {
      const f = (((time + (i % PUFFS) * (LIFE / PUFFS) + Math.floor(i / PUFFS) * 0.7) % LIFE) + LIFE) % LIFE / LIFE;
      const src = smokeFrom[Math.floor(i / PUFFS)];
      sPos.set([src.x + f * f * 7 + Math.sin(i * 1.7 + f * 5) * 0.5 * f, src.y + f * 8.5, src.z + Math.sin(i * 2.3) * 1.1 * f], i * 3);
      sAge[i] = f;
    }
    smokeGeo.attributes.position.needsUpdate = smokeGeo.attributes.aAge.needsUpdate = true;
  };
  moveSmoke(0);

  // ---- Hot-air balloons far out over the valley: they drift in the morning light and give the distance a scale ----
  const gores = 12, rows = 9, bp = [], bc = [];
  const shape = (k) => [7.2 * Math.sin(Math.PI * Math.min(1, 0.12 + k * 0.88)) ** 0.8 * (k < 0.5 ? 0.35 + 1.3 * k : 1), 17 * k]; // radius and height of the envelope
  const balloon = (c1, c2) => {
    bp.length = bc.length = 0;
    for (let g = 0; g < gores; g++)
      for (let r = 0; r < rows; r++) {
        const col = c.setHex(g % 2 ? c1 : c2).toArray();
        const pt = (gg, rr) => { const [rad, y] = shape(rr / rows); const a = (gg / gores) * Math.PI * 2; return [Math.cos(a) * rad, y, Math.sin(a) * rad]; };
        for (const [gg, rr] of [[g, r], [g, r + 1], [g + 1, r], [g + 1, r], [g, r + 1], [g + 1, r + 1]]) bp.push(...pt(gg, rr)), bc.push(...col);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(bp, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(bc, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, flat);
    const basket = new THREE.Mesh(box, dark);
    basket.scale.set(1.5, 1.3, 1.5);
    basket.position.y = -3.2;
    mesh.add(basket);
    scene.add(mesh);
    return mesh;
  };
  const balloons = [[520, -150, 100, 0xff5a36, 0xf6efe6], [780, 200, 150, 0x18a08f, 0xf6efe6], [1080, -70, 215, 0xffc23a, 0xd63c5e], [1330, 270, 130, 0x3d6f8f, 0xffd166], [1700, -330, 270, 0xf6efe6, 0xff5a36], [2150, 130, 340, 0x8a52cc, 0xffd166]]
    .slice(0, small ? 4 : 6)
    .map(([d, o, up, c1, c2], i) => ({ mesh: balloon(c1, c2), x: pathX(Math.min(d, 1700)) + o, y: height(pathX(Math.min(d, 1700)), d) + up, z: -d, i }));
  const moveBalloons = (time) => {
    for (const bl of balloons) bl.mesh.position.set(bl.x + Math.sin(time * 0.05 + bl.i * 2) * 9, bl.y + Math.sin(time * 0.17 + bl.i) * 2.5, bl.z), (bl.mesh.rotation.y = time * 0.03 + bl.i);
  };
  moveBalloons(0);

  // ---- Other riders carving down both edges of the run ----
  const looks = [
    { board: "#3a86ff", stripe: "#ffffff", jacket: 0xc8323e, pants: 0x1d2a3a, helmet: 0x1d3557, lens: 0x7fd4ff, mitts: 0x1d2a3a, band: 0x1d2a3a },
    { board: "#ffd166", stripe: "#2b2d42", jacket: 0x6a4c93, pants: 0x2b2d42, helmet: 0xef476f, lens: 0xffe08a, mitts: 0xffd166, band: 0xffd166 },
    { board: "#06d6a0", stripe: "#264653", jacket: 0xe0934f, pants: 0x264653, helmet: 0x264653, lens: 0xff9a2e, mitts: 0xf6efe6, band: 0x264653 },
  ];
  const others = (small || reduceMotion ? [] : looks).map((look, i) => {
    const r = makeRider(look);
    scene.add(r.root);
    return { r, lane: i % 2 ? 9 : -9, d0: (i / 3) * (END - START) + 200, speed: 12 + i * 1.7, phase: i * 1.9, p: { crouch: 0.3, edge: 0, lean: 0.2, turn: 0, air: 0, grab: 0, kind: 0, tuck: 0, sit: 0, rest: 0, time: 0 } };
  });
  const ahead = new THREE.Vector3();
  const moveOthers = (time, dt) => {
    for (const o of others) {
      const d = START + ((o.d0 + time * o.speed) % (END - START));
      const turn = time * 1.1 + o.phase;
      const at = (dd, tt) => {
        const x = pathX(dd) + o.lane + Math.sin(tt) * 1.9;
        return ahead.set(x, height(x, dd) + 0.02, -dd);
      };
      o.r.root.position.copy(at(d, turn));
      o.r.root.lookAt(at(d + 2.5, turn + 0.2));
      const edge = -Math.cos(turn) * 0.8;
      o.r.root.rotateZ(edge * 0.5);
      Object.assign(o.p, { edge, turn: edge, crouch: 0.25 + Math.abs(edge) * 0.35, time: time + o.phase });
      o.r.pose(o.p, dt);
    }
  };

  return {
    setScale: (px) => (smoke.material.uniforms.uScale.value = px),
    update(time, dt, s, m2) {
      smokeCol.value.copy(m2.zen).lerp(m2.hor, 0.6).multiplyScalar(1.3).addScalar(0.02 + m2.lamp * 0.02);
      if (reduceMotion) return;
      moveChairs(time);
      moveSmoke(time);
      moveBirds(time, s.d);
      moveBalloons(time);
      moveOthers(time, dt);
      for (const dr of deer) {
        const near = Math.abs(dr.d - s.d) < 70;
        const to = Math.atan2(s.pos.x - dr.x, -(s.d - dr.d)) - dr.g.rotation.y;
        const want = near ? clamp(Math.atan2(Math.sin(to), Math.cos(to)), -1.2, 1.2) : Math.sin(time * 0.3 + dr.d) * 0.5;
        dr.look += (want - dr.look) * Math.min(1, dt * 2.5);
        dr.head.rotation.set(near ? -0.1 : 0.25 + Math.sin(time * 0.5 + dr.d) * 0.15, dr.look, 0);
      }
    },
  };
}
