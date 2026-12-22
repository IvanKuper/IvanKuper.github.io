const stops = [...document.querySelectorAll(".stop")];
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const root = document.documentElement;
const noWebgl = () => root.classList.add("no-webgl");

// ---- Page UI (works with or without WebGL, and if the 3D library fails to load) ----
const rail = document.getElementById("rail");
for (const s of stops) {
  const li = document.createElement("li");
  li.innerHTML = `<a href="#${s.id}"><span>${s.dataset.label}</span><i></i></a>`;
  rail.append(li);
}
const railLinks = [...rail.querySelectorAll("a")];
const io = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.querySelector(".card").classList.add("in");
      for (const a of railLinks) a.classList.toggle("on", a.hash === "#" + e.target.id);
    }
  },
  { rootMargin: "-45% 0px -45% 0px" }
);
stops.forEach((s) => io.observe(s));
stops[0].querySelector(".card").classList.add("in");

// Page height is measured once per layout change: reading it on every frame made the browser lay the page out again each time
let scrollMax = 1;
const maxScroll = () => scrollMax;
const progress = document.getElementById("progress");
const onScroll = () => progress.style.setProperty("--p", Math.min(1, scrollY / maxScroll()));
const cssProgress = CSS.supports("animation-timeline: scroll()"); // then style.css moves the bar, with no work on each scroll
const measure = () => {
  scrollMax = Math.max(1, root.scrollHeight - innerHeight);
  if (!cssProgress) onScroll();
};
if (!cssProgress) addEventListener("scroll", onScroll, { passive: true });
addEventListener("resize", measure);
new ResizeObserver(measure).observe(document.body); // also runs once now, after the first layout

// ---- 3D scene ----
import("three")
  .then((THREE) => {
    const canvas = document.getElementById("scene");
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    } catch {
      return noWebgl();
    }
    // The browser took the graphics memory back (common on weak phones): show the plain page, not an empty scene
    canvas.addEventListener("webglcontextlost", noWebgl);
    renderer.debug.checkShaderErrors = false; // asking for shader logs makes the page wait for the graphics driver
    return buildScene(THREE, renderer);
  })
  .catch(noWebgl);

// Built in small steps with pauses in between, so the page stays responsive on phones while the mountain loads
let sliceStart = performance.now();
const breathe = async () => {
  if (performance.now() - sliceStart < 8) return;
  await new Promise((r) => setTimeout(r));
  sliceStart = performance.now();
};

// Small GLSL hash, stable for large world coordinates (Dave Hoskins)
const HASH = `float hash13(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
varying vec3 vWPos;
`;
const WORLD_POS = `#include <begin_vertex>
  vec4 wPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wPos = instanceMatrix * wPos;
  #endif
  vWPos = (modelMatrix * wPos).xyz;`;

