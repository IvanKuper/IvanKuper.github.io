// Shared numbers and tools of the snow run: the line of the run, the shape of the mountain,
// the light at every point of the day, and small helpers the other modules build on.
import * as THREE from "three";

export const RUN = 1400; // length of the run in metres
export const START = 40;
export const END = RUN - 80;
export const ACCENT = 0xff5a36;
export const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const { clamp, lerp } = THREE.MathUtils;
export const smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
// Moves a toward b at the same pace on every screen, whatever the frame rate
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const distAt = (t) => START + t * (END - START);
export const tOf = (d) => clamp((d - START) / (END - START), 0, 1);

// Built in small steps with pauses in between, so the page stays responsive while the mountain loads
let sliceStart = performance.now();
export const breathe = async () => {
  if (performance.now() - sliceStart < 8) return;
  await new Promise((r) => setTimeout(r));
  sliceStart = performance.now();
};

// Deterministic random, so the mountain looks the same on every visit
export const makeRand = (seed = 7) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const h2 = (x, y) => {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
export const noise2 = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  return lerp(lerp(h2(xi, yi), h2(xi + 1, yi), fx), lerp(h2(xi, yi + 1), h2(xi + 1, yi + 1), fx), fy);
};
// Sharp ridges and soft bowls, the shape of real ranges
const ridged = (x, y) => {
  let a = 0.5, s = 0, f = 1;
  for (let o = 0; o < 5; o++) {
    const v = 1 - Math.abs(2 * noise2(x * f + o * 17.1, y * f - o * 9.3) - 1);
    s += v * v * a;
    a *= 0.5;
    f *= 2.07;
  }
  return s;
};

// d = distance down the run, world z = -d. The run swings left and right, steeper pitches follow flatter benches.
export const pathX = (d) => 22 * Math.sin(d * 0.012) + 9 * Math.sin(d * 0.031 + 1);
export const pathDX = (d) => 0.264 * Math.cos(d * 0.012) + 0.279 * Math.cos(d * 0.031 + 1);
export const baseY = (d) => {
  const e = d > 1500 ? 1500 + 420 * (1 - Math.exp(-(d - 1500) / 420)) : d; // the valley floor levels out past the lodge
  return -0.3 * e + 7 * Math.sin(e * 0.011 + 0.6) + 3 * Math.sin(e * 0.027) - (d > 1500 ? 0.03 * (d - 1500) : 0);
};
const bumps = (x, d) => 2.4 * Math.sin(x * 0.09 + d * 0.05) * Math.cos(d * 0.023 - x * 0.04) + 1.1 * Math.sin(x * 0.21 + d * 0.17);
// Half the width of the groomed piste: the line the machine left wavers a little (the snow shader in terrain.js draws the same line)
export const pisteEdge = (d) => 12.3 + 0.5 * Math.sin(d * 0.11) + 0.28 * Math.sin(d * 0.31 + 1);
// Beside the piste the untouched snow lies higher, behind the bank the machine cut, and the wind has piled it into
// drifts with sharp tops that lie oblique to the run. e: metres outside the edge of the piste.
const deepSnow = (x, d, ax, e) => {
  const bank = 0.46 * smooth(e, 0, 0.85) * (0.7 + 0.6 * noise2(d * 0.31, x * 0.31));
  const k = smooth(e, 0.9, 8) * (1 - smooth(ax, 80, 140));
  if (k <= 0) return bank;
  const u = x * 0.105 + d * 0.05, v = d * 0.068 - x * 0.03;
  const r = 1 - Math.abs(2 * noise2(u + 0.7 * noise2(v * 0.6 + 5, u * 0.6), v) - 1);
  const pillows = noise2(x * 0.043 + 9, d * 0.043);
  return bank + k * (0.62 * r * r * (0.35 + pillows) + 0.4 * pillows);
};
export const height = (x, d) => {
  const ax = Math.abs(x - pathX(clamp(d, -300, 1700)));
  const off = Math.min(1, ax / 18);
  let y = baseY(d) + bumps(x, d) * off * off * (1 - smooth(ax, 120, 230)) + (0.0035 * ax * ax) / (1 + ax / 120);
  const e = ax - pisteEdge(d);
  if (e > 0 && ax < 140) y += deepSnow(x, d, ax, e);
  if (ax > 220 || d > 2000 || d < -150) {
    const far = Math.max(smooth(ax, 220, 1100), smooth(d, 2000, 3600), smooth(-d, 150, 900));
    y += far * (230 + 660 * ridged(x * 0.0011 + 3.1, d * 0.0011));
  }
  return y;
};
export const groundNormal = (x, d, out, e = 0.7) =>
  out.set(height(x - e, d) - height(x + e, d), 2 * e, height(x, d + e) - height(x, d - e)).normalize();

