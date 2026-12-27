// Sky, sun and moon light, and the light the sky itself throws on everything (image-based lighting).
// The sky is painted by one shader: colour from horizon to zenith, sun glow, drifting clouds, stars and aurora at night.
import * as THREE from "three";
import { U, NOISE, SKY_GLSL, smooth, lerp } from "./core.js";

const VERT = `varying vec3 vDir;
  void main() { vDir = position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww; }`;
const FRAG = `varying vec3 vDir;
  uniform float uNight; uniform float uAurora; uniform float uTime; uniform float uEnv; uniform vec3 uGround; uniform vec3 uCloudLit; uniform vec3 uCloudDark;
  ${SKY_GLSL} ${NOISE}
  float fbm(vec2 p) { float a = 0.5; float s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise2(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
  void main() {
    vec3 d = normalize(vDir);
    float s = dot(d, uSunDir);
    if (uEnv > 0.5) {
      // For lighting only: the cool side of the sky (the warmth comes with the sunlight itself), and the snow below sends light back up
      vec3 env = mix(skyGradK(d, 0.3), uGround, smoothstep(0.02, -0.2, d.y));
      env = mix(vec3(dot(env, vec3(0.3, 0.59, 0.11))), env, 0.86); // shade on snow is blue, but not ink
      gl_FragColor = vec4(env, 1.0);
      return;
    }
    vec3 col = skyGrad(d);
    col += uSunGlow * smoothstep(0.99962, 0.99985, s) * 26.0;
    if (uNight > 0.01 && d.y > 0.0) {
      vec3 p = d * 130.0; vec3 id = floor(p); float h = hash13(id);
      vec3 f = fract(p) - 0.5 - (vec3(hash13(id + 1.7), hash13(id + 5.3), hash13(id + 9.1)) - 0.5) * 0.6;
      float tw = 0.7 + 0.3 * sin(uTime * (1.5 + h * 3.0) + h * 40.0);
      col += vec3(0.8, 0.9, 1.0) * step(0.9, h) * smoothstep(0.17, 0.0, length(f)) * tw * uNight * smoothstep(0.0, 0.22, d.y) * (h - 0.9) * 26.0;
      // Aurora: three curtains over the far end of the valley, green below, violet above
      float az = atan(d.x, -d.z);
      float mask = smoothstep(2.0, 0.5, abs(az - 0.15)) * smoothstep(0.04, 0.15, d.y) * smoothstep(0.8, 0.42, d.y);
      vec3 ac = vec3(0.0);
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float base = 0.17 + 0.09 * fi + 0.05 * sin(az * (2.0 + fi) + uTime * 0.07 * (1.0 + fi) + fi * 2.1) + 0.03 * sin(az * 7.0 - uTime * 0.11 + fi);
        float f2 = (d.y - base) / (0.2 + 0.05 * fi);
        float curtain = smoothstep(0.0, 0.07, f2) * exp(-max(f2, 0.0) * 3.2);
        float rays = 0.5 + 0.5 * vnoise2(vec2(az * 55.0 + fi * 13.0, uTime * 0.25 + fi));
        ac += mix(vec3(0.1, 1.0, 0.45), vec3(0.45, 0.22, 0.9), clamp(f2 * 1.3, 0.0, 1.0)) * curtain * rays;
      }
      col += ac * mask * uAurora * 0.5;
    }
    if (d.y > 0.012) {
      // Clouds on a flat ceiling far above, thinning toward the horizon; their sunny edges catch the light
      vec2 uv = d.xz / (d.y + 0.14) * 0.9 + vec2(uTime * 0.004, 0.0);
      float c = fbm(uv * 1.2);
      float cover = smoothstep(0.56, 0.8, c + 0.12 * fbm(uv * 4.3)) * smoothstep(0.012, 0.15, d.y) * smoothstep(1.0, 0.55, d.y);
      vec3 cc = mix(uCloudDark, uCloudLit, smoothstep(0.52, 0.82, c)) + uSunGlow * pow(max(s, 0.0), 4.0) * 0.5;
      col = mix(col, cc, cover * 0.8);
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

const ALPEN = +(/[?&]alpen=([\d.]+)/.exec(location.search)?.[1] ?? 1);
const BOUNCE = +(/[?&]bounce=([\d.]+)/.exec(location.search)?.[1] ?? 0.16);
export function makeSky(scene, renderer) {
  const own = {
    uNight: { value: 0 }, uAurora: { value: 0 }, uEnv: { value: 0 },
    uGround: { value: new THREE.Color() }, uCloudLit: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() },
  };
  const uniforms = { ...U, ...own };
  const geo = new THREE.SphereGeometry(1, 40, 20);
  const make = (u) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, toneMapped: false });
  const dome = new THREE.Mesh(geo, make(uniforms));
  dome.frustumCulled = false;
  dome.renderOrder = 10; // after the mountain: only the pixels of open sky are painted
  scene.add(dome);

  // The same sky once more, only as a source of light: turned into a blurred cube map that every surface reads
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(geo, make({ ...uniforms, uEnv: { value: 1 } })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  let env = null;
  let envT = -1;
  let envAt = 0;

  const sun = new THREE.DirectionalLight(0xffffff, 1);
  // Sunlight thrown back by the snow all around: without it a shadow on snow would be lit by the blue sky alone and look like ink
  const bounce = new THREE.AmbientLight(0xffffff, 0);
  scene.add(sun, sun.target, bounce);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 1.7;
  const REACH = 58;
  Object.assign(sun.shadow.camera, { left: -REACH, right: REACH, top: REACH, bottom: -REACH, near: 1, far: 520 });
  const setShadows = (size) => {
    sun.castShadow = size > 0;
    U.uShadowR.value = size > 0 ? REACH * 0.92 : 0.01;
    if (size > 0 && sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
  };

  const right = new THREE.Vector3(), up = new THREE.Vector3(), snap = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const tmp = new THREE.Color();
  // m: the mood of this point of the run (see core.js); focus: where the rider is
  const apply = (m, focus) => {
    const now = performance.now() / 1000; // a real clock: the clock of the scene stands still with reduced motion
    U.uZenith.value.copy(m.zen);
    U.uHorizon.value.copy(m.hor);
    U.uMid.value.copy(m.mid);
    U.uAnti.value.copy(m.anti);
    U.uSunDir.value.copy(m.sunDir);
    U.uSunGlow.value.copy(m.sun).multiplyScalar(m.glow);
    U.uSunW.value.copy(m.lightDir);
    U.uSparkCol.value.copy(m.lightCol).multiplyScalar(m.lightI * 0.9);
    U.uLamp.value = m.lamp;
    const glow = (1 - smooth(m.el, 1, 8)) * smooth(m.el, -10, -4) * ALPEN;
    U.uAlpen.value.set(m.sun.r * glow, m.sun.g * glow, m.sun.b * glow, glow > 0.001 ? focus.y + lerp(30, 210, 1 - smooth(m.el, -6, 2)) : 1e6);
    own.uNight.value = m.night;
    own.uAurora.value = m.aur;
    const direct = (m.lightI * Math.max(m.lightDir.y, 0.1)) / Math.PI;
    own.uGround.value.copy(m.anti).multiplyScalar(0.5).add(m.zen).add(tmp.copy(m.lightCol).multiplyScalar(direct)).multiplyScalar(0.55);
    own.uCloudLit.value.copy(m.sun).multiplyScalar(0.7 * m.glow).add(m.hor).multiplyScalar(1.05);
    own.uCloudDark.value.copy(m.zen).lerp(m.anti, 0.55).multiplyScalar(0.85);
    sun.color.copy(m.lightCol);
    sun.intensity = m.lightI;
    bounce.color.copy(m.lightCol);
    bounce.intensity = m.lightI * Math.max(m.lightDir.y, 0.1) * BOUNCE;
    // The shadow box follows the rider in steps of one shadow pixel, so shadow edges do not crawl
    right.crossVectors(UP, m.lightDir).normalize();
    up.crossVectors(m.lightDir, right);
    const px = (2 * REACH) / sun.shadow.mapSize.x;
    snap.copy(right).multiplyScalar(Math.round(focus.dot(right) / px) * px).addScaledVector(up, Math.round(focus.dot(up) / px) * px).addScaledVector(m.lightDir, focus.dot(m.lightDir));
    sun.target.position.copy(snap);
    sun.position.copy(snap).addScaledVector(m.lightDir, 260);
    U.uFocus.value.copy(snap);
    // New light from the sky only when the hour has really changed, and not more than a few times a second
    if (!env || (Math.abs(m.t - envT) > 0.012 && now - envAt > 0.25)) {
      const next = pmrem.fromScene(envScene, 0, 0.1, 10);
      scene.environment = next.texture;
      env?.dispose();
      env = next;
      envT = m.t;
      envAt = now;
    }
  };
  return { dome, sun, apply, setShadows, REACH };
}
