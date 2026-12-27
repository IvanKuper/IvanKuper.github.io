// The camera's "film": the scene is drawn into a high-range picture first, then finished in a few full-screen steps.
// Soft contact shadows (ambient occlusion), fog that thickens down in the valley and glows toward the sun, light shafts,
// a little depth of field and motion blur, bloom, film-like tone curve, colour grade and grain.
// Each quality tier switches steps off, so a weak phone runs only the cheap ones.
import * as THREE from "three";
import { U, SKY_GLSL } from "./core.js";

// dpr: most pixels per CSS pixel, pixels: most pixels in the whole picture. msaa: edge smoothing samples. aux: ambient occlusion and light shafts. shadow: size of the shadow map.
export const TIERS = [
  { dpr: 2, pixels: 2.1e6, msaa: 4, aux: true, dof: true, blur: true, bloom: 4, shadow: 4096 },
  { dpr: 1.5, pixels: 1.6e6, msaa: 4, aux: true, dof: false, blur: false, bloom: 4, shadow: 2048 },
  { dpr: 1.25, pixels: 1.2e6, msaa: 2, aux: false, dof: false, blur: false, bloom: 3, shadow: 1024 }, // phones start here: real shadows, small
  { dpr: 1.25, pixels: 1.2e6, msaa: 2, aux: false, dof: false, blur: false, bloom: 3, shadow: 0 },
  { dpr: 1, pixels: 0.7e6, msaa: 0, aux: false, dof: false, blur: false, bloom: 0, shadow: 0 },
];

const VS = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
// uProj: 1/P00, 1/P11, P20, P21 of the camera projection: turns a screen point and its distance into a place in front of the eye
const COMMON = `varying vec2 vUv; uniform sampler2D tDepth; uniform sampler2D tColor; uniform sampler2D tHalf; uniform mat4 uCamWorld; uniform vec4 uProj; uniform vec2 uNF; uniform vec2 uPx; uniform float uAspect;
  float eyeZ(float depth) { return uNF.x * uNF.y / (uNF.y - depth * (uNF.y - uNF.x)); }
  vec3 vpos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0 + uProj.zw) * uProj.xy * z, -z); }
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;
// Fog lies in layers: thick down in the valley, thin above. uFog: density, height where it is thickest, how fast it thins.
// And the air itself is not clear: range behind range, far slopes take the colour of the sky (uAir: how fast, per metre).
const FOG = `${SKY_GLSL} uniform vec3 uCamPos; uniform vec3 uFog; uniform float uAir;
  vec3 fogged(vec3 col, vec2 uv, float z) {
    vec3 ray = (uCamWorld * vec4(vpos(uv, z), 1.0)).xyz - uCamPos;
    float dist = length(ray);
    vec3 dir = ray / dist;
    float k = uFog.z * dir.y * dist;
    float along = abs(k) > 0.001 ? (1.0 - exp(-k)) / k : 1.0;
    float f = 1.0 - exp(-uFog.x * exp(-uFog.z * (uCamPos.y - uFog.y)) * dist * along);
    vec3 haze = skyGrad(normalize(vec3(dir.x, 0.03 + max(dir.y, 0.0) * 0.3, dir.z)));
    col = mix(col, mix(haze, uZenith * 1.5 + uAnti * 0.35, 0.45), (1.0 - exp(-dist * uAir)) * 0.9);
    return mix(col, haze, clamp(f, 0.0, 1.0));
  }
