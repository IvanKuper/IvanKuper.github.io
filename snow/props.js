// Things placed on the run for the ride itself: checkpoint gates with a project board beside them, ramps, rails,
// stars, slalom flags, piste markers and the lamps of the lower run.
// Gates, ramps, rails and flags stand where the page layout puts each section, so they move when the window changes.
import * as THREE from "three";
import { START, END, ACCENT, pathX, pathDX, height, makeRand, makeBatch, snowy, distAt, reduceMotion, U, patch } from "./core.js";
import { KL, KW, LIP, RL, RH, KBACK, KSH, HERO, kickLift } from "./ride.js";

export const STARS = 40;

export async function makeProps(scene, { stops, small, bake, snow }) {
  const rand = makeRand(21);
  const wood = snowy(new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 0.9, vertexColors: true }), "wood", 0.55, 0.8);
  const metal = new THREE.MeshStandardMaterial({ color: 0x8d99a6, metalness: 0.9, roughness: 0.32, vertexColors: true });
  const paint = new THREE.MeshStandardMaterial({ roughness: 0.6, vertexColors: true });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const tube = new THREE.CylinderGeometry(1, 1, 1, 10);
  try {
    await Promise.race([document.fonts.load("800 64px 'Bricolage Grotesque'"), new Promise((r) => setTimeout(r, 1500))]);
  } catch {}
  const signs = []; // materials that light up in the evening

  // ---- Checkpoint gates: a timber arch with the section's name, and beside it a board showing the project itself ----
  const label = (text, w = 512, h = 128, size = 64, bg = "#ff5a36", fg = "#fff") => {
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const g = cv.getContext("2d");
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(255,255,255,0.22)";
    g.fillRect(0, 0, w, h * 0.07);
    g.fillRect(0, h * 0.93, w, h * 0.07);
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    do g.font = `800 ${size}px 'Bricolage Grotesque', system-ui, sans-serif`;
    while (g.measureText(text).width > w * 0.9 && (size -= 4) > 16);
    g.fillText(text, w / 2, h * 0.54);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  };
  const sign = (map, o = {}) => {
    const m = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.75, ...o });
    signs.push(m);
    return m;
  };
  const loader = new THREE.TextureLoader();
  const gates = stops.map((sec, i) => {
    const gate = new THREE.Group();
    const b = makeBatch();
    for (const x of [-5.2, 5.2]) b.add(box, wood, { at: [x, 2.8, 0], scale: [0.3, 7.2, 0.3], color: 0x7a5538 }).add(box, wood, { at: [x, -0.2, 0], scale: [0.7, 0.5, 0.7], color: 0x4a3526 });
    b.add(box, wood, { at: [0, 6.25, 0], scale: [11.4, 0.32, 0.36], color: 0x7a5538 });
    for (const x of [-4.5, 4.5]) b.add(box, wood, { at: [x, 5.65, 0], rot: [0, 0, x > 0 ? 0.78 : -0.78], scale: [0.18, 1.7, 0.18], color: 0x5c402c });
    b.build(gate);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 1.5), sign(label(i === 0 ? "Start" : sec.dataset.label), { side: THREE.DoubleSide, transparent: true }));
    banner.position.y = 5.15;
    banner.castShadow = false; // only the timber throws a shadow: a low sun would lay the banner across the whole piste
    gate.add(banner);
    gate.userData.banner = banner;
    // The place of this project: its own screenshot on a board in the snow, its title on a plank under it
    const img = sec.querySelector(".card > img");
    if (img) {
      const place = new THREE.Group();
      const pb = makeBatch();
      for (const x of [-2.5, 2.5]) pb.add(box, wood, { at: [x, 1.9, -0.12], scale: [0.26, 5.4, 0.26], color: 0x6b4a33 });
      pb.add(box, wood, { at: [0, 3.05, -0.08], scale: [6.1, 3.6, 0.14], color: 0x3a2a1f });
      pb.add(box, wood, { at: [0, 5.02, 0.1], rot: [0.22, 0, 0], scale: [6.7, 0.16, 1.1], color: 0x5c402c });
      pb.add(box, wood, { at: [0, 0.82, -0.02], scale: [5.2, 0.7, 0.1], color: 0x7a5538 });
      pb.build(place);
      const shot = loader.load(img.getAttribute("src"));
      shot.colorSpace = THREE.SRGBColorSpace;
      shot.anisotropy = 8;
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(5.7, 3.2), sign(shot, { roughness: 0.5 }));
      screen.position.set(0, 3.05, 0.01);
      const title = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.56), sign(label(sec.querySelector("h2").textContent.trim(), 1024, 116, 60, "#f6efe6", "#0d1b2a")));
      title.position.set(0, 0.82, 0.04);
      place.add(screen, title);
      gate.userData.place = place;
      scene.add(place);
    }
    scene.add(gate);
    return gate;
  });

  // ---- Ramps: shaped from packed snow (a curve up to the lip, round shoulders, a soft back), a painted lip, two flags ----
  const KU = 30, KV = 26, kp = [], ki = [];
  for (let j = 0; j <= KU; j++)
    for (let i = 0; i <= KV; i++) {
      const u = -0.6 + (j / KU) * (KL + KBACK + 1.2), w = ((i / KV) * 2 - 1) * (KW + KSH + 0.6), h = kickLift(u, w);
      kp.push(w, h > 0.002 ? h : -0.5, -u); // the rim is buried, so the ramp grows out of the piste
      if (j < KU && i < KV) {
        const a = j * (KV + 1) + i, c = a + KV + 1;
        ki.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
  const kickGeo = new THREE.BufferGeometry();
  kickGeo.setAttribute("position", new THREE.Float32BufferAttribute(kp, 3));
  kickGeo.setIndex(ki);
  kickGeo.computeVertexNormals();
  kickGeo.setAttribute("aSide", new THREE.BufferAttribute(new Float32Array(kp.length / 3).fill(500), 1)); // 500: shaped snow, never rock
  const kickMat = snow; // the same snow as the mountain
  const kicks = stops.slice(1).map((_, i) => {
    const k = new THREE.Group();
    const ramp = new THREE.Mesh(kickGeo, kickMat);
    ramp.receiveShadow = ramp.castShadow = true;
    k.add(ramp);
    const b = makeBatch().add(box, paint, { at: [0, LIP + 0.02, -KL + 0.12], scale: [KW * 2, 0.05, 0.28], color: ACCENT });
    for (const x of [-KW - 0.3, KW + 0.3]) b.add(tube, paint, { at: [x, LIP * 0.5 + 0.6, -KL], scale: [0.03, LIP + 1.6, 0.03], color: 0x1b2430 }).add(box, paint, { at: [x, LIP + 1.2, -KL - 0.22], scale: [0.02, 0.32, 0.44], color: ACCENT });
    b.build(k);
    k.rotation.order = "YXZ";
    scene.add(k);
    k.scale.setScalar(i === HERO ? 1.6 : 1);
    return { d: -1, o: 0, s: k.scale.x, mesh: k };
  });

  // ---- Rails: a steel bar on posts ----
  const rails = stops.slice(1).map((_, i) => {
    const r = new THREE.Group();
    const b = makeBatch().add(tube, metal, { at: [0, RH - 0.07, -RL / 2], rot: [Math.PI / 2, 0, 0], scale: [0.07, RL, 0.07] });
    for (const u of [0.5, RL / 2, RL - 0.5]) b.add(box, metal, { at: [0, RH / 2 - 0.3, -u], scale: [0.09, RH + 0.5, 0.09], color: i % 2 ? 0xff7a52 : 0x3a4756 });
    b.build(r);
    r.rotation.order = "YXZ";
    scene.add(r);
    return { d: -1, o: 0, ridden: 0, mesh: r, name: i % 2 ? "Boardslide" : "50-50", turn: i % 2 ? Math.PI / 2 : 0 };
  });

  // ---- Stars: fixed spots down the run, some off the line so you have to steer ----
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.16 : 0.38;
    star[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
  }
  const starGeo = new THREE.ExtrudeGeometry(star, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2 }).translate(0, 0, -0.05);
  const starMat = new THREE.MeshStandardMaterial({ color: 0xffc23a, metalness: 0.7, roughness: 0.25, emissive: 0xff9a1a, emissiveIntensity: 1.6 });
  const starMesh = new THREE.InstancedMesh(starGeo, starMat, STARS);
  starMesh.frustumCulled = false;
  starMesh.castShadow = true;
  scene.add(starMesh);
  const stars = { d: [], o: [], h: [], got: new Uint8Array(STARS) };
  for (let i = 0; i < STARS; i++) {
    stars.d.push(START + 30 + (i / STARS) * (END - START - 60));
    stars.o.push(Math.round((rand() * 2 - 1) * 4) * 2.5);
    stars.h.push(0);
  }

  // ---- Slalom flags: two between every pair of checkpoints, pass between the poles ----
  const FLAGS = (stops.length - 1) * 2;
  const poleGeo = new THREE.CylinderGeometry(0.035, 0.035, 2, 6).translate(0, 1, 0);
  const flagGeo = new THREE.BufferGeometry();
  flagGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.95, 0, 0, 1.45, 0, 0.62, 1.7, 0], 3));
  flagGeo.computeVertexNormals();
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x1b2430, roughness: 0.5 }), FLAGS * 2);
  const cloths = new THREE.InstancedMesh(flagGeo, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), FLAGS * 2);
  poles.frustumCulled = cloths.frustumCulled = false;
  poles.castShadow = true;
  scene.add(poles, cloths);
  const flags = Array.from({ length: FLAGS }, (_, i) => ({ d: -1, o: 0, got: false, red: i % 2 === 0 }));

  // ---- Piste markers along both edges, and lamps on the lower run where the evening begins ----
  const still = makeBatch();
  for (let d = START + 13; d < END; d += 26)
    for (const sd of [-1, 1]) {
      const x = pathX(d) + sd * 12.6, y = height(x, d);
      still.add(tube, paint, { at: [x, y + 0.95, -d], scale: [0.035, 2.1, 0.035], color: sd > 0 ? 0xff6a2a : 0x2f6fd6 });
      still.add(tube, paint, { at: [x, y + 1.85, -d], scale: [0.045, 0.3, 0.045], color: 0x12181f });
    }
  // A lamp is lit once the wave of switching-on has passed it (see game.js)
  const lampGlow = patch(new THREE.MeshStandardMaterial({ color: 0x2a2018, emissive: 0xffb056, emissiveIntensity: 0, vertexColors: true }), "lamp", {
    uniforms: U, head: "uniform float uWave;\n", frag: "totalEmissiveRadiance *= smoothstep(uWave + 2.0, uWave - 2.0, -vWPos.z);",
  });
  const lampAt = [];
  let n = 0;
  for (let d = distAt(0.5); d < END + 70; d += 38, n++) {
    const sd = n % 2 ? 1 : -1;
    const x = pathX(d) + sd * 13.6, y = height(x, d);
    still.add(tube, paint, { at: [x, y + 2.3, -d], scale: [0.06, 4.8, 0.06], color: 0x1c232c });
    still.add(box, paint, { at: [x - sd * 0.45, y + 4.65, -d], scale: [1.1, 0.07, 0.07], color: 0x1c232c });
    still.add(box, paint, { at: [x - sd * 0.95, y + 4.62, -d], scale: [0.5, 0.1, 0.3], color: 0x1c232c });
    still.add(box, lampGlow, { at: [x - sd * 0.95, y + 4.54, -d], scale: [0.42, 0.08, 0.24] });
    bake.lamp(x - sd * 2.2, d, 12, 1);
    lampAt.push(new THREE.Vector3(x - sd * 0.95, y + 4.4, -d));
  }
  still.build(scene, { receive: false });
  // A soft ball of light around every lamp that is on
  const haloScale = { value: 600 };
  const halo = new THREE.Points(
    new THREE.BufferGeometry().setFromPoints(lampAt),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uWave: U.uWave, uScale: haloScale, uPow: { value: 0 } },
      vertexShader: `uniform float uWave; uniform float uScale; varying float vOn;
        void main() { vOn = smoothstep(uWave + 2.0, uWave - 2.0, -position.z); vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(3.6 * uScale / -mv.z, 140.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vOn; uniform float uPow;
        void main() { float a = pow(max(1.0 - length(gl_PointCoord - 0.5) * 2.0, 0.0), 2.6); gl_FragColor = vec4(vec3(1.0, 0.6, 0.24) * a * vOn * uPow, 1.0); }`,
    })
  );
  halo.frustumCulled = false;
  scene.add(halo);

  const m = new THREE.Object3D();
  const col = new THREE.Color();
  const aim = (obj, x, d, len = 1) => {
    obj.position.set(x, height(x, d), -d);
    obj.rotation.y = -Math.atan(pathDX(d));
    obj.rotation.x = Math.atan((height(x + pathDX(d) * len, d + len) - height(x, d)) / len);
  };
  // stopT: where on the scroll each section sits (0..1); sides: +1 puts the project board right of the run, -1 left
  const layout = (stopT, sides) => {
    const gd = stopT.map((t) => distAt(t) + 10);
    gates.forEach((g, i) => {
      const d = gd[i], x = pathX(d);
      g.position.set(x, height(x, d), -d);
      g.rotation.y = -Math.atan(pathDX(d));
      const place = g.userData.place;
      if (place) {
        const px = x + sides[i] * 10.2, pd = d + 7;
        place.position.set(px, height(px, pd), -pd);
        place.rotation.y = -Math.atan(pathDX(pd)) - sides[i] * 0.5;
      }
    });
    kicks.forEach((k, i) => {
      k.d = gd[i + 1] - gd[i] > 60 ? (gd[i] + gd[i + 1]) / 2 - (KL * k.s) / 2 : -1;
      k.mesh.visible = k.d >= 0;
      if (k.d >= 0) aim(k.mesh, pathX(k.d), k.d, KL * k.s);
    });
    rails.forEach((r, i) => {
      r.d = gd[i + 1] - gd[i] > 90 ? gd[i] + (gd[i + 1] - gd[i]) * 0.25 : -1;
      r.mesh.visible = r.d >= 0;
      if (r.d >= 0) aim(r.mesh, pathX(r.d), r.d, RL);
    });
    flags.forEach((f, i) => {
      const a = gd[i >> 1], b = gd[(i >> 1) + 1];
      f.d = b - a > 110 ? a + (b - a) * (i % 2 ? 0.86 : 0.68) : -1;
      f.o = (i % 2 ? -1 : 1) * (i % 4 < 2 ? 5.5 : 4);
      for (const sd of [0, 1]) {
        const x = pathX(Math.max(f.d, 0)) + f.o + (sd ? 2.3 : -2.3);
        m.position.set(x, f.d < 0 ? -1e4 : height(x, f.d) - 0.15, -f.d);
        m.rotation.set(0, sd ? Math.PI : 0, 0);
        m.scale.setScalar(1);
        m.updateMatrix();
        poles.setMatrixAt(i * 2 + sd, m.matrix);
        cloths.setMatrixAt(i * 2 + sd, m.matrix);
        cloths.setColorAt(i * 2 + sd, col.set(f.red ? 0xe5352b : 0x2f6fd6));
      }
    });
    poles.instanceMatrix.needsUpdate = cloths.instanceMatrix.needsUpdate = true;
    if (cloths.instanceColor) cloths.instanceColor.needsUpdate = true;
    return gd;
  };

  const update = (time, lamp, camera) => {
    for (let i = 0; i < STARS; i++) {
      const x = pathX(stars.d[i]) + stars.o[i];
      m.position.set(x, height(x, stars.d[i]) + 1.15 + (reduceMotion ? 0 : Math.sin(time * 2.4 + i) * 0.12), -stars.d[i]);
      m.rotation.set(0, reduceMotion ? 0.5 : time * 1.6 + i, 0);
      m.scale.setScalar(stars.got[i] ? 0 : 0.8 * Math.min(1, Math.max(0, (m.position.distanceTo(camera.position) - 4) / 5))); // shrinks away before it reaches the lens
      m.updateMatrix();
      starMesh.setMatrixAt(i, m.matrix);
    }
    starMesh.instanceMatrix.needsUpdate = true;
    starMat.emissiveIntensity = 1.3 + lamp * 1.6;
    lampGlow.emissiveIntensity = Math.max(lamp, 0.5) ** 2 * 40;
    halo.material.uniforms.uPow.value = 0.5 + lamp * 0.9;
    for (const s of signs) s.emissiveIntensity = 0.34 + lamp * 0.3;
    // Banners fade out as the camera flies through a gate, instead of filling the screen
    for (const g of gates) {
      const gap = Math.hypot(camera.position.x - g.position.x, camera.position.y - g.position.y - 5.15, camera.position.z - g.position.z);
      const b = g.userData.banner;
      b.material.opacity = Math.min(1, Math.max(0, (gap - 6.5) / 5));
      b.visible = gap > 6.5;
    }
  };
  return { world: { kicks, rails, stars, flags, gates: [] }, gates, layout, update, lampAt, setScale: (px) => (haloScale.value = px) };
}
