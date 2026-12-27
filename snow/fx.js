// Snow in motion: spray thrown by the board's edge, the groove it carves behind it, and flakes and ice dust in the air.
import * as THREE from "three";
import { U, height, reduceMotion } from "./core.js";

export function makeFx(scene, { small }) {
  const scale = { value: 600 }; // pixels that one metre covers at one metre from the eye

  // ---- Spray: soft lumps of snow that fly, slow down and fall; against the sun they glow ----
  const N = reduceMotion ? 0 : small ? 240 : 560;
  const pos = new Float32Array(N * 3).fill(-1e4);
  const vel = new Float32Array(N * 3);
  const data = new Float32Array(N * 3).fill(1); // seconds left, seconds at birth, size
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  sprayGeo.setAttribute("aData", new THREE.BufferAttribute(data, 3));
  const light = { uCol: { value: new THREE.Color(1, 1, 1) }, uGlow: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uRim: { value: new THREE.Color() } };
  const spray = new THREE.Points(
    sprayGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // Powder in the air scatters light: a puff may only brighten what is behind it, it never looks like dust
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...light, uSunW: U.uSunW, uScale: scale, uTime: U.uTime },
      vertexShader: `attribute vec3 aData; varying float vA; varying float vS; varying float vG; uniform vec3 uSunW; uniform float uScale; uniform float uTime;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float age = 1.0 - aData.x / aData.y;
          vG = step(aData.z, 0.1); // small ones are single crystals that flash, big ones are soft powder
          gl_PointSize = vG > 0.5 ? clamp(aData.z * uScale / -mv.z, 1.5, 4.0) : min(aData.z * (0.45 + age * 1.7) * uScale / -mv.z, 240.0);
          vA = (1.0 - age) * smoothstep(0.0, 0.1, age);
          if (vG > 0.5) vA = (1.0 - age * age) * pow(0.5 + 0.5 * sin(uTime * 23.0 + position.x * 37.0 + position.y * 51.0), 4.0);
          vS = pow(max(dot(normalize(position - cameraPosition), uSunW), 0.0), 5.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying float vA; varying float vS; varying float vG; uniform vec3 uCol; uniform vec3 uGlow;
        void main() {
          float r = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.08, r) * vA;
          gl_FragColor = vG > 0.5 ? vec4((uCol + uGlow) * a * 2.5, 0.0) : vec4((uCol + uGlow * vS) * a * 0.62, a * 0.42);
        }`,
    })
  );
  spray.frustumCulled = false;
  scene.add(spray);
  let next = 0;
  const puff = (x, y, z, vx, vy, vz, life, size) => {
    if (!N) return;
    const i = next++ % N;
    pos.set([x, y, z], i * 3);
    vel.set([vx, vy, vz], i * 3);
    data.set([life, life, size], i * 3);
  };
  const rnd = (a) => (Math.random() - 0.5) * a;
  // A ring of snow, for landings and stops
  const burst = (p, count, power) => {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2, sp = (1.5 + Math.random() * 3.5) * power;
      puff(p.x + Math.cos(a) * 0.3, p.y + 0.1, p.z + Math.sin(a) * 0.3, Math.cos(a) * sp, 1 + Math.random() * 2.6 * power, Math.sin(a) * sp, 0.5 + Math.random() * 0.5, 0.35 + Math.random() * 0.4);
      if (k % 2) puff(p.x, p.y + 0.15, p.z, Math.cos(a) * sp * 1.5, 1.5 + Math.random() * 3.5 * power, Math.sin(a) * sp * 1.5, 0.6 + Math.random() * 0.6, 0.04 + Math.random() * 0.05);
    }
  };
  // The last fan of a hockey stop: low and wide, thrown the way the board was going, so it lands beyond the rider
  // and never hangs around his legs
  const fan = (p, dx, dz, count, power) => {
    for (let k = 0; k < count; k++) {
      const a = rnd(1.9), c = Math.cos(a), sn = Math.sin(a), sp = (2.2 + Math.random() * 4.2) * power;
      const vx = (dx * c - dz * sn) * sp, vz = (dz * c + dx * sn) * sp, side = rnd(1.4);
      // (born along the edge of the board, which lies across the way it came)
      const x = p.x - dz * side + dx * 0.25, z = p.z + dx * side + dz * 0.25;
      puff(x, p.y + 0.04, z, vx, 0.5 + Math.random() * 1.7 * power, vz, 0.35 + Math.random() * 0.4, 0.14 + Math.random() * 0.2);
      puff(x, p.y + 0.08, z, vx * 1.4 + rnd(1.5), 1 + Math.random() * 2.6 * power, vz * 1.4 + rnd(1.5), 0.5 + Math.random() * 0.6, 0.04 + Math.random() * 0.05);
    }
  };
  let owed = 0;
  // Thrown off the edge that bites: to the outside of the turn, up and a little forward
  const carve = (s, dt) => {
    if (!N || s.airborne) return;
    // Off the groomed piste the snow is deep: the board throws twice as much, and it hangs in the air for longer
    const deep = Math.min(1, Math.max(0, (Math.abs(s.off) - 10) / 2.5));
    const push = s.speed * (0.25 + Math.abs(s.edge) * 1.5 + s.skid * 2 + deep * 0.9) * (s.rail ? 0.3 : 1) + (s.fall > 0 ? 30 : 0);
    owed = Math.min(owed + push * dt * 3.2, 18);
    const hx = Math.sin(s.yaw), hz = -Math.cos(s.yaw);
    const out = -Math.sign(s.edge || 1) * (1.2 + Math.abs(s.edge) * 3.4);
    // (born at the outer edge and a little behind the middle of the board, so the board itself stays in view)
    const ox = -hz * Math.sign(out) * 0.16 - hx * 0.25, oz = hx * Math.sign(out) * 0.16 - hz * 0.25;
    while (owed >= 1) {
      owed--;
      const along = rnd(1.3), up = 0.6 + Math.random() * (1.2 + Math.abs(s.edge) * 2.6 + s.skid * 2 + deep * 1.6);
      const vx = -hz * out + hx * s.speed * 0.35, vz = hx * out + hz * s.speed * 0.35;
      puff(s.pos.x + ox + hx * along + rnd(0.2), s.pos.y + 0.05, s.pos.z + oz + hz * along + rnd(0.2), vx + rnd(1.6), up, vz + rnd(1.6),
        (0.35 + Math.random() * 0.5) * (1 + deep * 0.5), 0.22 + Math.random() * 0.3 + Math.abs(s.edge) * 0.22 + deep * 0.2);
      if (owed % 2 < 1) puff(s.pos.x + hx * along, s.pos.y + 0.1, s.pos.z + hz * along, vx * 1.3 + rnd(3), up * 1.5 + 0.5, vz * 1.3 + rnd(3), 0.5 + Math.random() * 0.6, 0.04 + Math.random() * 0.05);
    }
  };

  // ---- Carved track: a ribbon pressed into the snow, thin and deep on edge, wide and faint when the board runs flat ----
  const T = small ? 240 : 460;
  const pts = []; // {x, y, z, w, k}
  const tPos = new Float32Array(T * 6);
  const tK = new Float32Array(T * 2);
  const tV = new Float32Array(T * 2);
  const tT = new Float32Array(T * 2);
  const tL = new Float32Array(T * 2);
  const idx = [];
  for (let i = 0; i < T; i++) {
    tV.set([-1, 1], i * 2);
    tT.fill(i / (T - 1), i * 2, i * 2 + 2);
    if (i < T - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute("position", new THREE.BufferAttribute(tPos, 3));
  trailGeo.setAttribute("aK", new THREE.BufferAttribute(tK, 1));
  trailGeo.setAttribute("aV", new THREE.BufferAttribute(tV, 1));
  trailGeo.setAttribute("aT", new THREE.BufferAttribute(tT, 1));
  trailGeo.setAttribute("aL", new THREE.BufferAttribute(tL, 1));
  trailGeo.setIndex(idx);
  trailGeo.setDrawRange(0, 0);
  const trail = new THREE.Mesh(
    trailGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: light,
      vertexShader: `attribute float aK; attribute float aV; attribute float aT; attribute float aL; varying float vV; varying float vA; varying float vL;
        void main() { vV = aV; vL = aL; vA = aK * smoothstep(0.0, 0.3, aT); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying float vV; varying float vA; varying float vL; uniform vec3 uDeep; uniform vec3 uRim;
        void main() {
          // Across the groove: a pressed floor in shade, two walls (one faces the light and shines, one stays blue), a soft edge
          float e = abs(vV);
          float wall = smoothstep(0.3, 0.72, e) * (1.0 - smoothstep(0.8, 1.0, e));
          float sunny = clamp(0.5 + vV * vL * 2.2, 0.0, 1.0);
          float a = vA * (1.0 - smoothstep(0.84, 1.0, e));
          float cover = a * mix(0.2, 0.72, wall * (1.0 - sunny));
          gl_FragColor = vec4(mix(uDeep, uRim, wall * sunny) * cover + uRim * wall * sunny * a * 0.45, cover);
        }`,
    })
  );
  trail.frustumCulled = false;
  scene.add(trail);
  const writeTrail = () => {
    const n = pts.length, base = T - n;
    for (let i = Math.max(0, n - 3); i < n; i++) {
      const p = pts[i], a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
      let dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      const o = (base + i) * 6;
      tPos.set([p.x - dz * p.w, height(p.x - dz * p.w, -(p.z + dx * p.w)) + 0.035, p.z + dx * p.w, p.x + dz * p.w, height(p.x + dz * p.w, -(p.z - dx * p.w)) + 0.035, p.z - dx * p.w], o);
      tK.fill(p.k, (base + i) * 2, (base + i) * 2 + 2);
      const sun = U.uSunW.value, sl = Math.hypot(sun.x, sun.z) || 1;
      tL.fill(-(sun.x * dz - sun.z * dx) / sl, (base + i) * 2, (base + i) * 2 + 2);
    }
    trailGeo.attributes.position.needsUpdate = trailGeo.attributes.aK.needsUpdate = trailGeo.attributes.aL.needsUpdate = true;
    trailGeo.setDrawRange(base * 6, Math.max(0, n - 1) * 6);
  };
  let far = -1e9;
  const track = (s) => {
    // Riding back up the hill (scrolling up) wipes the track
    if (s.d < far - 3) pts.length = 0;
    far = pts.length ? Math.max(far, s.d) : s.d;
    const last = pts[pts.length - 1];
    if (last && Math.hypot(s.pos.x - last.x, s.pos.z - last.z) < 0.4) return;
    const onSnow = !s.airborne && !s.rail && s.air < 0.05;
    const bite = Math.min(1, Math.abs(s.edge) * 1.3 + s.skid);
    const deep = Math.min(1, Math.max(0, (Math.abs(s.off) - 10) / 2.5));
    pts.push({ x: s.pos.x, z: s.pos.z, w: 0.14 - bite * 0.05 + s.skid * 0.25 + deep * 0.07, k: onSnow ? Math.min(1, 0.55 + bite * 0.45 + deep * 0.3) : 0 });
    if (pts.length > T) pts.shift();
    // The whole ribbon moves one place along, then the newest points are written
    tPos.copyWithin(0, 6);
    tK.copyWithin(0, 2);
    tL.copyWithin(0, 2);
    writeTrail();
  };

  // ---- Flakes and ice dust: a box of points that wraps around the camera, moved entirely on the graphics card ----
  const F = reduceMotion ? 0 : small ? 700 : 1700;
  const fPos = new Float32Array(F * 3);
  const fSeed = new Float32Array(F);
  for (let i = 0; i < F; i++) {
    fPos.set([Math.random() * 70, Math.random() * 40, Math.random() * 70], i * 3);
    fSeed[i] = Math.random();
  }
  const flakeGeo = new THREE.BufferGeometry();
  flakeGeo.setAttribute("position", new THREE.BufferAttribute(fPos, 3));
  flakeGeo.setAttribute("aSeed", new THREE.BufferAttribute(fSeed, 1));
  const flakes = new THREE.Points(
    flakeGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...light, uSunW: U.uSunW, uScale: scale, uTime: U.uTime },
      vertexShader: `attribute float aSeed; varying float vA; varying float vS; uniform vec3 uSunW; uniform float uScale; uniform float uTime;
        void main() {
          const vec3 B = vec3(70.0, 40.0, 70.0);
          vec3 p = position;
          p.y -= uTime * (0.7 + aSeed * 0.8);
          p.x += sin(uTime * 0.6 + aSeed * 30.0) * 0.7 + uTime * 0.5;
          p.z += cos(uTime * 0.4 + aSeed * 17.0) * 0.5;
          vec3 w = cameraPosition + mod(p - cameraPosition, B) - B * 0.5;
          vec4 mv = viewMatrix * vec4(w, 1.0);
          float dist = -mv.z;
          // Diamond dust: specks, never blobs. Close to the lens they stay small and fade away.
          gl_PointSize = clamp((0.022 + aSeed * 0.03) * uScale / dist, 1.0, 2.0 + uScale * 0.0035);
          float twinkle = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (2.0 + aSeed * 5.0) + aSeed * 60.0), 3.0);
          vA = smoothstep(2.5, 7.0, dist) * (1.0 - smoothstep(22.0, 35.0, dist)) * twinkle;
          vS = pow(max(dot(normalize(w - cameraPosition), uSunW), 0.0), 3.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying float vA; varying float vS; uniform vec3 uCol; uniform vec3 uGlow;
        void main() {
          float r = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(uCol * 1.1 + uGlow * vS * 2.5, smoothstep(0.5, 0.1, r) * vA * 0.8);
        }`,
    })
  );
  flakes.frustumCulled = false;
  if (F) scene.add(flakes);

  return {
    puff, burst, fan, carve, track,
    setScale: (px) => (scale.value = px),
    // m: the mood of the hour. Spray and track take their colours from the light on the snow.
    light(m) {
      // Snow in the shade takes the colour of the sky; snow in the light adds the sun (or the moon) to it
      const direct = (m.lightI * Math.max(m.lightDir.y + 0.2, 0.25)) / Math.PI;
      light.uDeep.value.copy(m.zen).lerp(m.anti, 0.4).multiplyScalar(0.6);
      light.uRim.value.copy(m.lightCol).multiplyScalar(direct * 0.9).add(light.uDeep.value);
      light.uCol.value.copy(light.uRim.value);
      light.uGlow.value.copy(m.lightCol).multiplyScalar(m.lightI * 0.3);
    },
    update(dt) {
      for (let i = 0; i < N; i++) {
        const o = i * 3;
        if (data[o] <= 0) continue;
        data[o] -= dt;
        if (data[o] <= 0) {
          pos[o + 1] = -1e4;
          continue;
        }
        const drag = 1 - Math.min(1, dt * 1.8);
        vel[o] *= drag;
        vel[o + 2] *= drag;
        vel[o + 1] -= 7.5 * dt;
        pos[o] += vel[o] * dt;
        pos[o + 1] += vel[o + 1] * dt;
        pos[o + 2] += vel[o + 2] * dt;
      }
      if (N) sprayGeo.attributes.position.needsUpdate = sprayGeo.attributes.aData.needsUpdate = true;
    },
  };
}