// ---- The day along the run: every checkpoint has its own hour and its own two colours ----
// Sunrise in apricot and periwinkle, a crisp blue morning, a white noon under a deep sky, a honey afternoon,
// golden hour in amber and violet, sunset in rose and indigo, the blue hour, and a navy night with amber lamps.
// az: where the sun stands (0 = straight down the valley, + to the right), el: its height, both in degrees.
// si / mi: strength of sunlight / moonlight. fog in 1/1000 per metre. exp: camera exposure.
// Sky colours: zen overhead, hor at the horizon toward the sun, mid a hand's width above it, anti at the horizon on the far side.
export const DUSK = 0.86;
const KEYS = [
  { t: 0, az: -9, el: 6.5, sun: [1, 0.66, 0.36], si: 11, zen: [0.08, 0.24, 0.7], hor: [1.3, 0.74, 0.34], mid: [0.95, 0.8, 0.6], anti: [0.56, 0.5, 0.82], fog: 0.62, exp: 0.56, glow: 1.25 },
  { t: 0.13, az: -34, el: 12, sun: [1, 0.8, 0.56], si: 10.5, zen: [0.06, 0.24, 0.7], hor: [1, 0.82, 0.6], mid: [0.7, 0.8, 0.9], anti: [0.46, 0.58, 0.92], fog: 0.5, exp: 0.5 },
  { t: 0.26, az: -42, el: 20, sun: [1, 0.88, 0.69], si: 10, zen: [0.045, 0.21, 0.68], hor: [0.72, 0.85, 0.98], mid: [0.4, 0.63, 0.95], anti: [0.34, 0.55, 0.95], fog: 0.42, exp: 0.43 },
  { t: 0.4, az: -14, el: 36, sun: [1, 0.97, 0.9], si: 9.5, zen: [0.03, 0.16, 0.6], hor: [0.5, 0.72, 1], mid: [0.22, 0.46, 0.92], anti: [0.28, 0.5, 0.95], fog: 0.4, exp: 0.42 },
  { t: 0.55, az: 20, el: 19, sun: [1, 0.76, 0.46], si: 9.6, zen: [0.04, 0.2, 0.57], hor: [1.12, 0.8, 0.46], mid: [0.66, 0.74, 0.76], anti: [0.3, 0.54, 0.84], fog: 0.62, exp: 0.47 },
  { t: 0.7, az: 30, el: 7, sun: [1, 0.53, 0.22], si: 9.5, zen: [0.09, 0.16, 0.52], hor: [1.3, 0.58, 0.2], mid: [0.9, 0.55, 0.48], anti: [0.48, 0.35, 0.72], fog: 0.95, exp: 0.66, lamp: 0.25, glow: 1.25 },
  { t: 0.8, az: 38, el: 0.5, sun: [1, 0.36, 0.24], si: 3.4, zen: [0.045, 0.1, 0.42], hor: [1.05, 0.4, 0.34], mid: [0.5, 0.3, 0.52], anti: [0.12, 0.19, 0.52], fog: 0.85, exp: 0.95, lamp: 0.8, night: 0.25, glow: 0.85 },
  { t: DUSK, az: 44, el: -5, sun: [1, 0.4, 0.3], si: 0, zen: [0.032, 0.065, 0.25], hor: [0.44, 0.2, 0.38], mid: [0.12, 0.12, 0.36], anti: [0.07, 0.11, 0.31], fog: 1.05, exp: 1.5, lamp: 1, night: 0.65, aur: 0.3, glow: 0.45 },
  { t: 0.93, az: 48, el: -10, sun: [1, 0.4, 0.3], si: 0, mi: 1.1, zen: [0.014, 0.034, 0.15], hor: [0.07, 0.13, 0.34], mid: [0.03, 0.07, 0.24], anti: [0.03, 0.08, 0.26], fog: 1.3, exp: 2.1, lamp: 1, night: 1, aur: 0.8, glow: 0.2 },
  { t: 1, az: 50, el: -14, sun: [1, 0.4, 0.3], si: 0, mi: 1.3, zen: [0.009, 0.024, 0.11], hor: [0.045, 0.1, 0.27], mid: [0.02, 0.055, 0.19], anti: [0.025, 0.07, 0.22], fog: 1.25, exp: 2.4, lamp: 1, night: 1, aur: 1, glow: 0.1 },
].map((k) => ({ mi: 0, glow: 1, night: 0, aur: 0, lamp: 0, ...k }));
const NUM = ["az", "el", "si", "mi", "glow", "fog", "exp", "night", "aur", "lamp"];
const COL = ["sun", "zen", "hor", "mid", "anti"];
const RAD = Math.PI / 180;
const aim = (az, el, out) => out.set(Math.sin(az * RAD) * Math.cos(el * RAD), Math.sin(el * RAD), -Math.cos(az * RAD) * Math.cos(el * RAD));
export const moodAt = (t, m = {}) => {
  let i = 0;
  while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
  const a = KEYS[i], b = KEYS[i + 1], k = smooth(t, a.t, b.t);
  for (const n of NUM) m[n] = lerp(a[n], b[n], k);
  for (const n of COL) (m[n] ||= new THREE.Color()).setRGB(lerp(a[n][0], b[n][0], k), lerp(a[n][1], b[n][1], k), lerp(a[n][2], b[n][2], k));
  m.t = t;
  aim(m.az, m.el, (m.sunDir ||= new THREE.Vector3()));
  // The light that casts shadows: the sun while it is up, the moon after dusk
  m.lightDir ||= new THREE.Vector3();
  m.lightCol ||= new THREE.Color();
  if (t <= DUSK) {
    // (a low sun lights the scene from a little higher than it stands, or every shadow would be a hundred metres long)
    aim(m.az, Math.max(m.el, 12), m.lightDir);
    m.lightCol.copy(m.sun);
    m.lightI = m.si;
    m.lightAz = m.az;
    m.lightEl = Math.max(m.el, 12);
  } else {
    aim((m.lightAz = -140), (m.lightEl = 38), m.lightDir);
    m.lightCol.setRGB(0.58, 0.75, 1);
    m.lightI = m.mi;
  }
  return m;
};