async function buildScene(THREE, renderer) {
  await breathe(); // starting the graphics context alone is a long step
  const RUN = 1400; // length of the run in world units
  const START = 40;
  const END = RUN - 80;
  const SLOPE = 0.32;
  const ACCENT = 0xff5a36;
  // Late-afternoon light: deep blue overhead, warm haze on the horizon
  const ZENITH = new THREE.Color(0x3f78bf);
  const HORIZON = new THREE.Color(0xfde9dc);
  const HAZE = new THREE.Color(0xf8efe8);

  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.3;

  // Real shadows only on bigger screens, and not after an earlier visit found this device too slow for them
  const isSmall = innerWidth < 720;
  let lite = isSmall;
  try {
    lite ||= localStorage.getItem("snow-lite") === "1";
  } catch {}
  // Quality steps: 0 has shadows, each later one draws fewer pixels
  const DPR = [1.75, 1.25, 1, 0.75];
  let quality = lite ? 1 : 0;

  // Deterministic random so the mountain looks the same on every visit.
  let seed = 7;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // d = distance down the run, world z = -d
  const pathX = (d) => 22 * Math.sin(d * 0.012) + 9 * Math.sin(d * 0.031 + 1);
  const bumps = (x, d) =>
    2.4 * Math.sin(x * 0.09 + d * 0.05) * Math.cos(d * 0.023 - x * 0.04) + 1.1 * Math.sin(x * 0.21 + d * 0.17);
  const height = (x, d) => {
    const dx = x - pathX(d);
    const off = Math.min(1, Math.abs(dx) / 18);
    return -d * SLOPE + bumps(x, d) * off * off + dx * dx * 0.006;
  };

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(HAZE, 80, 520);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 3200);
  scene.add(new THREE.HemisphereLight(0xe3eeff, 0x8b9cc4, 1.7));
  const sun = new THREE.DirectionalLight(0xffd2a6, 2.8);
  const sunOffset = new THREE.Vector3(-1, 1.1, 0.5).normalize().multiplyScalar(120);
  sun.position.copy(sunOffset);
  scene.add(sun, sun.target);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // The shadow box is small and follows the rider, so it stays sharp
  sun.castShadow = !lite;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 280 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  const casts = (...objs) => objs.forEach((o) => o.traverse((m) => (m.castShadow = true)));

  // Joins the parts of a finished object into one mesh per kind of material, so a weak phone gets a few drawing orders
  // instead of dozens. Plain flat parts share one material and keep their colours in the points.
  // Parts inside `moving` stay apart, because they turn on their own.
  const painted = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true });
  const join = (root, moving = []) => {
    root.updateWorldMatrix(true, true);
    const toRoot = root.matrixWorld.clone().invert();
    const kinds = new Map();
    const collect = (o) => {
      if (moving.includes(o)) return;
      const own = o.material;
      if (o.isMesh) {
        const kind = own.isMeshStandardMaterial && own.flatShading && !own.vertexColors ? painted : own;
        kinds.set(kind, [...(kinds.get(kind) || []), o]);
      }
      o.children.forEach(collect);
    };
    root.children.forEach(collect);
    for (const [material, meshes] of kinds) {
      const data = { position: [], normal: [], color: [] };
      for (const o of meshes) {
        const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(toRoot.clone().multiply(o.matrixWorld));
        const count = g.attributes.position.count;
        data.position.push(g.attributes.position.array);
        data.normal.push(g.attributes.normal.array);
        const tint = o.material.color;
        data.color.push(g.attributes.color?.array ?? Float32Array.from({ length: count * 3 }, (_, i) => [tint.r, tint.g, tint.b][i % 3]));
        o.removeFromParent();
      }
      const geo = new THREE.BufferGeometry();
      for (const [name, lists] of Object.entries(data)) {
        const all = new Float32Array(lists.reduce((n, l) => n + l.length, 0));
        lists.reduce((at, l) => (all.set(l, at), at + l.length), 0);
        geo.setAttribute(name, new THREE.BufferAttribute(all, 3));
      }
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = !material.isMeshBasicMaterial && material.fog;
      root.add(mesh);
    }
  };
  const scenery = new THREE.Group(); // everything that never moves
  scene.add(scenery);

  // Sky dome with a soft sun glow, follows the camera
  const sunDir = new THREE.Vector3(-0.5, 0.07, -1).normalize();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(2800, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      uniforms: { zenith: { value: ZENITH }, horizon: { value: HORIZON }, sunDir: { value: sunDir } },
      vertexShader: `varying vec3 vDir;
        void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sunDir; varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(horizon, zenith, pow(h, 0.42));
          float s = max(dot(normalize(vDir), sunDir), 0.0);
          col += vec3(1.0, 0.8, 0.55) * (pow(s, 900.0) * 1.5 + pow(s, 60.0) * 0.22 + pow(s, 8.0) * 0.04);
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  sky.renderOrder = -1;
  scene.add(sky);

  // Clouds: soft puffs drawn once on a canvas, lit warm on top and cool underneath, drifting slowly near the horizon
  const cloudCv = document.createElement("canvas");
  cloudCv.width = 512;
  cloudCv.height = 256;
  const cg = cloudCv.getContext("2d");
  for (let i = 0; i < 26; i++) {
    const x = 70 + rand() * 372;
    const y = 150 - Math.sin(((x - 70) / 372) * Math.PI) * (40 + rand() * 50) + rand() * 20;
    const r = 34 + rand() * 46;
    const g = cg.createRadialGradient(x, y - r * 0.3, 0, x, y, r);
    g.addColorStop(0, "rgba(255,250,244,0.95)");
    g.addColorStop(0.55, "rgba(236,232,240,0.7)");
    g.addColorStop(1, "rgba(214,222,240,0)");
    cg.fillStyle = g;
    cg.beginPath();
    cg.arc(x, y, r, 0, Math.PI * 2);
    cg.fill();
  }
  const cloudTex = new THREE.CanvasTexture(cloudCv);
  cloudTex.colorSpace = THREE.SRGBColorSpace;
  const clouds = new THREE.Group();
  for (let i = 0; i < 16; i++) {
    const cloud = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: cloudTex, fog: false, depthWrite: false, toneMapped: false, opacity: 0.55 + rand() * 0.35 })
    );
    const a = -Math.PI / 2 + (rand() - 0.5) * 2.6; // mostly ahead, down the valley
    const el = 0.03 + rand() * 0.12;
    cloud.position.set(Math.cos(a) * 2300, Math.sin(el) * 2300, Math.sin(a) * 2300);
    const w = 700 + rand() * 700;
    cloud.scale.set(w, w * (0.34 + rand() * 0.12), 1);
    clouds.add(cloud);
  }
  scene.add(clouds);
  await breathe();

  // Terrain: warm light on slopes facing the sun, cool blue in the shade
  const terrainGeo = new THREE.PlaneGeometry(340, RUN + 420, isSmall ? 90 : 150, isSmall ? 520 : 840);
  await breathe();
  terrainGeo.rotateX(-Math.PI / 2);
  terrainGeo.translate(0, 0, -RUN / 2);
  const pos = terrainGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    pos.setY(i, height(x, -pos.getZ(i)));
    if (i % 2000 === 0) await breathe();
  }
  terrainGeo.computeVertexNormals();
  await breathe();
  const colors = new Float32Array(pos.count * 3);
  const snow = new THREE.Color(0xfffaf5);
  const shade = new THREE.Color(0xa3bce3);
  const c = new THREE.Color();
  const normals = terrainGeo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    c.copy(shade).lerp(snow, Math.pow(normals.getY(i), 8));
    c.toArray(colors, i * 3);
    if (i % 4000 === 0) await breathe();
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
  // Sparkle: tiny ice crystals in the sunlit snow catch the light, and which ones shine changes as the camera moves
  terrainMat.onBeforeCompile = (s) => {
    s.vertexShader = "varying vec3 vWPos;\n" + s.vertexShader.replace("#include <begin_vertex>", WORLD_POS);
    s.fragmentShader =
      HASH +
      s.fragmentShader.replace(
        "#include <opaque_fragment>",
        `// Wind-packed snow: long soft ripples across the slope and finer grain, so open snow is never flat white
        float ripple = vnoise(vWPos * vec3(0.16, 0.5, 0.75)) * 0.65 + vnoise(vWPos * vec3(1.1, 2.0, 2.6)) * 0.35;
        outgoingLight *= 0.955 + 0.075 * ripple;
        float glintCell = hash13(floor(vWPos * 14.0));
        vec3 toCam = cameraPosition - vWPos;
        float twinkle = fract(glintCell * 57.3 + dot(normalize(toCam), vec3(9.1, 4.7, 6.3)));
        float glint = step(0.965, glintCell) * smoothstep(0.82, 1.0, twinkle) * (1.0 - smoothstep(6.0, 46.0, length(toCam)));
        outgoingLight += vec3(1.0, 0.96, 0.88) * glint * smoothstep(0.5, 0.9, vColor.r) * 2.2;
        #include <opaque_fragment>`
      );
  };
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  scene.add(terrain);

  await breathe();

  // Distant peaks: rock below, snow on top, faded into the haze like real distance
  const rock = new THREE.Color(0x6f86ad);
  const peakSnow = new THREE.Color(0xffffff);
  const peakMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, fog: false });
  const range = new THREE.Group();
  scene.add(range);
  const addPeak = (x, y, z, r, h, haze) => {
    const geo = new THREE.ConeGeometry(r, h, 6 + Math.floor(rand() * 4), 4);
    const p = geo.attributes.position;
    const pc = new Float32Array(p.count * 3);
    const line = 0.05 + rand() * 0.25; // snow line, as a share of the height
    const phase = rand() * 6;
    for (let k = 0; k < p.count; k++) {
      const v = p.getY(k) / h + 0.5;
      // Jagged ridges: the wobble depends only on the angle, so the seam of the cone stays closed
      const wobble = 1 + 0.14 * Math.sin(Math.atan2(p.getZ(k), p.getX(k)) * 3 + v * 5 + phase);
      p.setX(k, p.getX(k) * wobble);
      p.setZ(k, p.getZ(k) * wobble);
      c.copy(rock).lerp(peakSnow, THREE.MathUtils.smoothstep(v, line, line + 0.25)).lerp(HAZE, haze);
      c.toArray(pc, k * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(pc, 3));
    geo.computeVertexNormals();
    const peak = new THREE.Mesh(geo, peakMat);
    peak.position.set(x, y + h / 2 - 40, z);
    peak.rotation.y = rand() * Math.PI;
    range.add(peak);
  };
  // Along both sides of the valley
  for (let i = 0; i < 16; i++) {
    const r = 160 + rand() * 220;
    const d = (i / 16) * (RUN + 600) + 200;
    addPeak((i % 2 ? 1 : -1) * (420 + rand() * 300), -d * SLOPE - 60, -d - 300, r, r * (0.85 + rand() * 0.6), 0.35);
    await breathe();
  }
  // A big range straight ahead, at the far end of the valley
  for (let i = 0; i < 8; i++) {
    const r = 260 + rand() * 200;
    const d = RUN + 650 + rand() * 450;
    addPeak(-760 + i * 220 + rand() * 80, -d * SLOPE - 40, -d, r, r * (1.1 + rand() * 0.6), 0.5);
  }

  join(range);

  const lodgeD = END + 24;
  const lodgeX = pathX(lodgeD) + 13;
  // Chalets: a small village around the lodge and two huts on the way down. [d, distance from the run, size, turn]
  const chalets = [
    [END - 40, 30, 1, 0.3],
    [END + 4, -24, 0.9, -0.4],
    [END + 12, 42, 1.1, 0.8],
    [END + 50, -22, 1, 0.2],
    [END + 62, 32, 0.85, -0.6],
    [END + 84, -40, 1, 0.5],
    [520, 26, 0.9, 0.4],
    [930, -52, 0.95, -0.3],
  ].map(([d, o, s, r]) => ({ d, x: pathX(d) + o, s, r }));
  // Chairlift on the left of the run: towers keep their distance from the run, the cable runs straight between them
  const LIFT_OFF = -32;
  const TOWERS = 20;
  const towers = [];
  for (let i = 0; i <= TOWERS; i++) {
    const d = 1300 - (1150 * i) / TOWERS;
    const x = pathX(d) + LIFT_OFF;
    towers.push(new THREE.Vector3(x, height(x, d), -d));
  }
  // Snowman beside the run, just past the start gate
  const smD = START + 28;
  const smX = pathX(smD) + 17;
  const clear = (x, d, r) =>
    Math.hypot(x - smX, d - smD) > 6 * r &&
    Math.hypot(x - lodgeX, d - lodgeD) > 30 * r &&
    chalets.every((b) => Math.hypot(x - b.x, d - b.d) > 13 * b.s * r) &&
    !(d > 130 && d < 1320 && Math.abs(x - pathX(d) - LIFT_OFF) < 8 * r);

  await breathe();

  // Pines: two tiers of branches and a snow cap, each tree a slightly different green.
  // Each tier is hollowed like real fir branches, and snow lies on it above a ragged green fringe (tiers overlap, so the fringe is what shows).
  const TREES = isSmall ? 600 : 1100;
  const tier = (r, h, y) => {
    const geo = new THREE.ConeGeometry(r, h, 8, 3).translate(0, y, 0);
    const p = geo.attributes.position;
    const snowy = new Float32Array(p.count);
    for (let k = 0; k < p.count; k++) {
      const v = THREE.MathUtils.clamp((p.getY(k) - y + h / 2) / h, 0, 1); // 0 at the base, 1 at the tip
      const hollow = v < 1 ? Math.pow(1 - v, 1.45) / (1 - v) : 1;
      p.setX(k, p.getX(k) * hollow);
      p.setZ(k, p.getZ(k) * hollow);
      snowy[k] = v;
    }
    geo.setAttribute("snowy", new THREE.BufferAttribute(snowy, 1));
    geo.computeVertexNormals();
    return geo;
  };
  const lowGeo = tier(2.5, 5, 3);
  const highGeo = tier(1.8, 4, 5.6);
  const capGeo = new THREE.ConeGeometry(1.05, 2.2, 7).translate(0, 6.9, 0);
  const trunkGeo = new THREE.CylinderGeometry(0.3, 0.4, 1.4, 5).translate(0, 0.5, 0);
  const pine = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 });
  pine.onBeforeCompile = (s) => {
    s.vertexShader =
      "varying vec3 vWPos;\nattribute float snowy;\nvarying float vSnowy;\n" +
      s.vertexShader.replace("#include <begin_vertex>", WORLD_POS + "\nvSnowy = snowy;");
    s.fragmentShader =
      HASH +
      "varying float vSnowy;\n" +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float edge = vSnowy + (vnoise(vWPos * vec3(1.7, 3.2, 1.7)) - 0.5) * 0.3;
        float frost = max(smoothstep(0.2, 0.26, edge), smoothstep(0.68, 0.74, vnoise(vWPos * vec3(2.6, 4.0, 2.6))) * 0.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.94, 1.0), frost * 0.92);`
      );
  };
  const low = new THREE.InstancedMesh(lowGeo, pine, TREES);
  const high = new THREE.InstancedMesh(highGeo, pine, TREES);
  const caps = new THREE.InstancedMesh(capGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true }), TREES);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5b3d2e, flatShading: true }), TREES);
  const greens = [0x24574a, 0x2f6a52, 0x1f4a44, 0x3a7556, 0x2a5f58];
  const m = new THREE.Object3D();
  let planted = 0;
  for (let i = 0; i < TREES; i++) {
    const d = -120 + rand() * (RUN + 300);
    const side = rand() < 0.5 ? -1 : 1;
    const x = pathX(d) + side * (15 + Math.pow(rand(), 1.6) * 150);
    if (i % 50 === 0) await breathe();
    if (!clear(x, d, 1)) continue;
    m.position.set(x, height(x, d) - 0.3, -d);
    m.rotation.y = rand() * Math.PI;
    const s = 0.7 + rand();
    m.scale.set(s, s * (0.9 + rand() * 0.35), s);
    m.updateMatrix();
    c.setHex(greens[Math.floor(rand() * greens.length)]);
    for (const mesh of [low, high, caps, trunks]) mesh.setMatrixAt(planted, m.matrix);
    low.setColorAt(planted, c);
    high.setColorAt(planted, c.offsetHSL(0, 0, 0.04));
    planted++;
  }
  for (const mesh of [low, high, caps, trunks]) {
    mesh.count = planted;
    mesh.castShadow = true;
    scene.add(mesh);
  }

  await breathe();

  // Stars to catch: fixed spots down the run, some off the line so you have to steer
  const STARS = 40;
  const starD = [];
  const starO = [];
  const got = new Uint8Array(STARS);
  for (let i = 0; i < STARS; i++) {
    starD.push(START + 30 + (i / STARS) * (END - START - 60));
    starO.push(Math.round((rand() * 2 - 1) * 4) * 2.5);
  }
  const stars = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.9),
    new THREE.MeshStandardMaterial({ color: 0xffc83d, emissive: 0xff8a00, emissiveIntensity: 0.7, flatShading: true }),
    STARS
  );
  scene.add(stars);
  document.getElementById("starsTotal").textContent = STARS;

  // Checkpoint gates, one per page section.
  // forceSinglePass: a see-through two-sided material is otherwise drawn twice and set up again on every frame.
  const label = (text) => {
    const cv = document.createElement("canvas");
    cv.width = 512;
    cv.height = 128;
    const g = cv.getContext("2d");
    g.fillStyle = "#ff5a36";
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = "rgba(255,255,255,0.25)";
    g.fillRect(0, 0, 512, 10);
    g.fillRect(0, 118, 512, 10);
    g.fillStyle = "#fff";
    g.font = "800 64px 'Bricolage Grotesque', system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text.toUpperCase(), 256, 68);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };
  const poleGeo = new THREE.CylinderGeometry(0.18, 0.18, 7, 8).translate(0, 3.5, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x0d1b2a });
  const gates = stops.map((s, i) => {
    const gate = new THREE.Group();
    const left = new THREE.Mesh(poleGeo, poleMat);
    const right = left.clone();
    left.position.x = -7;
    right.position.x = 7;
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 3.2),
      new THREE.MeshBasicMaterial({ map: label(i === 0 ? "Start" : s.dataset.label), side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false, transparent: true })
    );
    banner.position.y = 5.6;
    gate.add(left, right);
    join(gate);
    gate.add(banner);
    gate.userData.banner = banner;
    casts(gate);
    scene.add(gate);
    return gate;
  });

  // Kickers: a snow ramp between every two checkpoints that throws the rider into a trick
  const KL = 8; // length
  const KW = 3.6; // half width
  const LIP = 1.9; // height of the lip
  const lift = (u) => LIP * (u / KL) ** 2;
  const kv = [];
  const quad = (a, b, cc, dd) => kv.push(...a, ...b, ...cc, ...a, ...cc, ...dd);
  const P = (u, w, top) => [w, -u * SLOPE + (top ? lift(u) : -0.6), -u]; // local -z = downhill
  for (let i = 0; i < 8; i++) {
    const u0 = (i / 8) * KL;
    const u1 = ((i + 1) / 8) * KL;
    quad(P(u0, -KW, 1), P(u0, KW, 1), P(u1, KW, 1), P(u1, -KW, 1));
    quad(P(u0, -KW, 0), P(u0, -KW, 1), P(u1, -KW, 1), P(u1, -KW, 0));
    quad(P(u0, KW, 1), P(u0, KW, 0), P(u1, KW, 0), P(u1, KW, 1));
  }
  quad(P(KL, -KW, 1), P(KL, KW, 1), P(KL, KW, 0), P(KL, -KW, 0));
  const kickGeo = new THREE.BufferGeometry();
  kickGeo.setAttribute("position", new THREE.Float32BufferAttribute(kv, 3));
  kickGeo.computeVertexNormals();
  const kickMat = new THREE.MeshStandardMaterial({ color: 0xf2f6ff, flatShading: true, roughness: 0.85 });
  const lipGeo = new THREE.BoxGeometry(KW * 2 + 0.1, 0.14, 0.3).translate(0, -KL * SLOPE + LIP, -KL);
  const lipMat = new THREE.MeshStandardMaterial({ color: ACCENT });
  const kicks = stops.slice(1).map(() => {
    const k = new THREE.Group();
    const ramp = new THREE.Mesh(kickGeo, kickMat);
    ramp.receiveShadow = true;
    k.add(ramp, new THREE.Mesh(lipGeo, lipMat));
    casts(k);
    scene.add(k);
    return { d: -1, mesh: k };
  });

  // Rails: a metal bar on posts, a quarter of the way between checkpoints. The rider hops on and slides it.
  const RL = 11; // length
  const RH = 0.95; // height of the bar above the snow
  const railGeo = new THREE.CylinderGeometry(0.1, 0.1, RL * Math.hypot(1, SLOPE), 10)
    .rotateX(Math.PI / 2 - Math.atan(SLOPE))
    .translate(0, -(RL / 2) * SLOPE + RH - 0.1, -RL / 2);
  const railMat = new THREE.MeshStandardMaterial({ color: 0xd9e2ec, metalness: 0.45, roughness: 0.25 });
  const postGeo = new THREE.CylinderGeometry(0.07, 0.09, RH + 0.5, 6);
  const railEndGeo = new THREE.BoxGeometry(0.5, 0.06, 0.5);
  const rails = stops.slice(1).map((_, i) => {
    const r = new THREE.Group();
    r.add(new THREE.Mesh(railGeo, railMat));
    for (const u of [0.6, RL / 2, RL - 0.6]) {
      const post = new THREE.Mesh(postGeo, i % 2 ? lipMat : poleMat);
      post.position.set(0, -u * SLOPE + (RH - 0.5) / 2 - 0.2, -u);
      const foot = new THREE.Mesh(railEndGeo, poleMat);
      foot.position.set(0, -u * SLOPE - 0.05, -u);
      r.add(post, foot);
    }
    join(r);
    scene.add(r);
    return { d: -1, ridden: 0, mesh: r, name: i % 2 ? "Boardslide" : "50-50", turn: i % 2 ? Math.PI / 2 : 0 };
  });

  // Orange marker poles along both edges of the run
  const POLES = Math.floor((END - START) / 26) * 2;
  const markers = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.09, 0.09, 2.4, 5).translate(0, 1.2, 0),
    new THREE.MeshStandardMaterial({ color: 0xff7a1a }),
    POLES
  );
  const markerTops = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.1, 0.1, 0.5, 5).translate(0, 2.25, 0),
    new THREE.MeshStandardMaterial({ color: 0x0d1b2a }),
    POLES
  );
  m.rotation.set(0, 0, 0);
  m.scale.setScalar(1);
  for (let i = 0; i < POLES; i++) {
    const d = START + 13 + Math.floor(i / 2) * 26;
    const x = pathX(d) + (i % 2 ? 12.5 : -12.5);
    m.position.set(x, height(x, d) - 0.1, -d);
    m.updateMatrix();
    markers.setMatrixAt(i, m.matrix);
    markerTops.setMatrixAt(i, m.matrix);
  }
  markers.castShadow = markerTops.castShadow = true;
  scene.add(markers, markerTops);

  await breathe();

  // Rocks poking out of the snow, each with a snow cap
  const ROCKS = isSmall ? 50 : 90;
  const rocks = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: 0x7c8696, flatShading: true, roughness: 1 }),
    ROCKS
  );
  const rockCaps = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true }),
    ROCKS
  );
  let placed = 0;
  for (let i = 0; i < ROCKS; i++) {
    const d = rand() * RUN;
    const x = pathX(d) + (rand() < 0.5 ? -1 : 1) * (15 + rand() * 70);
    const s = 0.6 + rand() * 1.6;
    if (!clear(x, d, 0.8)) continue;
    const y = height(x, d);
    m.rotation.set(rand(), rand() * 6, rand() * 0.4);
    m.position.set(x, y - s * 0.25, -d);
    m.scale.set(s * 1.4, s * 0.8, s);
    m.updateMatrix();
    rocks.setMatrixAt(placed, m.matrix);
    m.rotation.set(0, m.rotation.y, 0);
    m.position.y = y + s * 0.2;
    m.scale.set(s * 1.35, s * 0.42, s * 1.0);
    m.updateMatrix();
    rockCaps.setMatrixAt(placed, m.matrix);
    placed++;
  }
  rocks.count = rockCaps.count = placed;
  rocks.castShadow = rockCaps.castShadow = true;
  scene.add(rocks, rockCaps);

  await breathe();

  // Lodge at the bottom of the run, with warm windows and a chimney
  const lodge = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a3b, flatShading: true });
  const walls = new THREE.Mesh(new THREE.BoxGeometry(12, 6, 9), wood);
  walls.position.y = 3;
  const roof = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 9, 5, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.8),
    new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true })
  );
  roof.position.y = 8.4;
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffc46b, toneMapped: false });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(6, 2.2), glowMat);
  glow.position.set(0, 3.2, 4.55);
  const side = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.8), glowMat);
  side.position.set(6.05, 3.4, 0);
  side.rotation.y = Math.PI / 2;
  const stone = new THREE.MeshStandardMaterial({ color: 0x6b6f7a, flatShading: true });
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3, 1.2), stone);
  chimney.position.set(-2.5, 9.5, -1);
  lodge.add(walls, roof, glow, side, chimney);
  lodge.position.set(lodgeX, height(lodgeX, lodgeD) - 0.5, -lodgeD);
  lodge.rotation.y = -0.6;
  scenery.add(lodge);
  lodge.updateMatrixWorld();
  const smokeFrom = [lodge.localToWorld(new THREE.Vector3(-2.5, 11.2, -1))];

  // Chalets: log walls on a stone base, a snowy gable roof, lit windows and a smoking chimney
  const chaletWalls = [0x8a5a3b, 0x9b6b48, 0x7a4b31, 0xa0704c].map((col) => new THREE.MeshStandardMaterial({ color: col, flatShading: true }));
  const R = 4.75;
  const gable = new THREE.CylinderGeometry(R, R, 10.4, 3, 1).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.8, 1);
  const roofSnow = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true });
  const roofWood = new THREE.MeshStandardMaterial({ color: 0x3d2a20, flatShading: true });
  const wallGeo = new THREE.BoxGeometry(9, 5, 7).translate(0, 2.5, 0);
  const baseGeo = new THREE.BoxGeometry(9.4, 7, 7.4).translate(0, -3.4, 0);
  const winGeo = new THREE.PlaneGeometry(1.5, 1.4);
  const chimGeo = new THREE.BoxGeometry(0.9, 2.8, 0.9);
  chalets.forEach((b, i) => {
    const h = new THREE.Group();
    h.add(new THREE.Mesh(wallGeo, chaletWalls[i % chaletWalls.length]), new THREE.Mesh(baseGeo, stone));
    const top = new THREE.Mesh(gable, roofSnow);
    top.position.y = 5 + 0.4 * R;
    const under = new THREE.Mesh(gable, roofWood);
    under.position.y = top.position.y - 0.3;
    under.scale.set(1.02, 1, 1.03);
    const chim = new THREE.Mesh(chimGeo, stone);
    chim.position.set(2.6, 8.6, -1.2);
    h.add(top, under, chim);
    for (const [x, y, z, ry] of [[-2.3, 2.6, 3.51, 0], [2.3, 2.6, 3.51, 0], [4.51, 2.6, 0, Math.PI / 2], [0, 6.2, 3.3, 0]]) {
      const w = new THREE.Mesh(winGeo, glowMat);
      w.position.set(x, y, z);
      w.rotation.y = ry;
      h.add(w);
    }
    // Sit the floor on the uphill corner; the stone base fills the gap down the slope
    let floor = -Infinity;
    for (const [cx, cz] of [[-4.7, -3.7], [4.7, -3.7], [-4.7, 3.7], [4.7, 3.7]]) {
      const wx = b.x + (cx * Math.cos(b.r) + cz * Math.sin(b.r)) * b.s;
      const wd = b.d + (cx * Math.sin(b.r) - cz * Math.cos(b.r)) * b.s;
      floor = Math.max(floor, height(wx, wd));
    }
    h.position.set(b.x, floor - 0.2, -b.d);
    h.rotation.y = b.r;
    h.scale.setScalar(b.s);
    scenery.add(h);
    h.updateMatrixWorld();
    smokeFrom.push(h.localToWorld(new THREE.Vector3(2.6, 10.2, -1.2)));
  });

  const mat = (color) => new THREE.MeshStandardMaterial({ color, flatShading: true });
  const dark = mat(0x0d1b2a);

  // A snowman waving riders off at the start
  const snowman = new THREE.Group();
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xfbfdff, flatShading: true, roughness: 0.9 });
  for (const [r, y] of [[1.5, 1.1], [1.1, 3.1], [0.75, 4.6]]) {
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), snowMat);
    ball.position.y = y;
    snowman.add(ball);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.7, 6).rotateZ(-Math.PI / 2), mat(0xff7a1a));
  nose.position.set(1.0, 4.6, 0);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.17, 6, 16).rotateX(Math.PI / 2), mat(ACCENT));
  scarf.position.y = 3.95;
  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.1, 14), dark);
  hatBrim.position.y = 5.25;
  const hatTop = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.85, 14), dark);
  hatTop.position.y = 5.7;
  snowman.add(nose, scarf, hatBrim, hatTop);
  const stickGeo = new THREE.CylinderGeometry(0.05, 0.07, 1.8, 5);
  for (const sd of [-1, 1]) {
    const arm = new THREE.Mesh(stickGeo, mat(0x5b3d2e));
    arm.position.set(0, 3.4, sd * 1.6);
    arm.rotation.x = 0.9; // same tilt on both sides: one arm ends up raised to wave, the other hangs down
    snowman.add(arm);
  }
  for (const [y, z] of [[4.85, -0.28], [4.85, 0.28], [3.4, 0], [2.95, 0]]) {
    const coal = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 4), dark);
    coal.position.set(Math.sqrt(Math.max(0, (y > 4 ? 0.75 : 1.1) ** 2 - (y - (y > 4 ? 4.6 : 3.1)) ** 2 - z * z)) - 0.02, y, z);
    snowman.add(coal);
  }
  snowman.position.set(smX, height(smX, smD) - 0.3, -smD);
  snowman.rotation.y = -2.1; // facing up the hill and toward the run
  scenery.add(snowman);

  await breathe();

  // Chairlift: towers, two cables and chairs gliding up one side and down the other
  const liftMat = new THREE.MeshStandardMaterial({ color: 0x4a5568, flatShading: true, metalness: 0.3, roughness: 0.6 });
  const TOWER_H = 11;
  const towerGeo = new THREE.CylinderGeometry(0.3, 0.45, TOWER_H, 6).translate(0, TOWER_H / 2, 0);
  const armGeo = new THREE.BoxGeometry(6.4, 0.35, 0.35).translate(0, TOWER_H, 0);
  const across = [];
  const tops = [[], []];
  towers.forEach((tw, i) => {
    const next = towers[Math.min(i + 1, TOWERS)];
    const prev = towers[Math.max(i - 1, 0)];
    const dir = next.clone().sub(prev).setY(0).normalize();
    const ac = new THREE.Vector3(dir.z, 0, -dir.x);
    across.push(ac);
    const g = new THREE.Group();
    g.add(new THREE.Mesh(towerGeo, liftMat), new THREE.Mesh(armGeo, liftMat));
    g.position.copy(tw);
    g.rotation.y = Math.atan2(-ac.z, ac.x); // arm across the lift
    scenery.add(g);
    for (const s of [0, 1]) tops[s].push(tw.clone().addScaledVector(ac, s ? 2.9 : -2.9).setY(tw.y + TOWER_H - 0.1));
  });
  const cableMat = new THREE.LineBasicMaterial({ color: 0x2b2f36 });
  for (const line of tops) scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(line), cableMat));
  // Stations at both ends
  for (const i of [0, TOWERS]) {
    const st = new THREE.Group();
    const house = new THREE.Mesh(new THREE.BoxGeometry(9, 5, 7).translate(0, 2.5, 0), new THREE.MeshStandardMaterial({ color: 0x34495e, flatShading: true }));
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(2.9, 2.9, 0.4, 20).translate(0, TOWER_H - 0.1, 0), liftMat);
    const roofSt = new THREE.Mesh(new THREE.BoxGeometry(10, 0.6, 8).translate(0, 5.3, 0), roofSnow);
    st.add(house, wheel, roofSt);
    st.position.copy(towers[i]).setY(towers[i].y - 0.3);
    st.rotation.y = Math.atan2(-across[i].z, across[i].x);
    scenery.add(st);
  }
  await breathe();
  join(scenery);
  const segLen = [];
  let liftLen = 0;
  for (let i = 0; i < TOWERS; i++) {
    segLen.push(tops[0][i].distanceTo(tops[0][i + 1]));
    liftLen += segLen[i];
  }
  const CHAIRS = 44;
  const hangGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 4).translate(0, -1.3, 0);
  const seatGeo = new THREE.BoxGeometry(0.9, 0.22, 2.2).translate(0, -2.6, 0);
  const backGeo = new THREE.BoxGeometry(0.14, 1, 2.2).translate(-0.42, -2.1, 0);
  const chairMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, flatShading: true });
  const chairParts = [hangGeo, seatGeo, backGeo].map((geo) => {
    const mesh = new THREE.InstancedMesh(geo, chairMat, CHAIRS);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  });
  // Skiers riding up: about two chairs in three carry someone, each in their own jacket and hat
  const seated = [
    [new THREE.CapsuleGeometry(0.32, 0.55, 3, 8).translate(-0.12, -1.95, 0.45), null],
    [new THREE.SphereGeometry(0.26, 10, 8).translate(-0.12, -1.25, 0.45), new THREE.MeshStandardMaterial({ color: 0xf1c8a6, flatShading: true })],
    [new THREE.SphereGeometry(0.29, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(-0.12, -1.18, 0.45), null],
    [new THREE.BoxGeometry(0.9, 0.24, 0.5).translate(0.32, -2.42, 0.45), new THREE.MeshStandardMaterial({ color: 0x1d2b3a, flatShading: true })],
    [new THREE.BoxGeometry(0.26, 0.95, 0.5).translate(0.72, -2.95, 0.45), new THREE.MeshStandardMaterial({ color: 0x1d2b3a, flatShading: true })],
  ].map(([geo, material]) => {
    const mesh = new THREE.InstancedMesh(geo, material || new THREE.MeshStandardMaterial({ flatShading: true }), CHAIRS);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  });
  const coats = [0xe63946, 0x2a9d8f, 0xf4a261, 0x457b9d, 0x9b5de5, 0xffd166, 0x06d6a0, 0xef476f];
  const riding = [];
  for (let i = 0; i < CHAIRS; i++) {
    riding.push(rand() < 0.66);
    seated[0].setColorAt(i, c.setHex(coats[i % coats.length]));
    seated[2].setColorAt(i, c.setHex(coats[(i * 3 + 2) % coats.length]));
  }
  const nobody = new THREE.Matrix4().makeScale(0, 0, 0);
  const chairAt = (s) => {
    // s in [0, 2): up the left cable, then back down the right one
    const sideIdx = s < 1 ? 0 : 1;
    let L = (s < 1 ? s : 2 - s) * liftLen;
    let i = 0;
    while (i < TOWERS - 1 && L > segLen[i]) L -= segLen[i++];
    const a = tops[sideIdx][i];
    const b = tops[sideIdx][i + 1];
    m.position.lerpVectors(a, b, Math.min(1, L / segLen[i]));
    const dir = sideIdx ? -1 : 1; // seats face the way they travel (local +x)
    m.rotation.set(0, Math.atan2(-(b.z - a.z) * dir, (b.x - a.x) * dir), 0);
    m.scale.setScalar(1);
    m.updateMatrix();
  };
  const moveChairs = (time) => {
    for (let i = 0; i < CHAIRS; i++) {
      chairAt((((i / CHAIRS) * 2 + time * (2.5 / liftLen)) % 2 + 2) % 2);
      for (const mesh of chairParts) mesh.setMatrixAt(i, m.matrix);
      for (const mesh of seated) mesh.setMatrixAt(i, riding[i] ? m.matrix : nobody);
    }
    for (const mesh of [...chairParts, ...seated]) mesh.instanceMatrix.needsUpdate = true;
  };
  moveChairs(0);

  await breathe();

  // Rider: feet on the board; the middle group spins and flips for tricks
  const skin = mat(0xf1c8a6);
  const pants = mat(0x1d2b3a);
  const white = mat(0xffffff);
  const lens = new THREE.MeshStandardMaterial({ color: 0xffb02e, metalness: 0.6, roughness: 0.2 });
  const boardGeo = new THREE.CapsuleGeometry(0.36, 2.2, 2, 8).rotateX(Math.PI / 2).scale(1, 0.3, 1);
  const legGeo = new THREE.CylinderGeometry(0.17, 0.17, 1.1, 8);
  const limbGeo = new THREE.CapsuleGeometry(0.13, 0.8, 4, 6);
  const glove = new THREE.SphereGeometry(0.14, 8, 6);
  // A snowboarder standing sideways on the board (facing +x). "upper" is everything above the knees, so the rider can crouch.
  const makeRider = ({ board, jacket, stripe, hat, pack }) => {
    const rider = new THREE.Group();
    const spinner = new THREE.Group();
    const body = new THREE.Group();
    const upper = new THREE.Group();
    spinner.position.y = 1.3;
    body.position.y = -1.3;
    body.add(upper);
    spinner.add(body);
    rider.add(spinner);
    const add = (geo, material, x, y, z, parent = upper) => {
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    const deck = mat(board);
    add(boardGeo, deck, 0, 0.08, 0, body);
    add(new THREE.BoxGeometry(0.16, 0.02, 2.1), white, 0, 0.19, 0, body); // stripe on the board
    for (const z of [-0.45, 0.45]) {
      add(new THREE.BoxGeometry(0.6, 0.16, 0.32), dark, 0, 0.27, z, body); // binding
      add(new THREE.BoxGeometry(0.08, 0.44, 0.32), dark, -0.3, 0.45, z, body); // highback, heel side
    }
    add(legGeo, pants, 0, 0.7, -0.45, body).rotation.x = -0.25;
    add(legGeo, pants, 0, 0.7, 0.45, body).rotation.x = 0.25;
    const coat = mat(jacket);
    add(new THREE.CapsuleGeometry(0.4, 0.7, 4, 8), coat, 0, 1.65, 0);
    add(new THREE.CylinderGeometry(0.415, 0.415, 0.12, 14), mat(stripe), 0, 1.55, 0); // jacket stripe
    add(new THREE.BoxGeometry(0.28, 0.72, 0.56), mat(pack), -0.5, 1.72, 0); // backpack
    add(new THREE.CylinderGeometry(0.2, 0.25, 0.22, 10), deck, 0, 2.16, 0); // neck gaiter
    const [armL, armR] = [-1, 1].map((sd) => {
      const arm = new THREE.Group();
      arm.position.set(0, 1.85, sd * 0.75);
      arm.rotation.x = sd * 1.2;
      add(limbGeo, coat, 0, 0, 0, arm);
      add(glove, dark, 0, 0.58, 0, arm);
      upper.add(arm);
      join(arm);
      return arm;
    });
    add(new THREE.SphereGeometry(0.3, 12, 10), skin, 0, 2.45, 0);
    add(new THREE.SphereGeometry(0.34, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(hat), 0, 2.5, 0);
    add(new THREE.SphereGeometry(0.11, 8, 6), white, 0, 2.86, 0);
    add(new THREE.BoxGeometry(0.14, 0.16, 0.5), lens, 0.27, 2.47, 0); // goggles
    add(new THREE.TorusGeometry(0.315, 0.045, 6, 18).rotateX(Math.PI / 2), dark, 0, 2.47, 0); // goggle strap
    join(body, [upper]);
    join(upper, [armL, armR]);
    return { rider, spinner, body, upper, armL, armR };
  };
  const { rider, spinner, body, upper, armL, armR } = makeRider({ board: ACCENT, jacket: 0x2a9d8f, stripe: 0xffd166, hat: 0xffd166, pack: 0x264653 });
  // Soft round shadow, used when real shadows are off
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.4, 20).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x3b5470, transparent: true, opacity: 0.25, depthWrite: false })
  );
  shadow.visible = !sun.castShadow;
  rider.scale.setScalar(1.35);
  scene.add(rider, shadow);

  // Other riders carving S-turns down both edges of the run, outside the gates, so the mountain feels alive
  await breathe();
  const others = (isSmall || reduceMotion ? [] : [
    { board: 0x3a86ff, jacket: 0xe63946, stripe: 0xffffff, hat: 0x1d3557, pack: 0x1d3557 },
    { board: 0xffd166, jacket: 0x6a4c93, stripe: 0xffd166, hat: 0xef476f, pack: 0x2b2d42 },
    { board: 0x06d6a0, jacket: 0xf4a261, stripe: 0x264653, hat: 0x264653, pack: 0x264653 },
    { board: 0xef476f, jacket: 0x1d3557, stripe: 0x48cae4, hat: 0xe63946, pack: 0x3d405b },
  ]).map((look, i) => {
    const r = makeRider(look);
    r.rider.scale.setScalar(1.3);
    scene.add(r.rider);
    return { ...r, lane: i % 2 ? 9.6 : -9.6, d0: (i / 4) * (END - START), speed: 13 + i * 1.6, phase: i * 1.9 };
  });
  const moveOthers = (time) => {
    for (const o of others) {
      const d = START + ((o.d0 + time * o.speed) % (END - START));
      const turn = time * 1.3 + o.phase;
      point(d, o.rider.position, o.lane + Math.sin(turn) * 1.3);
      point(d + 3, ahead, o.lane + Math.sin(turn + 0.25) * 1.3);
      o.rider.lookAt(ahead.x, o.rider.position.y, ahead.z);
      o.rider.rotateZ(Math.sin(turn) * 0.32); // lean into each turn, toward its centre
      o.rider.rotateX(Math.atan(SLOPE) * 0.9);
      o.armL.rotation.z = o.armR.rotation.z = Math.cos(turn) * 0.35;
    }
  };

  await breathe();

  // Carved track left in the snow behind the board
  const TRAIL = 160;
  const trailPts = [];
  const trailPos = new Float32Array(TRAIL * 2 * 3);
  const trailIdx = [];
  for (let i = 0; i < TRAIL - 1; i++) {
    const a = i * 2;
    trailIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setIndex(trailIdx);
  trailGeo.setDrawRange(0, 0);
  const trail = new THREE.Mesh(
    trailGeo,
    new THREE.MeshBasicMaterial({ color: 0xb9cbe6, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true })
  );
  trail.frustumCulled = false;
  scene.add(trail);
  const updateTrail = () => {
    for (let i = 0; i < trailPts.length; i++) {
      const p = trailPts[i];
      const n = trailPts[Math.min(i + 1, trailPts.length - 1)];
      const q = trailPts[Math.max(i - 1, 0)];
      let dx = n.x - q.x;
      let dz = n.z - q.z;
      const len = Math.hypot(dx, dz) || 1;
      const w = 0.32 * (i / trailPts.length); // narrows to nothing at the far end
      dx = (-dz / len) * w;
      dz = ((n.x - q.x) / len) * w;
      trailPos.set([p.x + dx, p.y, p.z + dz, p.x - dx, p.y, p.z - dz], i * 6);
    }
    trailGeo.attributes.position.needsUpdate = true;
    trailGeo.setDrawRange(0, Math.max(0, trailPts.length - 1) * 6);
  };

  // Falling snow, kept in a box around the camera
  const FLAKES = reduceMotion ? 0 : isSmall ? 900 : 1800;
  const flakePos = new Float32Array(FLAKES * 3);
  for (let i = 0; i < FLAKES; i++) {
    let x, z;
    do {
      x = (rand() - 0.5) * 120;
      z = (rand() - 0.5) * 120;
    } while (x * x + z * z < 64); // no flakes right in front of the lens
    flakePos[i * 3] = x;
    flakePos[i * 3 + 1] = (rand() - 0.5) * 60;
    flakePos[i * 3 + 2] = z;
  }
  const dot = document.createElement("canvas");
  dot.width = dot.height = 32;
  const dg = dot.getContext("2d");
  const grad = dg.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  dg.fillStyle = grad;
  dg.fillRect(0, 0, 32, 32);
  const dotTex = new THREE.CanvasTexture(dot);
  const flakeGeo = new THREE.BufferGeometry();
  flakeGeo.setAttribute("position", new THREE.BufferAttribute(flakePos, 3));
  const flakes = new THREE.Points(
    flakeGeo,
    new THREE.PointsMaterial({ map: dotTex, size: 0.5, transparent: true, depthWrite: false })
  );
  scene.add(flakes);
  // Warm halo around every star still on the slope
  const glowPos = new Float32Array(STARS * 3);
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute("position", new THREE.BufferAttribute(glowPos, 3));
  const glows = new THREE.Points(
    glowGeo,
    new THREE.PointsMaterial({ map: dotTex, color: 0xffb02e, size: 5, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  glows.frustumCulled = false;
  scene.add(glows);

  // Chimney smoke: soft puffs that rise, drift with the wind and fade
  const PUFFS = 22;
  const SMOKE_LIFE = 5;
  const smokeN = smokeFrom.length * PUFFS;
  const smokePos = new Float32Array(smokeN * 3);
  const smokeCol = new Float32Array(smokeN * 4).fill(0.6);
  const smokeAge = Float32Array.from({ length: smokeN }, (_, i) => ((i % PUFFS) / PUFFS) * SMOKE_LIFE);
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute("position", new THREE.BufferAttribute(smokePos, 3));
  smokeGeo.setAttribute("color", new THREE.BufferAttribute(smokeCol, 4));
  const smoke = new THREE.Points(
    smokeGeo,
    new THREE.PointsMaterial({ map: dotTex, size: 2.8, vertexColors: true, transparent: true, depthWrite: false })
  );
  smoke.frustumCulled = false;
  scene.add(smoke);
  const moveSmoke = (dt) => {
    for (let i = 0; i < smokeN; i++) {
      const a = (smokeAge[i] = (smokeAge[i] + dt) % SMOKE_LIFE);
      const f = a / SMOKE_LIFE;
      const src = smokeFrom[Math.floor(i / PUFFS)];
      smokePos[i * 3] = src.x + f * 6 + Math.sin(i * 1.7 + a) * 0.5 * f;
      smokePos[i * 3 + 1] = src.y + f * 8;
      smokePos[i * 3 + 2] = src.z + Math.sin(i * 2.3) * 0.9 * f;
      smokeCol[i * 4 + 3] = (1 - f) * Math.min(1, f * 6) * 0.55;
    }
    smokeGeo.attributes.position.needsUpdate = true;
    smokeGeo.attributes.color.needsUpdate = true;
  };
  moveSmoke(0);

  // Snow spray kicked up by the board, and a burst on every landing
  const SPRAY = reduceMotion ? 0 : 260;
  const sprayPos = new Float32Array(SPRAY * 3).fill(-1e4);
  const sprayVel = new Float32Array(SPRAY * 3);
  const sprayLife = new Float32Array(SPRAY);
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute("position", new THREE.BufferAttribute(sprayPos, 3));
  const spray = new THREE.Points(sprayGeo, new THREE.PointsMaterial({ map: dotTex, size: 0.7, transparent: true, depthWrite: false }));
  spray.frustumCulled = false;
  scene.add(spray);
  let nextSpray = 0;
  const puff = (x, y, z, vx, vy, vz, life) => {
    if (!SPRAY) return;
    const i = nextSpray++ % SPRAY;
    sprayPos.set([x, y, z], i * 3);
    sprayVel.set([vx, vy, vz], i * 3);
    sprayLife[i] = life;
  };

  // Steering: arrow keys / A-D on a keyboard, sideways swipe on a phone
  let input = 0;
  let steer = 0;
  let off = 0;
  const shortcut = (e) => e.ctrlKey || e.metaKey || e.altKey; // Ctrl+A, Alt+Left and friends belong to the browser
  const keyDir = { ArrowLeft: -1, ArrowRight: 1, a: -1, d: 1, A: -1, D: 1 };
  addEventListener("keydown", (e) => {
    if (!keyDir[e.key] || shortcut(e) || e.target.closest?.("input, textarea")) return;
    input = keyDir[e.key];
    e.preventDefault();
  });
  addEventListener("keyup", (e) => {
    if (keyDir[e.key] === input) input = 0;
  });
  let touchX = 0;
  addEventListener("touchstart", (e) => (touchX = e.touches[0].clientX), { passive: true });
  addEventListener(
    "touchmove",
    (e) => {
      const x = e.touches[0].clientX;
      steer += (x - touchX) * 0.06;
      touchX = x;
    },
    { passive: true }
  );
  // Jump: Space or W, or a tap / click on the snow (not on a card or a link)
  let jumpAsked = false;
  addEventListener("keydown", (e) => {
    if (e.repeat || shortcut(e) || !(e.key === " " || e.key === "w" || e.key === "W")) return;
    if (e.target.closest?.("a, button, input, textarea, select")) return;
    jumpAsked = true;
    e.preventDefault();
  });
  addEventListener("click", (e) => {
    if (!e.target.closest?.("a, button, .card, .topbar, .hud")) jumpAsked = true;
  });

  let score = 0;
  let tricks = 0;
  const scoreEl = document.getElementById("stars");
  const scoreBox = scoreEl.parentElement;
  const haul = document.getElementById("haul");
  const trickEl = document.getElementById("trick");
  const showHaul = () => {
    haul.hidden = false;
    const s = score === STARS ? `Perfect run: all ${STARS} stars caught` : `Your run: ${score} of ${STARS} stars caught`;
    haul.textContent = s + (tricks ? `, ${tricks} trick${tricks > 1 ? "s" : ""} landed` : "") + (score === STARS ? "!" : ".");
  };
  const catchStar = () => {
    score++;
    scoreEl.textContent = score;
    scoreBox.classList.remove("pop");
    void scoreBox.offsetWidth; // restart the pop animation
    scoreBox.classList.add("pop");
    showHaul();
  };
  const showTrick = (name) => {
    trickEl.textContent = name;
    trickEl.style.setProperty("--shift", `${shiftAt(t)}px`);
    trickEl.classList.remove("show");
    void trickEl.offsetWidth;
    trickEl.classList.add("show");
  };

  // Air time and tricks. Kickers throw big tricks, a jump on flat snow a small one.
  const GRAVITY = 26;
  const BIG = reduceMotion
    ? [{ name: "Straight air" }]
    : [
        { name: "Backflip", flip: -1 },
        { name: "Backside 360", spin: 1 },
        { name: "Method grab", grab: 1 },
        { name: "Cork 720", spin: 2, cork: 1 },
        { name: "Frontflip", flip: 1 },
        { name: "Indy 360", spin: -1, grab: 1 },
      ];
  const SMALL = reduceMotion ? [{ name: "Ollie" }] : [{ name: "Ollie" }, { name: "Nose grab", grab: 1 }, { name: "Shifty", shifty: 1 }];
  let air = 0;
  let vy = 0;
  let airborne = false;
  let airT = 0;
  let airDur = 1;
  let trick = null;
  let bigN = 0;
  let smallN = 0;
  let grinding = null;
  let slide = 0;
  let squash = 0;
  // big: a kicker trick, false: a small jump trick, null: a plain hop or drop with no trick
  const launch = (v, from, big) => {
    airborne = true;
    air = from;
    vy = v;
    airT = 0;
    airDur = (v + Math.sqrt(v * v + 2 * GRAVITY * from)) / GRAVITY;
    trick = big === null ? null : big ? BIG[bigN++ % BIG.length] : SMALL[smallN++ % SMALL.length];
  };

  // Scroll position -> distance down the run. Gates sit where their section is centered, kickers halfway between.
  let stopT = [];
  let stopShift = [];
  let stopLift = [];
  const distAt = (t) => START + t * (END - START);
  const placeGates = () => {
    stopT = stops.map((s) => THREE.MathUtils.clamp((s.offsetTop + s.offsetHeight / 2 - innerHeight / 2) / maxScroll(), 0, 1));
    // Pixels to slide the scene at each stop, so the rider and the gate sit beside the card and not behind it
    stopShift = stops.map((s) => {
      const c = s.querySelector(".card").getBoundingClientRect();
      if (c.width > innerWidth * 0.7) return 0;
      const free = c.left + c.right < innerWidth ? c.right + innerWidth - 100 : c.left; // 100: the altitude panel
      return (free - innerWidth) / 2;
    });
    // On phones the cards are as wide as the screen: move the scene up or down into the larger gap above or below the card
    stopLift = stops.map((s, i) => {
      const c = s.querySelector(".card").getBoundingClientRect();
      if (c.width <= innerWidth * 0.7) return 0;
      const top = c.top + scrollY - stopT[i] * maxScroll();
      const above = top - 60; // 60: the top bar
      const below = innerHeight - top - c.height;
      if (Math.max(above, below) < 100) return 0;
      return (above > below ? 60 + above / 2 : innerHeight - below / 2) - innerHeight / 2;
    });
    const gd = stopT.map((t) => distAt(t) + 10);
    gates.forEach((g, i) => {
      const d = gd[i];
      const x = pathX(d);
      g.position.set(x, height(x, d), -d);
      g.rotation.y = -Math.atan2(pathX(d + 1) - x, 1);
    });
    kicks.forEach((k, i) => {
      k.d = gd[i + 1] - gd[i] > 60 ? (gd[i] + gd[i + 1]) / 2 - KL / 2 : -1;
      k.mesh.visible = k.d >= 0;
      if (k.d < 0) return;
      const x = pathX(k.d);
      k.mesh.position.set(x, height(x, k.d), -k.d);
      k.mesh.rotation.y = -Math.atan2(pathX(k.d + 1) - x, 1);
    });
    rails.forEach((r, i) => {
      r.d = gd[i + 1] - gd[i] > 90 ? gd[i] + (gd[i + 1] - gd[i]) * 0.25 : -1;
      r.mesh.visible = r.d >= 0;
      if (r.d < 0) return;
      const x = pathX(r.d);
      r.mesh.position.set(x, height(x, r.d), -r.d);
      r.mesh.rotation.y = -Math.atan2(pathX(r.d + RL) - x, RL); // aim at the far end, so the bar follows the run
    });
  };

  const shiftAt = (t, by = stopShift) => {
    const i = stopT.findIndex((s) => s >= t);
    if (i <= 0) return by.at(i) ?? 0;
    return THREE.MathUtils.lerp(by[i - 1], by[i], THREE.MathUtils.smoothstep(t, stopT[i - 1], stopT[i]));
  };

  let quiet = 0; // seconds with nothing moving (reduced motion only)
  let width = 0;
  let tall = 0;
  const resize = () => {
    quiet = Math.min(quiet, 1.9);
    placeGates();
    // The canvas keeps its size while a phone hides its address bar, so scrolling does not rebuild the picture
    const { clientWidth, clientHeight } = renderer.domElement;
    const dpr = Math.min(devicePixelRatio, DPR[quality]);
    if (clientWidth === width && clientHeight === tall && dpr === renderer.getPixelRatio()) return;
    width = clientWidth;
    tall = clientHeight;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, tall, false);
    camera.aspect = width / tall;
    camera.fov = camera.aspect < 0.8 ? 68 : 55;
    camera.updateProjectionMatrix();
  };
  addEventListener("resize", resize);
  resize();
  new ResizeObserver(resize).observe(document.body); // late fonts move the cards

  // Too slow here? First drop the shadows, and remember that for the next visit; then draw fewer pixels.
  let probe = 0;
  let probeTime = 0;
  let slowRuns = 0;
  const stepDown = () => {
    quality++;
    sun.castShadow = false;
    shadow.visible = true;
    resize();
    try {
      localStorage.setItem("snow-lite", "1");
    } catch {}
  };

  const altEl = document.getElementById("alt");
  let shownAlt = -1;
  const point = (d, out, o = 0) => {
    const x = pathX(d) + o;
    return out.set(x, height(x, d), -d);
  };
  const here = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const camTarget = new THREE.Vector3();
  const look = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  let t = scrollY / maxScroll();
  let first = true;
  let prevD = distAt(t);
  let trailMax = prevD;
  const clock = new THREE.Clock();

  // Sound, off until the visitor turns it on: wind, the hiss of the board carving, a scrape on rails, a thud on landing.
  // All made from filtered noise, so there are no audio files to download.
  let sfx = null;
  const makeSfx = () => {
    const ctx = new AudioContext();
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const ch = noise.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const master = ctx.createGain();
    master.connect(ctx.destination);
    const loop = (type, freq, q) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(master);
      src.start();
      return { filter, gain };
    };
    const wind = loop("lowpass", 420, 0.7);
    const carveNoise = loop("bandpass", 1500, 0.8);
    const set = (param, v) => param.setTargetAtTime(v, ctx.currentTime, 0.08);
    return {
      ctx,
      on(yes) {
        set(master.gain, yes ? 1 : 0);
        if (yes) ctx.resume();
      },
      update(speed, carving, inAir, rail, time) {
        set(wind.gain.gain, 0.05 + Math.min(speed, 4) * 0.025 + Math.sin(time * 0.37) * 0.015);
        set(wind.filter.frequency, 380 + Math.min(speed, 4) * 120);
        set(carveNoise.gain.gain, inAir ? 0 : rail ? 0.09 : Math.min(0.16, speed * 0.05 + Math.abs(carving) * 0.006));
        set(carveNoise.filter.frequency, rail ? 3400 : 1300 + Math.abs(carving) * 60);
        set(carveNoise.filter.Q, rail ? 5 : 0.8);
      },
      land(strength) {
        const src = ctx.createBufferSource();
        src.buffer = noise;
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 260;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.25 + strength * 0.5, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        src.connect(filter).connect(gain).connect(master);
        src.start();
        src.stop(ctx.currentTime + 0.4);
      },
    };
  };
  const soundBtn = document.getElementById("sound");
  soundBtn.hidden = false;
  soundBtn.addEventListener("click", (e) => {
    if (e.detail) soundBtn.blur(); // after a mouse click, Space should jump, not switch the sound back off
    const on = soundBtn.getAttribute("aria-pressed") !== "true";
    sfx ||= makeSfx();
    sfx.on(on);
    soundBtn.setAttribute("aria-pressed", on);
    soundBtn.querySelector("span").textContent = on ? "Sound on" : "Sound off";
  });
  const ease = (p) => p * p * (3 - 2 * p);

  await breathe();
  // Shaders and first uploads, a few objects at a time while the canvas is still invisible
  const parts = scene.children.filter((o) => !o.isLight && o !== sun.target);
  const compiled = [];
  for (const o of parts) {
    compiled.push(renderer.compileAsync(o, camera, scene));
    await breathe();
  }
  await Promise.all(compiled);
  const shown = parts.map((o) => o.visible);
  for (const o of parts) o.visible = false;
  for (const o of parts) {
    o.visible = true;
    renderer.render(scene, camera);
    o.visible = false;
    await breathe();
  }
  parts.forEach((o, i) => (o.visible = shown[i]));
  let resting = false; // the rider stands still: no scrolling, steering or jump
  let odd = false;
  renderer.setAnimationLoop(() => {
    // Phones and slow computers draw every second frame while the rider rests, which halves the work and saves battery
    if (resting && quality > 0 && !jumpAsked && !input && (odd = !odd)) return;
    const raw = clock.getDelta();
    const dt = Math.min(raw, 0.05);
    // Every 90 frames: two slow runs in a row (under 40 frames a second) step the quality down
    if (quality < DPR.length - 1 && !(resting && quality > 0) && raw < 0.25 && !document.hidden) {
      probeTime += raw;
      if (++probe === 90) {
        slowRuns = probeTime / 90 > 1 / 40 ? slowRuns + 1 : 0;
        if (slowRuns === 2) {
          slowRuns = 0;
          stepDown();
        }
        probe = probeTime = 0;
      }
    }
    const target = Math.min(1, scrollY / maxScroll());
    // With reduced motion a still page needs no new frames: two seconds after the last change the drawing stops
    if (reduceMotion) {
      const moving = target !== t || input || jumpAsked || airborne || squash > 0 || Math.abs(steer - off) > 0.001;
      if (moving) quiet = 0;
      else if (quiet > 2) return;
      quiet += raw;
    }
    t = reduceMotion ? target : t + (target - t) * Math.min(1, dt * 3.5);
    const d = distAt(t);
    resting = Math.abs(target - t) < 0.0002 && !input && !airborne && Math.abs(steer - off) < 0.01;

    steer = THREE.MathUtils.clamp(steer + input * dt * 24, -11, 11);
    const carve = steer - off;
    off += carve * Math.min(1, dt * 6);
    const speed = Math.abs(target - t) * 60;

    // Ground under the board: the snow, a kicker's ramp or a rail. Passing a kicker's lip going down launches a big trick.
    let ground = 0;
    let rampSlope = 0;
    for (const k of kicks) {
      if (k.d < 0 || Math.abs(off) > KW) continue;
      const u = d - k.d;
      if (u >= 0 && u <= KL) {
        ground = lift(u);
        rampSlope = (2 * LIP * u) / (KL * KL);
      }
      if (!airborne && prevD < k.d + KL && d >= k.d + KL) launch(11, LIP, true);
    }
    // Rails: hop up just before the bar when lined up with it, then slide while the board is on top of it
    let onRail = null;
    for (const r of rails) {
      if (r.d < 0 || Math.abs(off) > 0.9) continue;
      const u = d - r.d;
      if (u >= 0 && u <= RL && air >= RH - (airborne ? 0.3 : 0.05)) {
        ground = RH;
        onRail = r;
        r.ridden = Math.max(r.ridden, u);
      }
      if (!airborne && prevD < r.d - 2 && d >= r.d - 2) {
        launch(7.6, ground, null);
        r.ridden = 0;
      }
    }
    if (jumpAsked && !airborne) launch(8.5, ground, false);
    jumpAsked = false;
    let p = 0;
    if (airborne) {
      airT += dt;
      vy -= GRAVITY * dt;
      air += vy * dt;
      p = Math.min(1, airT / airDur);
      if (air <= ground && vy < 0) {
        airborne = false;
        squash = Math.min(1, -vy / 14);
        sfx?.land(squash);
        if (trick && p > 0.85) {
          tricks++;
          showTrick(trick.name);
          showHaul();
        }
        for (let k = 0; k < (onRail ? 8 : 36); k++) {
          const a = Math.random() * Math.PI * 2;
          const s = 2 + Math.random() * 4;
          puff(here.x, here.y + ground + 0.2, here.z, Math.cos(a) * s, 1.5 + Math.random() * 3, Math.sin(a) * s, 0.8);
        }
        trick = null;
      }
    }
    // Off the end of a rail or the side of a ramp: drop down instead of snapping to the snow
    if (!airborne && air > ground + 0.05) launch(0, air, null);
    if (!airborne) air = ground;
    // Back on the snow after a rail: a trick only if most of the bar was ridden
    if (!airborne && grinding && grinding !== onRail && grinding.ridden > RL * 0.6) {
      tricks++;
      showTrick(grinding.name);
      showHaul();
    }
    grinding = airborne ? grinding : onRail;

    point(d, here, off);
    point(d + 3, ahead, off);
    rider.position.copy(here);
    rider.position.y += air;
    rider.lookAt(ahead.x, rider.position.y, ahead.z);
    // Lean into the turn: curvature of the path plus the player's own carve (less of it in the air or on a rail)
    const curve = pathX(d + 4) - 2 * pathX(d) + pathX(d - 4);
    rider.rotateZ(THREE.MathUtils.clamp(-curve * 0.9 - carve * 0.08, -0.6, 0.6) * (airborne || onRail ? 0.3 : 1));
    // Board follows the slope, and tips up on a ramp
    rider.rotateX(Math.atan(SLOPE - rampSlope) * 0.9);
    const e = ease(p);
    const tr = trick || {};
    const grab = (tr.grab || 0) * Math.sin(Math.PI * p);
    slide += ((onRail ? onRail.turn : 0) - slide) * Math.min(1, dt * 14);
    spinner.rotation.set(
      (tr.flip || 0) * Math.PI * 2 * e - grab * 0.35,
      (tr.spin || 0) * Math.PI * 2 * e + (tr.shifty || 0) * Math.sin(Math.PI * p) * 1.2 + slide,
      (tr.cork || 0) * Math.sin(Math.PI * p) * 0.9
    );
    // Body: knees soak up each landing, a crouch on the ramp, arms up for balance in the air and out on a rail
    squash = Math.max(0, squash - dt * 3.5);
    const crouch = Math.max(squash, rampSlope > 0 ? 0.45 : 0, grab * 0.6, onRail ? 0.3 : 0);
    upper.position.y = -crouch * 0.38;
    upper.rotation.z = -crouch * 0.12;
    const balance = airborne ? Math.sin(Math.PI * p) * 0.35 : onRail ? 0.3 : 0;
    armL.rotation.x = -1.2 - balance;
    armR.rotation.x = 1.2 + balance + grab * 1.3;
    armL.rotation.z = armR.rotation.z = THREE.MathUtils.clamp(carve * 0.05, -0.4, 0.4);
    if (onRail && SPRAY && Math.random() < 0.6) {
      puff(here.x, here.y + RH, here.z, (Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, 1 + Math.random() * 2, 0.35);
    }
    shadow.scale.setScalar(1 / (1 + (air - ground) * 0.2));
    sun.target.position.copy(here);
    sun.position.copy(here).add(sunOffset);

    // Track: add a point every half metre going down; riding back up wipes it. In the air or on a rail the track dips under the snow.
    if (d < trailMax - 3) trailPts.length = 0;
    trailMax = trailPts.length ? Math.max(trailMax, d) : d;
    const last = trailPts[trailPts.length - 1];
    if (!last || Math.hypot(here.x - last.x, here.z - last.z) > 0.5) {
      trailPts.push(here.clone().setY(here.y + (airborne || onRail ? -1 : ground + 0.12)));
      if (trailPts.length > TRAIL) trailPts.shift();
      updateTrail();
    }

    // Stars: spin, bob, and get caught when the rider passes close enough
    const lo = Math.min(prevD, d) - 1;
    const hi = Math.max(prevD, d) + 1;
    for (let i = 0; i < STARS; i++) {
      if (!got[i] && starD[i] > lo && starD[i] < hi && Math.abs(starO[i] - off) < 2.6) {
        got[i] = 1;
        catchStar();
      }
      point(starD[i], m.position, starO[i]);
      m.position.y += 1.8 + (reduceMotion ? 0 : Math.sin(clock.elapsedTime * 3 + i) * 0.3);
      m.rotation.set(0, reduceMotion ? 0 : clock.elapsedTime * 2 + i, 0);
      m.scale.setScalar(got[i] ? 0 : 1);
      glowPos.set(got[i] ? [0, -1e4, 0] : [m.position.x, m.position.y, m.position.z], i * 3);
      m.updateMatrix();
      stars.setMatrixAt(i, m.matrix);
    }
    stars.instanceMatrix.needsUpdate = true;
    glowGeo.attributes.position.needsUpdate = true;
    prevD = d;

    if (SPRAY) {
      const emit = airborne ? 0 : Math.min(8, Math.floor(speed * 3 + Math.abs(carve) * 0.8));
      for (let k = 0; k < emit; k++) {
        puff(
          here.x + (Math.random() - 0.5) * 1.2,
          here.y + ground + 0.2,
          here.z + 1.2,
          (Math.random() - 0.5) * 4 - carve * 0.4,
          2 + Math.random() * 3,
          3 + Math.random() * 3,
          0.7
        );
      }
      for (let i = 0; i < SPRAY; i++) {
        if (sprayLife[i] <= 0) continue;
        sprayLife[i] -= dt;
        if (sprayLife[i] <= 0) {
          sprayPos[i * 3 + 1] = -1e4;
          continue;
        }
        sprayVel[i * 3 + 1] -= 9.8 * dt;
        for (let a = 0; a < 3; a++) sprayPos[i * 3 + a] += sprayVel[i * 3 + a] * dt;
      }
      sprayGeo.attributes.position.needsUpdate = true;
    }

    if (!reduceMotion) {
      moveChairs(clock.elapsedTime);
      moveSmoke(dt);
      moveOthers(clock.elapsedTime);
      clouds.rotation.y += dt * 0.003;
    }

    // Camera rides behind and above the rider; on phones a bit higher so cards don't hide the rider
    const back = camera.aspect < 0.8 ? 15 : 13;
    const up = camera.aspect < 0.8 ? 9 : 6.5;
    point(d - back, camTarget, off * 0.7);
    camTarget.y += up + Math.min(speed, 3) + air * 0.45;
    lookTarget.copy(point(d + 14, look, off * 0.5)).lerp(here, 0.55);
    lookTarget.y += air * 0.6;
    if (first) {
      camera.position.copy(camTarget);
      first = false;
    }
    camera.position.lerp(camTarget, Math.min(1, dt * 5));
    camera.lookAt(lookTarget);
    camera.setViewOffset(width, tall, -shiftAt(t), -shiftAt(t, stopLift), width, tall);
    // Banners fade out as the camera flies through a gate, instead of filling the screen
    for (const g of gates) {
      const gap = Math.hypot(camera.position.x - g.position.x, camera.position.y - g.position.y - 5.6, camera.position.z - g.position.z);
      g.userData.banner.material.opacity = THREE.MathUtils.clamp((gap - 6) / 5, 0, 1);
      g.userData.banner.visible = gap > 6;
    }
    sky.position.copy(camera.position);
    clouds.position.copy(camera.position);
    sfx?.update(speed, carve, airborne, onRail, clock.elapsedTime);

    if (FLAKES) {
      flakes.position.copy(camera.position);
      const fp = flakeGeo.attributes.position.array;
      const fall = dt * 6;
      for (let i = 0; i < FLAKES; i++) {
        const y = i * 3 + 1;
        fp[y] -= fall * (0.6 + (i % 5) * 0.15);
        fp[i * 3] += Math.sin(clock.elapsedTime + i) * dt * 0.6;
        if (fp[y] < -30) fp[y] += 60;
      }
      flakeGeo.attributes.position.needsUpdate = true;
    }

    const alt = Math.round(2400 - t * 1650);
    if (alt !== shownAlt) altEl.textContent = (shownAlt = alt).toLocaleString("en-US");
    renderer.render(scene, camera);
    root.dataset.scene = "ready";
  });
}
