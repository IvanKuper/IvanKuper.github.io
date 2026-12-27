// What stands on the mountain: forests in three levels of detail, boulders, cabins with warm windows and the lodge.
// Everything is planted once from a fixed random seed, so the mountain is the same on every visit.
import * as THREE from "three";
import { RUN, END, pathX, height, groundNormal, baseY, noise2, makeRand, makeBatch, snowy, patch, breathe, clamp } from "./core.js";

export const LIFT_OFF = -32; // the chairlift runs this far left of the run
export const LODGE = { d: END + 26, x: pathX(END + 26) + 15, turn: -0.6 };
// Cabins: [distance down the run, metres from the run, size, turn]
export const CABINS = [[250, -40, 0.85, 0.5], [520, 27, 0.9, 0.4], [700, 36, 0.85, -0.5], [930, -52, 0.95, -0.3], [1130, 31, 0.9, 0.3], [END - 40, 31, 1, 0.3], [END + 4, -24, 0.9, -0.4], [END + 12, 44, 1.1, 0.8], [END + 52, -22, 1, 0.2], [END + 64, 34, 0.85, -0.6], [END + 86, -40, 1, 0.5]]
  .map(([d, o, s, r]) => ({ d, x: pathX(d) + o, s, r }));

// A conifer: tiers of drooping branches around a trunk. Snow is added by the material wherever a branch faces the sky.
const conifer = (rand, { h, r, tiers, lobes, droop = 0.34 }) => {
  const pos = [], col = [], idx = [];
  const c = new THREE.Color();
  const put = (x, y, z, shade) => {
    c.setRGB(0.07 * shade, 0.21 * shade, 0.13 * shade);
    col.push(c.r, c.g, c.b);
    return pos.push(x, y, z) / 3 - 1;
  };
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const y0 = h * (0.15 + 0.8 * f), R = r * (1 - f * 0.86) * (0.88 + rand() * 0.24);
    const apex = put(0, y0 + ((h * 0.8) / tiers) * 2, 0, 1.25);
    const under = put(0, y0 + R * 0.22, 0, 0.45);
    const turn = rand() * 6.28, first = pos.length / 3, n = lobes * 2;
    for (let j = 0; j < n; j++) {
      const a = turn + (j / n) * Math.PI * 2, tip = j % 2 === 0;
      const rr = R * (tip ? 1 : 0.6) * (0.86 + rand() * 0.28);
      put(Math.cos(a) * rr, y0 - (tip ? droop * R : 0) + rand() * 0.12, Math.sin(a) * rr, tip ? 1.1 : 0.75);
    }
    for (let j = 0; j < n; j++) {
      const p = first + j, q = first + ((j + 1) % n);
      idx.push(apex, q, p, under, p, q);
    }
  }
  // Trunk
  const base = pos.length / 3;
  for (let j = 0; j < 5; j++) {
    const a = (j / 5) * Math.PI * 2;
    for (const [y, w] of [[-0.8, 0.055], [h * 0.5, 0.02]]) {
      pos.push(Math.cos(a) * r * w * 3, y, Math.sin(a) * r * w * 3);
      col.push(0.12, 0.08, 0.06);
    }
  }
  for (let j = 0; j < 5; j++) {
    const a = base + j * 2, b = base + ((j + 1) % 5) * 2;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
};
const boulder = (rand) => {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const p = geo.attributes.position;
  const k = rand() * 50;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const s = 0.72 + 0.5 * noise2(x * 1.6 + k, y * 1.6 + z * 1.3) + 0.14 * noise2(x * 5 + k, z * 5 - y * 4);
    p.setXYZ(i, x * s * 1.3, y * s * 0.8, z * s);
  }
  // Points that share a place get the same normal, so the stone is smooth and not faceted
  const smooth = new THREE.BufferGeometry();
  const seen = new Map(), pos = [], idx = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(key)) seen.set(key, pos.push(p.getX(i), p.getY(i), p.getZ(i)) / 3 - 1);
    idx.push(seen.get(key));
  }
  smooth.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  smooth.setIndex(idx);
  smooth.computeVertexNormals();
  return smooth;
};