// ---- Shader pieces ----
// Values every material can read: time, where the light comes from, the baked shadow sheet, lamp glow, the sky colours
export const U = {
  uTime: { value: 0 },
  uSunW: { value: new THREE.Vector3(0, 1, 0) },
  uSparkCol: { value: new THREE.Color() },
  uFocus: { value: new THREE.Vector3() },
  uShadowR: { value: 0.01 },
  uLamp: { value: 0 },
  uWave: { value: -1e9 }, // lamps up to this distance down the run are lit
  uBake: { value: null },
  uRelief: { value: null }, // the small relief of the snow, fine and broad (see terrain.js)
  uDrift: { value: null },
  uPiste: { value: null }, // the marks a day of riding leaves on the piste
  uBakeBox: { value: new THREE.Vector4(0, 1, 0, 1) },
  uZenith: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uMid: { value: new THREE.Color() },
  uAnti: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunGlow: { value: new THREE.Color() },
  uAlpen: { value: new THREE.Vector4() }, // last light on the peaks: colour, and the height where it begins
};
export const NOISE = `
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise2(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;
// The colour of the open sky in any direction; the fog takes its colour from the same place, so far slopes melt into the sky.
// warm: how much of the sun's side of the sky is counted (1 for the picture; less for the light the sky throws on the
// snow, so that shade stays the cool answer to the sunlight and the two never mix into one beige).
export const SKY_GLSL = `
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uMid; uniform vec3 uAnti; uniform vec3 uSunDir; uniform vec3 uSunGlow;
vec3 skyGradK(vec3 d, float warm) {
  float h = clamp(d.y, 0.0, 1.0);
  float toward = dot(d.xz, uSunDir.xz) / (length(d.xz) * length(uSunDir.xz) + 0.001) * 0.5 + 0.5;
  float lobe = pow(toward, 5.0) * warm;
  vec3 hz = mix(uAnti, uHorizon, lobe);
  vec3 md = mix(mix(uAnti, uZenith, 0.5), uMid, lobe);
  float k = pow(h, 0.42);
  vec3 c = mix(mix(hz, md, smoothstep(0.0, 0.55, k)), uZenith, smoothstep(0.38, 1.0, k));
  float s = max(dot(d, uSunDir), 0.0);
  c += uSunGlow * warm * (pow(s, 5.0) * 0.3 * (1.0 - h) + pow(s, 40.0) * 0.55 + pow(s, 420.0) * 2.0);
  return c;
}
vec3 skyGrad(vec3 d) { return skyGradK(d, 1.0); }
`;
const V_HEAD = "varying vec3 vWPos;\nvarying vec3 vWN;\n";
const V_BODY = `#include <begin_vertex>
  vec4 wPos = vec4(transformed, 1.0); vec3 wNrm = objectNormal;
  #ifdef USE_INSTANCING
    wPos = instanceMatrix * wPos; wNrm = mat3(instanceMatrix) * wNrm;
  #endif
  vWPos = (modelMatrix * wPos).xyz; vWN = normalize(mat3(modelMatrix) * wNrm);
