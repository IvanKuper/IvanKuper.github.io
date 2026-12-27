// What stands on the mountain: forests in three levels of detail, boulders, cabins with warm windows and the lodge.
// Everything is planted once from a fixed random seed, so the mountain is the same on every visit.
import * as THREE from "three";
import { RUN, END, pathX, height, groundNormal, baseY, noise2, makeRand, makeBatch, snowy, patch, breathe, clamp, U } from "./core.js";

export const LIFT_OFF = -32; // the chairlift runs this far left of the run
export const LODGE = { d: END + 26, x: pathX(END + 26) + 15, turn: -0.6 };
// Cabins: [distance down the run, metres from the run, size, turn]
export const CABINS = [[250, -40, 0.85, 0.5], [520, 27, 0.9, 0.4], [700, 36, 0.85, -0.5], [930, -52, 0.95, -0.3], [1130, 31, 0.9, 0.3], [END - 40, 31, 1, 0.3], [END + 4, -24, 0.9, -0.4], [END + 12, 44, 1.1, 0.8], [END + 52, -22, 1, 0.2], [END + 64, 34, 0.85, -0.6], [END + 86, -40, 1, 0.5]]
  .map(([d, o, s, r]) => ({ d, x: pathX(d) + o, s, r }));

// A fir worth standing next to. Whorls of separate boughs leave the trunk, droop under their load and lift again at the
// tip; each has a dark fringe of needles, and on each lies a pillow of snow that is its own smooth piece, so the line
// between white and green is the edge of a shape and not a pattern. A dark core keeps the tree dense, the trunk shows
// below the lowest boughs. lod 2: beside the rider. lod 1: the same tree, bough for bough, in a third of the triangles.
// lod 0: a plain tree for the woods further back (every bough two flat pieces).
const fir = (rand, { h, r, tiers, boughs, droop = 0.4, lod = 2 }) => {
  const pos = [], col = [], snow = [], idx = [];
  const put = (x, y, z, c, k = 1, white = 0) => (pos.push(x, y, z), col.push(c[0] * k, c[1] * k, c[2] * k), snow.push(white), pos.length / 3 - 1);
  const DEEP = [0.022, 0.075, 0.055], LEAF = [0.05, 0.17, 0.105], TIP = [0.085, 0.24, 0.13], BARK = [0.13, 0.09, 0.065], WHITE = [1, 1, 1];
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  // A strip of rings: ring = [centre x, y, z, across x, z, half width, sag of the edges, lift of the middle, shade].
  // round: two more points on every ring, so the strip is a soft dome across and not a roof with a ridge.
  const strip = (rings, colour, white, zig = 0, round = false) => {
    const across = round ? [[-1, 0], [-0.62, 0.74], [0, 1], [0.62, 0.74], [1, 0]] : [[-1, 0], [0, 1], [1, 0]];
    const at = rings.map(([x, y, z, ax, az, w, sag, lift, shade], i) => {
      const out = 1 + (i % 2 ? zig : 0); // every second pair of edge points sticks out and hangs: the fringe
      const c = colour(i / (rings.length - 1));
      return across.map(([k, up]) => put(x + ax * w * k * (up ? 1 : out), y + (lift + sag) * up - sag * (up ? 1 : out), z + az * w * k * (up ? 1 : out), c, shade * (up ? 0.9 + 0.1 * up : white ? 0.9 : 0.8), white));
    });
    for (let i = 0; i < at.length - 1; i++)
      for (let j = 0; j < across.length - 1; j++) idx.push(at[i][j], at[i + 1][j], at[i][j + 1], at[i][j + 1], at[i + 1][j], at[i + 1][j + 1]);
  };
  const US = [[0.08, 0.55, 1], [0.08, 0.5, 0.84, 1], [0.06, 0.34, 0.62, 0.86, 1]][lod], CAP = [[0.05, 0.5, 0.92], [0.05, 0.4, 0.92], [0.03, 0.22, 0.5, 0.76, 0.92]][lod];
  let lowest = h;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const y0 = h * (0.15 + 0.74 * f ** 0.92), R = r * (1 - f) ** 0.82 * (0.9 + rand() * 0.2) + r * 0.1;
    const n = Math.max(4, Math.round(boughs * (1 - f * 0.45)));
    const turn = rand() * 6.28, sag = droop * (1 - f * 1.15); // the upper boughs reach up, the lower ones hang
    lowest = Math.min(lowest, y0);
    for (let j = 0; j < n; j++) {
      const a = turn + ((j + (rand() - 0.5) * 0.5) / n) * Math.PI * 2, len = R * (0.82 + rand() * 0.3), wide = len * (lod ? 0.3 : 0.42) * (0.85 + rand() * 0.3);
      const ox = Math.cos(a), oz = Math.sin(a), ax = -oz, az = ox, hang = sag * (0.8 + rand() * 0.4);
      const shade = 0.72 + 0.28 * f + (rand() - 0.5) * 0.12; // darker low in the tree, where less sky reaches
      const loaded = rand() < 0.9, thick = len * (0.085 + rand() * 0.05), cover = 0.74 + rand() * 0.14;
      const line = US.map((u) => {
        const y = y0 + len * 0.12 - hang * len * u ** 1.5 + len * 0.1 * Math.max(0, (u - 0.7) / 0.3) ** 2;
        const w = wide * Math.sin(Math.PI * (0.12 + 0.88 * u)) ** 0.75 * (u < 1 ? 1 : 0.05);
        return [ox * len * u, y, oz * len * u, ax, az, w, u];
      });
      if (!lod) {
        // Two flat kites: the bough, and the snow on it
        const [p0, p1, p2] = line;
        for (const [k, up, c, white] of [[1, 0, mix(LEAF, TIP, 0.4), 0], [cover, thick * 0.8, WHITE, 1]]) {
          if (white && !loaded) continue;
          const i0 = put(p0[0], p0[1] + up, p0[2], c, shade * 0.7, white), i1 = put(p1[0] - ax * p1[5] * k, p1[1] + up - p1[5] * 0.3, p1[2] - az * p1[5] * k, c, shade * 0.85, white);
          const i2 = put(p1[0] + ax * p1[5] * k, p1[1] + up - p1[5] * 0.3, p1[2] + az * p1[5] * k, c, shade * 0.85, white), i3 = put(p0[0] + (p2[0] - p0[0]) * (white ? 0.93 : 1), p2[1] + up, p0[2] + (p2[2] - p0[2]) * (white ? 0.93 : 1), c, shade, white);
          idx.push(i0, i1, i2, i1, i3, i2);
        }
        continue;
      }
      strip(line.map(([x, y, z, bx, bz, w, u]) => [x, y, z, bx, bz, w, w * 0.42, w * 0.1, shade * (0.55 + 0.45 * u)]), (k) => mix(LEAF, TIP, k * k), 0, lod > 1 ? 0.3 : 0.15);
      if (!loaded) continue;
      // The load of snow on this bough: narrower and shorter than the bough, thick in the middle, closed at both ends
      const cap = CAP.map((v) => {
        const u = v * 0.97, k = line.findIndex((p) => p[6] >= u), p0 = line[Math.max(k - 1, 0)], p1 = line[Math.max(k, 0)], m = k > 0 ? (u - p0[6]) / (p1[6] - p0[6]) : 0;
        // (the middle line of the bough at u, as the fine tree has it: a plain tree must not lose its snow into the bough)
        const y = y0 + len * 0.12 - hang * len * u ** 1.5 + len * 0.1 * Math.max(0, (u - 0.7) / 0.3) ** 2;
        const bulge = Math.sin(Math.PI * Math.min(1, v * 1.04)) ** 0.55;
        const w = wide * Math.sin(Math.PI * (0.12 + 0.88 * u)) ** 0.75 * cover * bulge;
        return [p0[0] + (p1[0] - p0[0]) * m, y + w * 0.08, p0[2] + (p1[2] - p0[2]) * m, ax, az, w, w * 0.3, thick * bulge + w * 0.12, 1];
      });
      strip(cap, () => WHITE, 1, 0, lod > 1);
    }
  }
  // The dense dark middle of the tree, the leader with its own cap of snow, and the trunk
  const ringOf = (y, rad, n, c, k, white = 0) => Array.from({ length: n }, (_, j) => put(Math.cos((j / n) * 6.2832) * rad, y, Math.sin((j / n) * 6.2832) * rad, c, k, white));
  const tube = (a, b) => a.forEach((p, j) => idx.push(p, b[(j + 1) % b.length], a[(j + 1) % a.length], p, b[j], b[(j + 1) % b.length]));
  const N = [4, 5, 8][lod];
  tube(ringOf(lowest - r * 0.1, r * 0.5, N, DEEP, 0.8), ringOf(h * 0.55, r * 0.3, N, DEEP, 1));
  tube(ringOf(h * 0.55, r * 0.3, N, DEEP, 1), ringOf(h * 0.93, r * 0.05, N, LEAF, 1));
  if (lod) tube(ringOf(h * 0.9, r * 0.1, N, TIP, 1), ringOf(h * 1.02, 0.01, N, TIP, 1.1));
  tube(ringOf(h * 0.955, r * 0.085, N, WHITE, 0.93, 1), ringOf(h * 1.035, 0.012, N, WHITE, 1, 1));
  tube(ringOf(-0.8, r * 0.085, lod ? 6 : 3, BARK, 0.8), ringOf(lowest + r * 0.2, r * 0.05, lod ? 6 : 3, BARK, 1));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("aSnow", new THREE.Float32BufferAttribute(snow, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
};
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
  // Firs (see fir above): needles seen from below are dark, snow keeps its own white whatever the tint of the tree,
  // and against a low sun the fringe of a bough lets a little light through
  const firMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }), "fir", {
    uniforms: U,
    vhead: "attribute float aSnow; varying float vSnow;\n",
    vert: "vSnow = aSnow;\n",
    head: "varying float vSnow; uniform vec3 uSunW; uniform vec3 uSparkCol;\n",
    frag: `{
      diffuseColor.rgb *= gl_FrontFacing ? 1.0 : 0.5;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.98) * (gl_FrontFacing ? 1.0 : 0.8), vSnow);
      roughnessFactor = mix(roughnessFactor, 0.88, vSnow);
    }`,
    final: `{
      vec3 vd = normalize(cameraPosition - vWPos);
      outgoingLight += uSparkCol * diffuseColor.rgb * pow(max(-dot(vd, uSunW), 0.0), 4.0) * mix(0.05, 0.02, vSnow);
    }`,
  });
  // Two shapes beside the piste, each in three weights (see fir), one plain shape for the woods beyond
  const shapes = { tall: { h: 11, r: 2.5, tiers: 9, boughs: 8 }, wide: { h: 8.2, r: 3, tiers: 7, boughs: 9, droop: 0.46 } };
  const kinds = { mid: fir(rand, { h: 10, r: 2.7, tiers: 5, boughs: 4, lod: 0 }), far: conifer(rand, { h: 10, r: 2.9, tiers: 2, lobes: 3, droop: 0.2 }) };
  for (const [name, shape] of Object.entries(shapes))
    kinds[name] = [fir(makeRand(name.length), { ...shape, tiers: 5, boughs: 5, lod: 0 }), fir(makeRand(name.length * 7), { ...shape, lod: 1 }), fir(makeRand(name.length * 7), { ...shape, lod: 2 })];
  const HERO = small ? 26 : 36; // within this many metres of the middle of the run a tree can get its fine shape
  const BAND = 230, D0 = -210;
  const bands = Array.from({ length: Math.ceil((RUN + 450) / BAND) }, () => []);
  const nearTrees = { tall: [], wide: [] }, farTrees = [];
  const m = new THREE.Object3D();
  const tint = new THREE.Color();
  const tree = (x, d, s, list, hero = false) => {
    m.position.set(x, height(x, d) - 0.25, -d);
    m.rotation.set(0, rand() * 6.28, 0);
    m.scale.set(s, s * (0.85 + rand() * 0.4), s);
    m.updateMatrix();
    const g = 0.7 + rand() * 0.6;
    list.push({ matrix: m.matrix.clone(), tint: tint.setRGB(g * (0.85 + rand() * 0.3), g, g * (0.8 + rand() * 0.4)).clone(), d, hero });
  };
  const plant = async (count, lo, hi, nearRow) => {
    for (let i = 0; i < count; i++) {
      if (i % 60 === 0) await breathe();
      const d = D0 + rand() * (RUN + 440);
      const s = 0.6 + rand() * 0.85;
      const kind = nearRow ? (rand() < 0.6 ? "tall" : "wide") : "mid";
      // (no bough reaches over the piste: the lens rides there, and a tree it passes through is a green wall)
      const dx = (rand() < 0.5 ? -1 : 1) * Math.max(lo + Math.pow(rand(), 1.35) * (hi - lo), nearRow ? 13.2 + shapes[kind].r * s : 0);
      const x = pathX(d) + dx;
      // Woods and clearings: fewer trees where the forest map is thin, always a few lone ones by the piste
      const wood = noise2(x * 0.011 + 40, d * 0.011) + 0.25 * noise2(x * 0.05, d * 0.05);
      if (wood < (Math.abs(dx) < 34 ? 0.56 : 0.42) || !clear(x, d)) continue;
      tree(x, d, s, nearRow ? nearTrees[kind] : bands[clamp(Math.floor((d - D0) / BAND), 0, bands.length - 1)], Math.abs(dx) < HERO);
      bake.shadow(x, d, (nearRow ? shapes[kind].h : 10) * 1.03 * s, 3.2 * s, 0.4);
    }
  };
  await plant(small ? 450 : 1500, 15.5, 62, true);
  await plant(small ? 1100 : 4000, 60, 255, false);
  // The far slopes: thousands of small trees up to the tree line, thinning out where it gets steep
  const n3 = new THREE.Vector3();
  for (let i = 0, want = small ? 2600 : 7500; i < want; i++) {
    if (i % 80 === 0) await breathe();
    const d = -700 + rand() * 3500, x = pathX(clamp(d, -300, 1700)) + (rand() < 0.5 ? -1 : 1) * (250 + Math.pow(rand(), 1.2) * 950);
    const y = height(x, d);
    if (y - baseY(d) > 340 + 120 * noise2(x * 0.004, d * 0.004) || groundNormal(x, d, n3, 6).y < 0.74 || noise2(x * 0.006 + 9, d * 0.006) < 0.32) continue;
    tree(x, d, 0.8 + rand() * 0.9, farTrees);
  }
  const forest = (geo, list, cast, material = firMat) => {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach((t, i) => (mesh.setMatrixAt(i, t.matrix), mesh.setColorAt(i, t.tint)));
    mesh.castShadow = cast;
    mesh.receiveShadow = cast;
    scene.add(mesh);
    return mesh;
  };
  const woods = bands.map((list) => forest(kinds.mid, list, false)).filter(Boolean);
  woods.push(forest(kinds.far, farTrees, false, pine));
  const full = woods.map((mesh) => mesh.count);
  // The trees beside the piste change weight as the rider comes by: the fine shape for those he passes, the same tree in
  // fewer triangles a little further on, the plain shape for the rest of the valley. Four lists per shape, filled again
  // every dozen metres; only the first two throw real shadows (the rest have theirs painted on the snow).
  let AHEAD = small ? 55 : 80, FAR = small ? 200 : 300;
  const pools = Object.entries(nearTrees).map(([name, list]) => ({
    list,
    meshes: [[2, true], [1, true], [1, false], [0, false]].map(([lod, cast]) => {
      const mesh = new THREE.InstancedMesh(kinds[name][lod], firMat, list.length || 1);
      mesh.setColorAt(0, tint);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = cast;
      scene.add(mesh);
      return mesh;
    }),
  }));
  let sortedAt = 1e9;
  const sortTrees = (d) => {
    if (Math.abs(d - sortedAt) < 12) return;
    sortedAt = d;
    for (const { list, meshes } of pools) {
      const n = [0, 0, 0, 0];
      for (const t of list) {
        const dd = t.d - d;
        const k = dd > -60 && dd < AHEAD ? (t.hero && dd > -25 ? 0 : 1) : dd > -60 && dd < FAR ? 2 : 3;
        meshes[k].setMatrixAt(n[k], t.matrix);
        meshes[k].setColorAt(n[k]++, t.tint);
      }
      meshes.forEach((mesh, k) => {
        mesh.count = n[k];
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
      });
    }
  };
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
    forest(geo, list, true, stoneMat);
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
    // Windows glow a little by day and strongly at dusk; the trees beside the rider take their fine shape
    update(d, lamp) {
      glow.emissiveIntensity = 0.5 + lamp * 5.5;
      bulbs.emissiveIntensity = 0.3 + lamp * 9;
      sortTrees(d);
    },
    // A slower machine (a lower quality tier, see post.js) draws fewer triangles: the fine trees end closer to the rider
    // and the woods further back are thinned out (their lists are in no order, so any first part of one is an even thinning)
    setDetail(tier) {
      const k = small ? 1 : [1, 0.85, 0.65, 0.65, 0.5][tier] ?? 0.5;
      AHEAD = (small ? 55 : 80) * k;
      FAR = (small ? 200 : 300) * k;
      woods.forEach((mesh, i) => (mesh.count = Math.round(full[i] * (0.4 + 0.6 * k))));
      sortedAt = 1e9;
    },
  };
}