`;
// Half-size working copy of the picture: colour with fog, and in alpha the distance of each point from the eye.
// Everything soft (bloom, depth of field, ambient occlusion, light shafts) is worked out from this small picture.
const PREP = `${COMMON} ${FOG}
  void main() {
    vec3 col = texture2D(tColor, vUv).rgb;
    float d = texture2D(tDepth, vUv + uPx * 0.5).x;
    float z = d >= 1.0 ? 60000.0 : eyeZ(d);
    gl_FragColor = vec4(d >= 1.0 ? col : fogged(col, vUv, z), z);
  }`;
// Red: how open each point is to the sky (corners and contact lines get darker). Green: light shafts.
const AUX = `${COMMON} uniform float uScale; uniform vec3 uSunUv;
  void main() {
    float z = texture2D(tHalf, vUv).a;
    float ao = 1.0;
    float fade = 1.0 - smoothstep(60.0, 160.0, z);
    if (fade > 0.0) {
      vec3 p = vpos(vUv, z);
      vec3 r = vpos(vUv + vec2(uPx.x, 0.0), texture2D(tHalf, vUv + vec2(uPx.x, 0.0)).a) - p;
      vec3 l = p - vpos(vUv - vec2(uPx.x, 0.0), texture2D(tHalf, vUv - vec2(uPx.x, 0.0)).a);
      vec3 u = vpos(vUv + vec2(0.0, uPx.y), texture2D(tHalf, vUv + vec2(0.0, uPx.y)).a) - p;
      vec3 b = p - vpos(vUv - vec2(0.0, uPx.y), texture2D(tHalf, vUv - vec2(0.0, uPx.y)).a);
      vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
      float rad = 0.8 + z * 0.012;
      float ruv = min(rad * uScale / z, 0.08);
      float a0 = ign(gl_FragCoord.xy) * 6.2832;
      float occ = 0.0;
      for (int i = 0; i < 8; i++) {
        float a = a0 + float(i) * 2.39996;
        vec2 uv = vUv + vec2(cos(a) / uAspect, sin(a)) * ruv * sqrt((float(i) + 0.5) / 8.0);
        vec3 v = vpos(uv, texture2D(tHalf, uv).a) - p;
        float vv = dot(v, v);
        occ += max(dot(v, n) - 0.05 - 0.004 * z, 0.0) / (vv + 0.06) * step(vv, rad * rad * 2.2);
      }
      ao = mix(1.0, clamp(1.0 - occ * 0.16, 0.0, 1.0), fade);
    }
    // Light shafts: walk toward the sun on screen and count how much open sky is on the way
    float rays = 0.0;
    if (uSunUv.z > 0.0) {
      vec2 to = uSunUv.xy - vUv;
      vec2 stp = to * (0.9 / 14.0);
      vec2 uv = vUv + stp * ign(gl_FragCoord.xy + 7.0);
      float w = 1.0; float tot = 0.0;
      for (int i = 0; i < 14; i++) {
        float open = step(50000.0, texture2D(tHalf, uv).a);
        rays += open * w * smoothstep(0.5, 0.0, length((uSunUv.xy - uv) * vec2(uAspect, 1.0)));
        tot += w; w *= 0.93; uv += stp;
      }
      rays = rays / tot * smoothstep(1.5, 0.15, length(to * vec2(uAspect, 1.0))) * uSunUv.z;
    }
    gl_FragColor = vec4(ao, rays, 0.0, 1.0);
  }`;
// Far things go soft while the rider stays sharp. Samples that are themselves sharp are not smeared into the blur.
const DOF = `${COMMON} uniform vec3 uDof;
  float coc(float z) { return clamp((z - uDof.x) / uDof.y, 0.0, 1.0); }
  void main() {
    vec4 c0 = texture2D(tHalf, vUv);
    float k0 = coc(c0.a);
    vec3 sum = c0.rgb;
    float tot = 1.0;
    if (k0 > 0.02) {
      float a0 = ign(gl_FragCoord.xy) * 6.2832;
      for (int i = 0; i < 10; i++) {
        float r = sqrt((float(i) + 0.5) / 10.0);
        float a = a0 + float(i) * 2.39996;
        vec4 c = texture2D(tHalf, vUv + vec2(cos(a), sin(a)) * r * k0 * uDof.z * uPx);
        float w = smoothstep(0.0, 0.25, coc(c.a) - r * k0 * 0.5 + 0.1);
        sum += c.rgb * w;
        tot += w;
      }
    }
    gl_FragColor = vec4(sum / tot, k0);
  }`;
const BRIGHT = `${COMMON} uniform float uExposure; uniform float uThreshold;
  vec3 pick(vec2 uv) {
    vec3 c = min(texture2D(tHalf, uv).rgb * uExposure, vec3(24.0));
    float l = max(c.r, max(c.g, c.b));
    return c * (max(l - uThreshold, 0.0) / max(l, 0.001)) / (1.0 + l * 0.12);
  }
  void main() { gl_FragColor = vec4(0.25 * (pick(vUv + uPx) + pick(vUv - uPx) + pick(vUv + uPx * vec2(1.0, -1.0)) + pick(vUv + uPx * vec2(-1.0, 1.0))), 1.0); }`;
const DOWN = `${COMMON}
  void main() {
    vec3 c = texture2D(tColor, vUv).rgb * 4.0 + texture2D(tColor, vUv + uPx).rgb + texture2D(tColor, vUv - uPx).rgb + texture2D(tColor, vUv + uPx * vec2(1.0, -1.0)).rgb + texture2D(tColor, vUv + uPx * vec2(-1.0, 1.0)).rgb;
    gl_FragColor = vec4(c / 8.0, 1.0);
  }`;
const UP = `${COMMON}
  void main() {
    vec3 c = texture2D(tColor, vUv + uPx).rgb + texture2D(tColor, vUv - uPx).rgb + texture2D(tColor, vUv + uPx * vec2(1.0, -1.0)).rgb + texture2D(tColor, vUv + uPx * vec2(-1.0, 1.0)).rgb;
    gl_FragColor = vec4(c * 0.25, 1.0);
  }`;
// The one full-size step: ambient occlusion, fog and light shafts go onto the sharp picture, speed streaks it a little
// (the rider, who travels with the camera, stays crisp), the soft copy is blended in with distance, bloom is added,
// and the result goes through a film-like tone curve, a colour grade and a little grain.
const FINAL = `${COMMON} ${FOG} uniform sampler2D tBloom; uniform sampler2D tAux; uniform sampler2D tDof; uniform float uExposure; uniform float uBloom; uniform float uGrain; uniform float uSeed;
  uniform vec3 uRayCol; uniform vec3 uDof; uniform mat4 uPrevVP; uniform vec3 uRider; uniform float uShutter;
  vec3 curve(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
  vec3 film(vec3 c) {
    c = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
    c = curve(c);
    return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
  }
  void main() {
    float d = texture2D(tDepth, vUv).x;
    float z = d >= 1.0 ? 60000.0 : eyeZ(d);
    vec3 c = texture2D(tColor, vUv).rgb;
    #ifdef BLUR
    if (uShutter > 0.0) {
      vec4 prev = uPrevVP * (uCamWorld * vec4(vpos(vUv, min(z, 8000.0)), 1.0));
      vec2 vel = (vUv - (prev.xy / prev.w * 0.5 + 0.5)) * uShutter;
      vel *= smoothstep(uRider.z * 0.8, uRider.z * 2.0, length((vUv - uRider.xy) * vec2(uAspect, 1.0))) * step(0.0, prev.w);
      float len = length(vel);
      if (len > 0.0007) {
        vel *= min(1.0, 0.012 / len);
        float j = ign(gl_FragCoord.xy) - 0.5;
        for (int i = 0; i < 4; i++) c += texture2D(tColor, vUv + vel * ((float(i) + j + 0.5) / 4.0 - 0.5)).rgb;
        c *= 0.2;
      }
    }
    #endif
    #ifdef AUX
      vec2 aux = texture2D(tAux, vUv).xy;
    #else
      vec2 aux = vec2(1.0, 0.0);
    #endif
    if (d < 1.0) c = fogged(c * mix(vec3(0.42, 0.5, 0.74), vec3(1.0), aux.x), vUv, z);
    #ifdef DOF
      c = mix(c, texture2D(tDof, vUv).rgb, smoothstep(0.04, 0.45, clamp((z - uDof.x) / uDof.y, 0.0, 1.0)) * step(0.3, uDof.z));
    #endif
    c = (c + uRayCol * aux.y) * uExposure + texture2D(tBloom, vUv).rgb * uBloom;
    vec2 q = vUv - 0.5;
    c *= 1.0 - dot(q, q) * 0.35;
    c = film(c * 1.25);
    // Grade: a touch more colour, a soft S-curve, cool shadows and warm highlights
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, 1.1);
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
    c *= mix(vec3(0.95, 1.0, 1.07), vec3(1.03, 1.0, 0.96), smoothstep(0.15, 0.85, l));
    c = clamp(c, 0.0, 1.0);
    c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    c += (ign(gl_FragCoord.xy + uSeed) - 0.5) * uGrain;
    gl_FragColor = vec4(c, 1.0);
  }`;

// Soft shadow edges. Each look into the shadow map is blended between the four nearest points of the map, so an edge is a
// smooth ramp and not a row of steps; four such looks, turned differently on every pixel, widen it into a penumbra.
// A small map (phones) gets one blended look. If a later three.js words this part differently, nothing changes.
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment
  .replace(
    "float getShadow(",
    `float softCompare( sampler2D depths, vec2 size, vec2 uv, float compare ) {
      vec2 st = uv * size - 0.5;
      vec2 f = fract( st );
      vec2 base = ( floor( st ) + 0.5 ) / size;
      vec2 t = 1.0 / size;
      return mix( mix( texture2DCompare( depths, base, compare ), texture2DCompare( depths, base + vec2( t.x, 0.0 ), compare ), f.x ),
        mix( texture2DCompare( depths, base + vec2( 0.0, t.y ), compare ), texture2DCompare( depths, base + t, compare ), f.x ), f.y );
    }
    float getShadow(`
  )
  .replace(
    /#if defined\( SHADOWMAP_TYPE_PCF \)[\s\S]*?#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \)/,
    `#if defined( SHADOWMAP_TYPE_PCF )
    if ( shadowMapSize.x < 1500.0 ) {
      shadow = softCompare( shadowMap, shadowMapSize, shadowCoord.xy, shadowCoord.z );
    } else {
      float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2832;
      vec2 rx = vec2( cos( turn ), sin( turn ) ) * shadowRadius / shadowMapSize;
      vec2 ry = vec2( - rx.y, rx.x );
      // Under a low sun one step up the shadow map is many steps along the ground: the pattern is squeezed that way, so long shadows keep clean edges
      #if NUM_DIR_LIGHTS > 0
        vec2 sq = vec2( 1.0, clamp( dot( directionalLights[ 0 ].direction, ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ), 0.2, 1.0 ) );
      #else
        vec2 sq = vec2( 1.0 );
      #endif
      shadow = ( softCompare( shadowMap, shadowMapSize, shadowCoord.xy + ( rx * 0.9 + ry * 0.2 ) * sq, shadowCoord.z ) +
        softCompare( shadowMap, shadowMapSize, shadowCoord.xy + ( ry * 0.55 - rx * 0.75 ) * sq, shadowCoord.z ) +
        softCompare( shadowMap, shadowMapSize, shadowCoord.xy + ( rx * 0.2 - ry * 0.95 ) * sq, shadowCoord.z ) +
        softCompare( shadowMap, shadowMapSize, shadowCoord.xy - ( rx * 0.35 + ry * 0.5 ) * sq, shadowCoord.z ) ) * 0.25;
    }
  #elif defined( SHADOWMAP_TYPE_PCF_SOFT )`
  );