`;
// Adds our own lines to a standard three.js material: `frag` runs before the lighting (may change normal, diffuseColor,
// roughnessFactor), `final` after it (may add to outgoingLight). World position and normal are ready as vWPos and vWN.
export const patch = (material, key, { vhead = "", vert = "", head = "", frag = "", final = "", uniforms = {} }) => {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = V_HEAD + vhead + s.vertexShader.replace("#include <begin_vertex>", V_BODY + vert);
    s.fragmentShader =
      V_HEAD + NOISE + head +
      s.fragmentShader
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + frag)
        .replace("#include <opaque_fragment>", final + "\n#include <opaque_fragment>");
  };
  material.customProgramCacheKey = () => key;
  return material;
};
// Snow settles on whatever faces the sky: branches, boulders, roofs
export const snowy = (material, key, lo = 0.3, hi = 0.62) =>
  patch(material, "snowy" + key + lo + hi, {
    frag: `{
      float cap = smoothstep(${lo.toFixed(2)}, ${hi.toFixed(2)}, normalize(vWN).y + (vnoise2(vWPos.xz * 1.9 + vWPos.y) - 0.5) * 0.45);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.98), cap);
      roughnessFactor = mix(roughnessFactor, 0.9, cap);
    }`,
  });

// Collects many small parts into one mesh per material, so a whole village costs a handful of draw calls
export const makeBatch = () => {
  const kinds = new Map();
  const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  return {
    // at: [x, y, z], rot: [x, y, z] in radians, scale: number or [x, y, z], inside: matrix of the thing this part belongs to
    add(geo, material, { at = [0, 0, 0], rot = [0, 0, 0], scale = 1, color = null, inside = null } = {}) {
      mx.compose(p.fromArray(at), q.setFromEuler(e.fromArray(rot)), Array.isArray(scale) ? sc.fromArray(scale) : sc.setScalar(scale));
      if (inside) mx.premultiply(inside);
      const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(mx);
      const n = g.attributes.position.count;
      let col = g.attributes.color?.array;
      if (!col || color !== null) {
        c.set(color ?? 0xffffff);
        col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) c.toArray(col, i * 3);
      }
      const k = kinds.get(material) || kinds.set(material, { position: [], normal: [], color: [] }).get(material);
      k.position.push(g.attributes.position.array);
      k.normal.push(g.attributes.normal.array);
      k.color.push(col);
      return this;
    },
    build(parent, { cast = true, receive = true } = {}) {
      const out = [];
      for (const [material, data] of kinds) {
        const geo = new THREE.BufferGeometry();
        for (const [name, lists] of Object.entries(data)) {
          const all = new Float32Array(lists.reduce((n, l) => n + l.length, 0));
          lists.reduce((at, l) => (all.set(l, at), at + l.length), 0);
          geo.setAttribute(name, new THREE.BufferAttribute(all, 3));
        }
        const mesh = new THREE.Mesh(geo, material);
        mesh.castShadow = cast && !material.isMeshBasicMaterial;
        mesh.receiveShadow = receive;
        parent.add(mesh);
        out.push(mesh);
      }
      kinds.clear();
      return out;
    },
  };
};