export async function makeScenery(scene, { small, bake }) {
  const rand = makeRand(7);
  const near = (x, d, px, pd, r) => Math.hypot(x - px, d - pd) < r;
  // Free ground: not on a building, not under the lift line
  const clear = (x, d, r = 1) =>
    !near(x, d, LODGE.x, LODGE.d, 26 * r) && CABINS.every((b) => !near(x, d, b.x, b.d, 12 * b.s * r)) && !(d > 120 && d < 1330 && Math.abs(x - pathX(d) - LIFT_OFF) < 7 * r);

  // ---- Forest ----
  const pine = snowy(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), "pine", 0.1, 0.55);
  const kinds = {
    tall: conifer(rand, { h: 11, r: 2.5, tiers: 7, lobes: 9 }),
    wide: conifer(rand, { h: 8, r: 3, tiers: 5, lobes: 9, droop: 0.4 }),
    mid: conifer(rand, { h: 10, r: 2.7, tiers: 4, lobes: 5 }),
    far: conifer(rand, { h: 10, r: 2.9, tiers: 2, lobes: 3, droop: 0.2 }),
  };
  const BAND = 230, D0 = -210;
  const bands = Array.from({ length: Math.ceil((RUN + 450) / BAND) }, () => ({ tall: [], wide: [], mid: [] }));
  const farTrees = [];
  const m = new THREE.Object3D();
  const tint = new THREE.Color();
  const tree = (x, d, s, list) => {
    m.position.set(x, height(x, d) - 0.25, -d);
    m.rotation.set(0, rand() * 6.28, 0);
    m.scale.set(s, s * (0.85 + rand() * 0.4), s);
    m.updateMatrix();
    const g = 0.7 + rand() * 0.6;
    list.push({ matrix: m.matrix.clone(), tint: tint.setRGB(g * (0.85 + rand() * 0.3), g, g * (0.8 + rand() * 0.4)).clone() });
  };
  const plant = async (count, lo, hi, pick, shade) => {
    for (let i = 0; i < count; i++) {
      if (i % 60 === 0) await breathe();
      const d = D0 + rand() * (RUN + 440);
      const dx = (rand() < 0.5 ? -1 : 1) * (lo + Math.pow(rand(), 1.35) * (hi - lo));
      const x = pathX(d) + dx;
      // Woods and clearings: fewer trees where the forest map is thin, always a few lone ones by the piste
      const wood = noise2(x * 0.011 + 40, d * 0.011) + 0.25 * noise2(x * 0.05, d * 0.05);
      if (wood < (Math.abs(dx) < 34 ? 0.56 : 0.42) || !clear(x, d)) continue;
      const s = 0.6 + rand() * 0.85;
      const kind = pick();
      tree(x, d, s, bands[clamp(Math.floor((d - D0) / BAND), 0, bands.length - 1)][kind]);
      if (shade) bake.shadow(x, d, kinds[kind].boundingBox.max.y * s, 3.2 * s, 0.4);
    }
  };
  for (const g of Object.values(kinds)) g.computeBoundingBox();
  await plant(small ? 450 : 1500, 15.5, 62, () => (rand() < 0.6 ? "tall" : "wide"), true);
  await plant(small ? 1100 : 4000, 60, 255, () => "mid", true);
  // The far slopes: thousands of small trees up to the tree line, thinning out where it gets steep
  const n3 = new THREE.Vector3();
  for (let i = 0, want = small ? 2600 : 7500; i < want; i++) {
    if (i % 80 === 0) await breathe();
    const d = -700 + rand() * 3500, x = pathX(clamp(d, -300, 1700)) + (rand() < 0.5 ? -1 : 1) * (250 + Math.pow(rand(), 1.2) * 950);
    const y = height(x, d);
    if (y - baseY(d) > 340 + 120 * noise2(x * 0.004, d * 0.004) || groundNormal(x, d, n3, 6).y < 0.74 || noise2(x * 0.006 + 9, d * 0.006) < 0.32) continue;
    tree(x, d, 0.8 + rand() * 0.9, farTrees);
  }
  const forest = (geo, list, cast) => {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, pine, list.length);
    list.forEach((t, i) => (mesh.setMatrixAt(i, t.matrix), mesh.setColorAt(i, t.tint)));
    mesh.castShadow = cast;
    mesh.receiveShadow = cast;
    scene.add(mesh);
    return mesh;
  };
  const casters = [];
  bands.forEach((b, i) => {
    for (const kind of ["tall", "wide"]) {
      const mesh = forest(kinds[kind], b[kind], true);
      if (mesh) casters.push({ mesh, d: D0 + (i + 0.5) * BAND });
    }
    forest(kinds.mid, b.mid, false);
  });
  forest(kinds.far, farTrees, false);
  await breathe();

  // ---- Boulders, each under its own cap of snow ----
  const stoneMat = snowy(new THREE.MeshStandardMaterial({ color: 0x5d6168, roughness: 0.95 }), "stone", 0.42, 0.7);
  for (const geo of [boulder(rand), boulder(rand)]) {
    const list = [];
    for (let i = 0, want = small ? 30 : 60; i < want; i++) {
      const d = rand() * RUN, x = pathX(d) + (rand() < 0.5 ? -1 : 1) * (14.5 + rand() * 75), s = 0.5 + rand() * 1.7;
      if (!clear(x, d, 0.8)) continue;
      m.position.set(x, height(x, d) - s * 0.2, -d);
      m.rotation.set(rand() * 0.5, rand() * 6.28, rand() * 0.5);
      m.scale.setScalar(s);
      m.updateMatrix();
      list.push({ matrix: m.matrix.clone(), tint: tint.setScalar(0.8 + rand() * 0.4).clone() });
      bake.shadow(x, d, s * 1.2, s * 2.6, 0.45);
    }
    forest(geo, list, true).material = stoneMat;
  }
  await breathe();

  // ---- Cabins and the lodge ----
  const logs = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), "logs", {
    frag: `{
      float lg = fract(vWPos.y * 2.7);
      diffuseColor.rgb *= (0.55 + 0.45 * smoothstep(0.0, 0.2, lg) * smoothstep(1.0, 0.8, lg)) * (0.8 + 0.4 * vnoise2(vec2((vWPos.x + vWPos.z) * 0.5, vWPos.y * 11.0)));
      normal = normalize(normal + (viewMatrix * vec4(0.0, (lg - 0.5) * 0.9, 0.0, 0.0)).xyz);
    }`,
  });
  const stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const snowMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  const glow = new THREE.MeshStandardMaterial({ color: 0x24160a, emissive: 0xffa94d, emissiveIntensity: 1, roughness: 0.4 });
  const bulbs = new THREE.MeshStandardMaterial({ color: 0x332211, emissive: 0xffc070, emissiveIntensity: 0 });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const ball = new THREE.SphereGeometry(1, 8, 6);
  const gable = new THREE.CylinderGeometry(1, 1, 1, 3, 1).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2); // a lying prism: x = along the ridge
  const b = makeBatch();
  const smokeFrom = [];
  const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3();
  const window_ = (inside, x, y, z, ry, w = 1.3, h = 1.25) => {
    const at = (dx, dy, dz) => (ry ? [x + ry * dz, y + dy, z - dx] : [x + dx, y + dy, z + dz]);
    const sz = (sx, sy, sd) => (ry ? [sd, sy, sx] : [sx, sy, sd]);
    b.add(box, glow, { inside, at: at(0, 0, 0), scale: sz(w, h, 0.06) });
    b.add(box, logs, { inside, at: at(0, 0, 0.03), scale: sz(0.07, h, 0.06), color: 0x2e1f16 }).add(box, logs, { inside, at: at(0, 0, 0.03), scale: sz(w, 0.07, 0.06), color: 0x2e1f16 });
    for (const sd of [-1, 1]) b.add(box, logs, { inside, at: at(sd * (w / 2 + 0.06), 0, 0.02), scale: sz(0.13, h + 0.26, 0.1), color: 0x3a281c });
    b.add(box, logs, { inside, at: at(0, h / 2 + 0.07, 0.02), scale: sz(w + 0.26, 0.13, 0.1), color: 0x3a281c }).add(box, snowMat, { inside, at: at(0, -h / 2 - 0.1, 0.1), scale: sz(w + 0.3, 0.14, 0.3) });
  };
  // A house of w x h x l metres with a snowy gable roof, sat on the uphill corner so the stone base fills the gap down the slope
  const house = ({ x, d, s, r }, w, h, l, wall, lodge) => {
    let floor = -Infinity;
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const hw = (w / 2 + 0.2) * cx, hl = (l / 2 + 0.2) * cz;
      floor = Math.max(floor, height(x + (hw * Math.cos(r) + hl * Math.sin(r)) * s, d + (hw * Math.sin(r) - hl * Math.cos(r)) * s));
    }
    const inside = new THREE.Matrix4().compose(v3.set(x, floor - 0.15, -d), q.setFromAxisAngle(v3.clone().set(0, 1, 0), r), new THREE.Vector3(s, s, s));
    // Roof: two planks of dark wood under a thick slab of snow each, a gable wall of logs between them
    const A = 0.66, half = l / 2 + 0.8, rise = Math.tan(A) * (l / 2), len = half / Math.cos(A);
    b.add(box, logs, { inside, at: [0, h / 2, 0], scale: [w, h, l], color: wall });
    b.add(box, stone, { inside, at: [0, -3.6, 0], scale: [w + 0.4, 7.2, l + 0.4], color: 0x4e5058 });
    b.add(gable, logs, { inside, at: [0, h + rise / 3, 0], scale: [w - 0.1, rise / 1.5, l / 1.732], color: wall });
    for (const sd of [-1, 1]) {
      const cy = h + rise - (Math.tan(A) * half) / 2, cz = (sd * half) / 2;
      b.add(box, logs, { inside, at: [0, cy + 0.05, cz], rot: [sd * A, 0, 0], scale: [w + 1.2, 0.16, len], color: 0x2a1c14 });
      b.add(box, snowMat, { inside, at: [0, cy + 0.38, cz], rot: [sd * A, 0, 0], scale: [w + 1.5, 0.5, len + 0.3] });
    }
    b.add(box, snowMat, { inside, at: [0, h + rise + 0.3, 0], scale: [w + 1.5, 0.42, 1] });
    b.add(box, stone, { inside, at: [w * 0.28, h + rise * 0.7, -l * 0.18], scale: [0.9, 2.8, 0.9], color: 0x55575e }).add(box, snowMat, { inside, at: [w * 0.28, h + rise * 0.7 + 1.5, -l * 0.18], scale: [1.1, 0.25, 1.1] });
    b.add(box, logs, { inside, at: [lodge ? 0 : -w * 0.1, 1.05, l / 2 + 0.03], scale: [1.1, 2.1, 0.1], color: 0x2e1f16 });
    b.add(box, bulbs, { inside, at: [lodge ? 0 : -w * 0.1, 2.45, l / 2 + 0.25], scale: [0.22, 0.22, 0.22] });
    b.add(box, snowMat, { inside, at: [lodge ? 0 : -w * 0.1, 0.05, l / 2 + 0.9], scale: [2.2, 0.3, 1.6] });
    for (const wx of lodge ? [-5.2, -2.9, 2.9, 5.2] : [-w * 0.32 + 1.6, w * 0.3]) window_(inside, wx, h * 0.52, l / 2 + 0.02, 0, lodge ? 1.6 : 1.3, lodge ? 2 : 1.25);
    for (const wz of lodge ? [-2.6, 0, 2.6] : [0]) window_(inside, w / 2 + 0.02, h * 0.52, wz, 1), window_(inside, -w / 2 - 0.02, h * 0.52, wz, -1);
    for (const sd of [-1, 1]) window_(inside, sd * (w / 2 - 0.02), h + rise * 0.3, 0, sd, lodge ? 1.8 : 1.1, lodge ? 1.4 : 1);
    smokeFrom.push(new THREE.Vector3(w * 0.28, h + rise * 0.7 + 1.8, -l * 0.18).applyMatrix4(inside));
    bake.shadow(x, d, (h + rise) * s, Math.max(w, l) * s * 1.1, 0.5);
    bake.lamp(x + Math.sin(r) * (l / 2 + 3) * s, d - Math.cos(r) * (l / 2 + 3) * s, 9 * s, 0.7);
    return inside;
  };
  const walls = [0x7a5034, 0x8a5c3c, 0x6b4229, 0x90643f];
  CABINS.forEach((c, i) => house(c, 9, 4.6, 7, walls[i % 4], false));
  // The lodge: a long hall with a wide deck, a balcony and strings of lights over the yard
  const L = house({ ...LODGE, s: 1.15, r: LODGE.turn }, 15, 6.2, 10, 0x835638, true);
  b.add(box, logs, { inside: L, at: [0, 0.2, 7.2], scale: [17, 0.4, 4.6], color: 0x6b4a33 }).add(box, snowMat, { inside: L, at: [0, 0.48, 8.6], scale: [17, 0.2, 1.6] });
  b.add(box, logs, { inside: L, at: [0, 3.9, 5.5], scale: [11, 0.16, 1.4], color: 0x5c402c }).add(box, logs, { inside: L, at: [0, 4.5, 6.15], scale: [11, 0.1, 0.1], color: 0x3a281c });
  for (let x = -5.5; x <= 5.5; x += 1.1) b.add(box, logs, { inside: L, at: [x, 4.2, 6.15], scale: [0.08, 0.6, 0.08], color: 0x3a281c });
  const posts = [[-10, 16], [0, 19], [10, 16], [-13, 6], [13, 6]].map(([x, z]) => {
    b.add(box, logs, { inside: L, at: [x, 2.1, z], scale: [0.18, 4.6, 0.18], color: 0x3a281c });
    return new THREE.Vector3(x, 4.3, z);
  });
  for (const [a, c] of [[3, 0], [0, 1], [1, 2], [2, 4]])
    for (let k = 1; k < 9; k++) {
      const p = posts[a].clone().lerp(posts[c], k / 9);
      b.add(ball, bulbs, { inside: L, at: [p.x, p.y - Math.sin((k / 9) * Math.PI) * 0.8, p.z], scale: 0.11 });
    }
  bake.lamp(LODGE.x + Math.sin(LODGE.turn) * 14, LODGE.d - Math.cos(LODGE.turn) * 14, 20, 0.85);
  b.build(scene);

  return {
    smokeFrom, clear,
    // Windows glow a little by day and strongly at dusk; only the trees close to the rider cast real shadows
    update(d, lamp) {
      glow.emissiveIntensity = 0.5 + lamp * 5.5;
      bulbs.emissiveIntensity = 0.3 + lamp * 9;
      for (const c of casters) c.mesh.castShadow = Math.abs(c.d - d) < BAND / 2 + 75;
    },
  };
}