export function makePost(renderer) {
  const half = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
  const TYPE = half ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const tri = new THREE.BufferGeometry();
  tri.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  tri.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(tri);
  quad.frustumCulled = false;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // Shared by every step
  const base = {
    tDepth: { value: null }, tColor: { value: null }, tHalf: { value: null }, uCamWorld: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Vector4() },
    uNF: { value: new THREE.Vector2() }, uAspect: { value: 1 }, uExposure: { value: 1 }, uCamPos: { value: new THREE.Vector3() }, uFog: { value: new THREE.Vector3() }, uAir: { value: 0 },
    uDof: { value: new THREE.Vector3() }, ...U,
  };
  const step = (fragmentShader, uniforms = {}, extra = {}) =>
    new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, uniforms: { ...base, uPx: { value: new THREE.Vector2() }, ...uniforms }, ...extra });
  const prep = step(PREP);
  const aux = step(AUX, { uScale: { value: 1 }, uSunUv: { value: new THREE.Vector3() } });
  const dof = step(DOF);
  const bright = step(BRIGHT, { uThreshold: { value: 1.6 } });
  const down = step(DOWN, { tColor: { value: null } });
  const up = step(UP, { tColor: { value: null } }, { blending: THREE.AdditiveBlending, transparent: true });
  const final = step(FINAL, {
    tBloom: { value: null }, tAux: { value: null }, tDof: { value: null }, uBloom: { value: 0 }, uGrain: { value: 0.022 }, uSeed: { value: 0 },
    uRayCol: { value: new THREE.Color() }, uPrevVP: { value: new THREE.Matrix4() }, uRider: { value: new THREE.Vector3(0.5, 0.5, 0.1) }, uShutter: { value: 0 },
  });
  const black = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  black.needsUpdate = true;

  let tier = TIERS[0];
  let W = 0, H = 0;
  let rtScene, rtHalf, rtAux, rtDof;
  let levels = [];
  const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: TYPE, depthBuffer: false, ...o });
  const build = () => {
    for (const rt of [rtScene, rtHalf, rtAux, rtDof, ...levels]) rt?.dispose();
    rtScene?.depthTexture?.dispose();
    rtScene = target(W, H, { samples: tier.msaa, depthBuffer: true, depthTexture: new THREE.DepthTexture(W, H) });
    const soft = tier.aux || tier.dof || tier.bloom;
    rtHalf = soft ? target(W >> 1, H >> 1) : null;
    rtAux = tier.aux ? target(W >> 1, H >> 1, { type: THREE.UnsignedByteType }) : null;
    rtDof = tier.dof ? target(W >> 1, H >> 1) : null;
    levels = [];
    for (let i = 0; i < tier.bloom; i++) levels.push(target(W >> (i + 2), H >> (i + 2)));
    final.defines = { ...(tier.aux && { AUX: 1 }), ...(tier.dof && { DOF: 1 }), ...(tier.blur && { BLUR: 1 }) };
    final.needsUpdate = true;
    base.tDepth.value = rtScene.depthTexture;
    base.tColor.value = rtScene.texture;
    base.tHalf.value = rtHalf?.texture ?? black;
    base.uAspect.value = W / H;
    final.uniforms.tAux.value = rtAux?.texture ?? black;
    final.uniforms.tDof.value = rtDof?.texture ?? black;
    final.uniforms.tBloom.value = levels.length ? levels[0].texture : black;
  };
  const draw = (material, to, px) => {
    if (px) material.uniforms.uPx.value.set(1 / px.width, 1 / px.height);
    quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(quad, cam);
  };
  const chain = (material, to, from) => {
    material.uniforms.tColor.value = from.texture;
    draw(material, to, from);
  };
  const vp = new THREE.Matrix4();
  let hasPrev = false;

  return {
    get target() { return rtScene; },
    setTier(t) { tier = t; if (W) build(); },
    setSize(w, h) { if (w !== W || h !== H) { W = w; H = h; build(); hasPrev = false; } },
    // fx: exposure, fog [density, base height, thinning], air (haze of distance, per metre), sun [u, v, strength], rayCol, dof [focus start, range, pixels],
    // shutter (0 = no motion blur), rider [u, v, radius], bloom, seed (changes the grain)
    render(scene, camera, fx) {
      renderer.setRenderTarget(rtScene);
      renderer.render(scene, camera);
      const P = camera.projectionMatrix.elements;
      base.uProj.value.set(1 / P[0], 1 / P[5], P[8], P[9]);
      base.uCamWorld.value.copy(camera.matrixWorld);
      base.uNF.value.set(camera.near, camera.far);
      base.uExposure.value = fx.exposure;
      base.uCamPos.value.copy(camera.position);
      base.uFog.value.fromArray(fx.fog);
      base.uAir.value = fx.air;
      base.uDof.value.fromArray(fx.dof);
      const full = { width: W, height: H };
      if (rtHalf) draw(prep, rtHalf, full);
      if (rtAux) {
        aux.uniforms.uScale.value = P[5] * 0.5;
        aux.uniforms.uSunUv.value.fromArray(fx.sun);
        draw(aux, rtAux, rtHalf);
      }
      if (rtDof && fx.dof[2] > 0.3) draw(dof, rtDof, full);
      if (levels.length) {
        draw(bright, levels[0], rtHalf);
        for (let i = 1; i < levels.length; i++) chain(down, levels[i], levels[i - 1]);
        renderer.autoClear = false;
        for (let i = levels.length - 1; i > 0; i--) chain(up, levels[i - 1], levels[i]);
        renderer.autoClear = true;
      }
      vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      final.uniforms.uShutter.value = hasPrev ? fx.shutter : 0;
      final.uniforms.uRider.value.fromArray(fx.rider);
      final.uniforms.uRayCol.value.copy(fx.rayCol);
      final.uniforms.uBloom.value = levels.length ? fx.bloom / levels.length : 0;
      final.uniforms.uSeed.value = fx.seed;
      draw(final, null, full);
      final.uniforms.uPrevVP.value.copy(vp);
      hasPrev = true;
    },
  };
}
