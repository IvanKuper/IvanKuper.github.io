// The mountain itself: a fine strip of snow under the run, a wide coarse sheet for the valley walls and far ranges,
// and a painted sheet of soft shadows and lamp light that the snow reads far beyond the reach of the real shadows.
import * as THREE from "three";
import { RUN, pathX, height, pisteEdge, breathe, patch, U, smooth, moodAt, tOf } from "./core.js";

const BOX = { x0: -330, w: 660, d0: -160, l: 1980 }; // the part of the world the painted sheet covers

// The small relief of snow, drawn once by the graphics card into two pictures that repeat without a seam.
// Fine (laid over 11 m): what the wind does to a crust: sharp-topped ridges lying along it, plates with one crisp edge,
// lumps, grain. Broad (laid over 53 m): pillows, a few long crests, mounds over buried stones.
// Red and green: the slope of the surface along and across the wind. Blue: its height.
const GMAX = 30; // the steepest slope a picture can hold, in heights per tile
const RELIEF = `
  varying vec2 vUv; uniform float uPx; uniform float uBroad;
  float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  // Smooth noise that repeats after per cells
  float pn(vec2 p, vec2 per) {
    vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    #define G(o) (dot(vec2(cos(6.2832 * hash12(mod(i + o, per) + 0.5)), sin(6.2832 * hash12(mod(i + o, per) + 0.5))), f - o))
    return mix(mix(G(vec2(0.0, 0.0)), G(vec2(1.0, 0.0)), u.x), mix(G(vec2(0.0, 1.0)), G(vec2(1.0, 1.0)), u.x), u.y) * 0.72 + 0.5;
  }
  float lumps(vec2 p, float n, float share) {
    vec2 g = p * n, i = floor(g), f = fract(g);
    float h = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = vec2(float(x), float(y)), id = mod(i + c, n);
      if (hash12(id + 31.7) > share) continue;
      float r = 0.14 + 0.3 * hash12(id + 12.1);
      float d = length(c + vec2(hash12(id + 1.3), hash12(id + 7.9)) - f) / r;
      h = max(h, pow(max(1.0 - d * d, 0.0), 1.3) * (0.45 + 0.55 * hash12(id + 3.3)));
    }
    return h;
  }
  float fine(vec2 p) {
    vec2 q = p + (vec2(pn(p * 3.0 + 3.1, vec2(3.0)), pn(p * 3.0 + 9.7, vec2(3.0))) - 0.5) * 0.17;
    float r1 = 1.0 - abs(2.0 * pn(q * vec2(5.0, 11.0), vec2(5.0, 11.0)) - 1.0);
    float r2 = 1.0 - abs(2.0 * pn(q * vec2(11.0, 23.0) + 5.3, vec2(11.0, 23.0)) - 1.0);
    float field = smoothstep(0.36, 0.6, pn(p * 2.0 + 77.0, vec2(2.0))); // ridges come in fields, with smooth snow between them
    float ridges = (pow(r1, 2.2) * 0.6 + r2 * r2 * 0.15) * (0.12 + 0.88 * field);
    float plate = smoothstep(0.46, 0.58, pn(q * vec2(4.0, 7.0) + 21.7, vec2(4.0, 7.0))) * 0.12 * (1.0 - field * 0.7);
    return ridges + plate + pn(p * 3.0 + 40.0, vec2(3.0)) * 0.3 + lumps(p, 9.0, 0.3) * 0.34 + pn(p * 64.0, vec2(64.0)) * 0.03;
  }
  float broad(vec2 p) {
    vec2 q = p + (vec2(pn(p * 2.0 + 1.7, vec2(2.0)), pn(p * 2.0 + 6.2, vec2(2.0))) - 0.5) * 0.3;
    float r = 1.0 - abs(2.0 * pn(q * vec2(4.0, 6.0) + 31.0, vec2(4.0, 6.0)) - 1.0);
    float crest = pow(r, 3.0) * 0.36 * smoothstep(0.35, 0.65, pn(p * 3.0 + 50.0, vec2(3.0)));
    return pn(q * 3.0 + 12.0, vec2(3.0)) * 0.55 + pn(q * 7.0 + 3.0, vec2(7.0)) * 0.2 + crest + lumps(p, 7.0, 0.24) * 0.3;
  }
  float height(vec2 p) { return uBroad > 0.5 ? broad(p) : fine(p); }
  void main() {
    float h = height(vUv);
    vec2 g = vec2(height(vUv + vec2(uPx, 0.0)) - height(vUv - vec2(uPx, 0.0)), height(vUv + vec2(0.0, uPx)) - height(vUv - vec2(0.0, uPx))) / (2.0 * uPx);
    gl_FragColor = vec4(clamp(0.5 + g / ${(2 * GMAX).toFixed(1)}, 0.0, 1.0), clamp(h / 1.35, 0.0, 1.0), 1.0);
  }`;
// What a day of riding leaves on a groomed piste, 26 m wide and 48 m long, repeating down the run: carved lines that
// cross each other (a thin deep groove at the top of each turn, a lip of thrown snow outside it, a wide faint mark where
// the board ran flat between two turns), a few scraped arcs where somebody braked, and small piles of loose snow.
// Red and green: slope across and along the run. Blue: height. Alpha: where the corduroy has been wiped out.
const PISTE = `
  varying vec2 vUv; uniform vec2 uPx;
  const float L = 48.0, W = 26.0;
  float hash11(float n) { return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
  float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  vec2 surface(vec2 uv) {
    float s = (uv.x - 0.5) * W, d = uv.y * L, h = 0.0, wipe = 0.0;
    for (int i = 0; i < 17; i++) {
      float k = float(i);
      bool skid = i > 13; // the last three are scraped arcs, wide and shallow
      float n = 1.0 + floor(hash11(k) * 3.0);
      float amp = mix(4.6, 1.7, (n - 1.0) * 0.5) * (0.7 + 0.6 * hash11(k + 0.1));
      float mid = (hash11(k + 0.2) - 0.5) * 2.0 * (11.0 - amp);
      float a = 6.2832 * (n * uv.y + hash11(k + 0.3));
      float slope = amp * 6.2832 * n / L * cos(a), inv = inversesqrt(1.0 + slope * slope);
      float x = (s - mid - amp * sin(a)) * inv;
      float top = sin(a) * sin(a), xo = x * sign(sin(a)), age = 0.3 + 0.7 * hash11(k + 0.5);
      if (skid) {
        // (only around the top of the turn, where the rider threw the board across)
        float on = smoothstep(0.55, 0.9, top) * step(0.0, sin(a + k)) * age;
        float g = exp(-x * x / 0.3) * on, l = exp(-pow((xo - 0.95) / 0.22, 2.0)) * on;
        h += 0.035 * l - 0.012 * g;
        wipe = max(wipe, max(g, l));
      } else {
        float w = mix(0.12, 0.055, top);
        float g = exp(-x * x / (w * w)), l = exp(-pow((xo - 2.2 * w - 0.03) / 0.085, 2.0)) * top;
        float fan = smoothstep(0.14, 0.3, xo) * (1.0 - smoothstep(0.4, 1.1, xo)) * top * hash12(floor(vec2(s, d) * 9.0));
        h += (0.021 * l + 0.009 * fan - mix(0.007, 0.03, top) * g) * age;
        wipe = max(wipe, (g + 0.8 * l + 0.5 * fan) * age);
      }
    }
    // Piles of loose snow, more of them toward the sides, where it gets pushed
    vec2 g = vec2(s, d) / 1.6, id0 = floor(g), f = fract(g);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = vec2(float(x), float(y)), id = id0 + c;
      id.y = mod(id.y, L / 1.6);
      if (hash12(id + 31.7) > 0.12 + 0.3 * smoothstep(3.0, 10.0, abs(s))) continue;
      float r = 0.12 + 0.2 * hash12(id + 12.1);
      float e = length(c + vec2(hash12(id + 1.3), hash12(id + 7.9)) - f) / r;
      float b = pow(max(1.0 - e * e, 0.0), 1.2);
      h += 0.05 * b * (0.4 + 0.6 * hash12(id + 3.3));
      wipe = max(wipe, b);
    }
    return vec2(h, wipe);
  }
  void main() {
    vec2 c = surface(vUv);
    vec2 g = vec2(surface(vUv + vec2(uPx.x, 0.0)).x - surface(vUv - vec2(uPx.x, 0.0)).x, surface(vUv + vec2(0.0, uPx.y)).x - surface(vUv - vec2(0.0, uPx.y)).x) / (2.0 * uPx * vec2(W, L));
    gl_FragColor = vec4(clamp(0.5 + g / 1.2, 0.0, 1.0), clamp((c.x + 0.04) / 0.1, 0.0, 1.0), clamp(c.y, 0.0, 1.0));
  }`;
const bake = (renderer, w, h, fragmentShader, uniforms, anisotropy, wrapS = THREE.RepeatWrapping) => {
  const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS, wrapT: THREE.RepeatWrapping });
  rt.texture.anisotropy = Math.min(anisotropy, renderer.capabilities.getMaxAnisotropy());
  const tri = new THREE.BufferGeometry();
  tri.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  tri.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(tri, material);
  mesh.frustumCulled = false;
  renderer.setRenderTarget(rt);
  renderer.render(mesh, new THREE.Camera());
  renderer.setRenderTarget(null);
  tri.dispose();
  material.dispose();
  return rt.texture;
};
// (the fine picture is left to blur with distance: seen flat from afar, its ridges would turn into pencil lines)
const bakeRelief = (renderer, size, broad) => bake(renderer, size, size, RELIEF, { uPx: { value: 1 / size }, uBroad: { value: broad ? 1 : 0 } }, broad ? 8 : 2);
const bakePiste = (renderer, w) => bake(renderer, w, w * 2, PISTE, { uPx: { value: new THREE.Vector2(1 / w, 0.5 / w) } }, 8, THREE.ClampToEdgeWrapping);

const FAR_FRAG = `
      vec3 wN = normalize(vWN);
      vec2 q = vWPos.xz;
      float cd = length(cameraPosition - vWPos);
      float dRun = -vWPos.z;
      bool ramp = abs(vSide - 500.0) < 1.0;
      float aSide = abs(vSide);
      // The mountains: the mesh gives the big shapes, two looks at the fine relief laid out a few hundred metres wide
      // give them ribs and gullies. Ribs run down the valley walls, where they are the lines water and avalanches cut,
      // and lie level on the peaks that close the valley, where they are the layers of the rock.
      float mount = smoothstep(60.0, 260.0, vWPos.y - uFocus.y + 40.0 + cd * 0.05);
      // (PLAIN: without a graphics card every look into a picture is slow, and at that size of picture none of it would show)
      #ifdef PLAIN
        vec4 tm = vec4(0.5, 0.5, 0.42, 0.0), tn = tm;
      #else
        vec4 tm = texture2D(uRelief, q / 640.0 + 0.37);
        vec4 tn = texture2D(uRelief, vec2(q.y, -q.x) / 270.0);
      #endif
      vec2 gm = ((tm.xy - 0.5) * 2.1 + vec2(-(tn.y - 0.5), tn.x - 0.5) * 1.1) * mount;
      wN = normalize(wN + vec3(-gm.x, 0.0, -gm.y));
      // Bare rock where the mountain is too steep to hold snow; on a face the ribs stand out as rock and the gullies between them keep their snow
      float rock = 1.0 - smoothstep(0.6, 0.7, wN.y + (vnoise2(q * 0.02) - 0.5) * 0.2 * (1.0 - mount) + (vnoise2(q * 0.21) - 0.5) * 0.1 - (tm.z * 0.7 + tn.z * 0.3 - 0.42) * 0.5 * mount);
      normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
      // Rock in layers that lie a little tilted: slate with bands of warmer stone
      float layer = vnoise2(vec2(vWPos.y * 0.06 + dot(q, vec2(0.004, 0.0027)) + tm.z * 2.4, 0.5));
      vec3 rockCol = mix(vec3(0.105, 0.1, 0.115), vec3(0.3, 0.25, 0.215), smoothstep(0.25, 0.75, layer)) * (0.7 + 0.6 * vnoise2(q * 0.11 + vWPos.y * 0.21));
      diffuseColor.rgb = mix(vec3(0.9, 0.93, 0.98), rockCol, rock);
      roughnessFactor = mix(0.86, 0.97, rock);
`;
const NEAR_FRAG = `
      vec3 wN = normalize(vWN);
      vec2 q = vWPos.xz;
      float cd = length(cameraPosition - vWPos);
      float dRun = -vWPos.z;
      bool ramp = abs(vSide - 500.0) < 1.0;
      float aSide = abs(vSide);
      // (the hills beside the run are never steep enough for bare rock; the far sheet has its own, simpler shader: see FAR)
      const float rock = 0.0;
      // The groomed piste ends at a line that wavers a little, as the machine left it (pisteEdge in core.js). e: metres outside that line.
      float pdx = 0.264 * cos(dRun * 0.012) + 0.279 * cos(dRun * 0.031 + 1.0); // the way the run turns here
      float e = aSide - (12.3 + 0.5 * sin(dRun * 0.11) + 0.28 * sin(dRun * 0.31 + 1.0));
      float groomed = ramp ? 1.0 : 1.0 - smoothstep(-0.12, 0.12, e);
      float nearK = 1.0 - smoothstep(30.0, 90.0, cd);
      // Wind-worked snow at two sizes: ridges and lumps a step across, pillows and crests a few metres across
      vec2 u1 = vec2(0.8192 * q.x - 0.5736 * q.y, 0.5736 * q.x + 0.8192 * q.y) / 11.0;
      vec2 u2 = vec2(0.9397 * q.x + 0.342 * q.y, -0.342 * q.x + 0.9397 * q.y) / 53.0;
      #ifdef PLAIN
        vec4 t1 = vec4(0.5, 0.5, 0.4, 0.0), t2 = t1;
      #else
        vec4 t1 = texture2D(uRelief, u1);
        vec4 t2 = texture2D(uDrift, u2);
      #endif
      // (on the piste the machine has pressed all of it flat, but for a trace; on the bank beside it the lumps lie thickest)
      float wild1 = mix(1.0 + 0.7 * exp(-pow((e - 0.6) / 0.7, 2.0)), 0.09, groomed), wild2 = mix(0.3 + 0.2 * nearK, 0.1, groomed);
      vec2 g1 = (t1.xy - 0.5) * (1.09 * wild1), g2 = (t2.xy - 0.5) * wild2;
      vec2 grad = vec2(0.8192 * g1.x + 0.5736 * g1.y, -0.5736 * g1.x + 0.8192 * g1.y) + vec2(0.9397 * g2.x - 0.342 * g2.y, 0.342 * g2.x + 0.9397 * g2.y);
      // Each ridge throws its own small shadow when the sun is low: one more look at the height, a step toward the light
      float sl = length(uSunW.xz) + 0.0001;
      vec2 toSun = vec2(0.8192 * uSunW.x - 0.5736 * uSunW.z, 0.5736 * uSunW.x + 0.8192 * uSunW.z) / sl;
      #ifdef PLAIN
        float rise = -1.0;
      #else
        float rise = (texture2D(uRelief, u1 + toSun * (0.3 / 11.0)).z - t1.z) * 1.35 - uSunW.y / sl * 1.5;
      #endif
      float micro = 1.0 - smoothstep(0.0, 0.22, rise) * min(wild1, 1.0) * nearK;
      // gs, gd: slopes across and along the run, of everything that follows the run
      float gs = 0.0, gd = 0.0, groove = 0.0, lip = 0.0, cord = 0.0;
      float lineK = (1.0 - smoothstep(35.0, 85.0, cd)) * step(aSide, 60.0);
      // The marks of the day (see PISTE above). At the top of the run the rider has first tracks on fresh corduroy;
      // the further down, the later in the day, the more the piste has been ridden.
      #ifdef PLAIN
        vec4 tp = vec4(0.5, 0.5, 0.42, 0.0);
      #else
        vec4 tp = texture2D(uPiste, vec2(vSide / 26.0 + 0.5, dRun / 48.0));
      #endif
      float busy = groomed * (0.4 + 0.6 * smoothstep(150.0, 800.0, dRun)) * (ramp ? 0.0 : 1.0);
      gs += (tp.x - 0.5) * 1.8 * busy;
      gd += (tp.y - 0.5) * 1.8 * busy;
      float wiped = tp.a * busy, pressed = clamp((0.4 - tp.z) * 5.0, 0.0, 1.0) * busy, loose = clamp((tp.z - 0.44) * 3.0, 0.0, 1.0) * busy;
      // Snow the wind has laid over the piste since the machine passed: there the corduroy is filled in
      float drifted = smoothstep(0.42, 0.72, t2.z);
      if (!ramp) {
        // Corduroy of the groomed piste: fine lines along the run, gone before they could shimmer
        float cw = vSide * 74.0;
        cord = groomed * (1.0 - 0.7 * drifted) * (1.0 - wiped) * (1.0 - smoothstep(0.3, 1.1, fwidth(cw))) * (1.0 - smoothstep(20.0, 60.0, cd));
        gs += cos(cw) * 0.075 * cord;
        cord *= 0.5 - 0.5 * sin(cw);
        // The seams between two passes of the machine: a low rib every 4.6 m, running down the valley
        float sm = (fract(vSide / 4.6 + 0.5) - 0.5) * 4.6;
        gs += -2.0 * sm / 0.0049 * exp(-sm * sm / 0.0049) * 0.014 * groomed * lineK;
      }
      #ifndef PLAIN
      if (lineK > 0.0 && !ramp && e > 1.0) {
        // Two old tracks in the deep snow beside the piste: wide soft grooves with a low rim, that come and go
        float side2 = vSide > 0.0 ? 1.0 : 0.0;
        float w = 0.05 + 0.014 * side2, a = dRun * w + side2 * 2.4 + 0.7;
        float on = smoothstep(0.0, 0.45, sin(dRun * 0.017 + side2 * 2.7)) * lineK * 0.075;
        float slope = 3.4 * w * cos(a), inv = inversesqrt(1.0 + slope * slope);
        float x = (aSide - 18.8 - 3.4 * sin(a)) * inv;
        float g = exp(-x * x / 0.04);
        float l = exp(-pow((abs(x) - 0.42) / 0.18, 2.0));
        float dh = on * (g * 2.0 * x - 0.55 * l * 2.0 * (abs(x) - 0.42) / 0.81 * sign(x)) / 0.04;
        gs += dh * inv * sign(vSide);
        gd -= dh * slope * inv;
        groove += g * on;
        lip += l * on;
      }
      #endif
      grad += vec2(1.0, pdx) * gs;
      grad.y -= gd;
      wN = normalize(wN + vec3(-grad.x, 0.0, -grad.y));
      normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
      vec3 bk = texture2D(uBake, vec2((vWPos.x - uBakeBox.x) / uBakeBox.y, (-vWPos.z - uBakeBox.z) / uBakeBox.w)).rgb;
      // Near the rider the real shadows take over from the painted ones
      float sh = mix(1.0, bk.r, smoothstep(uShadowR * 0.7, uShadowR, length(vWPos.xz - uFocus.xz)));
      // Loose snow is the whitest. Pressed snow (the piste, the floor of a track) is a shade greyer and bluer, blue
      // gathers in every hollow and at the foot of the bank, and the grooves of the corduroy hold a little shade at any hour.
      float hollow = clamp(smoothstep(0.55, 0.12, t1.z) * min(wild1, 1.0) * nearK + smoothstep(0.5, 0.15, t2.z) * wild2 * 1.3, 0.0, 1.0);
      vec3 snowCol = vec3(0.9, 0.93, 0.98) * mix(vec3(1.0), vec3(0.8, 0.88, 1.0), hollow * 0.6);
      snowCol *= mix(vec3(1.0), vec3(0.9, 0.93, 0.975), groomed * (1.0 - 0.6 * drifted)) * (1.0 - 0.075 * cord);
      snowCol *= mix(vec3(1.0), vec3(0.78, 0.85, 0.97), exp(-pow((e - 0.1) / 0.24, 2.0)) * step(aSide, 60.0));
      snowCol *= mix(vec3(1.0), vec3(0.74, 0.82, 0.96), clamp(groove * 22.0 + pressed, 0.0, 1.0)) * (1.0 + 0.07 * clamp(lip * 22.0 + loose, 0.0, 1.0));
      diffuseColor.rgb = snowCol * mix(vec3(0.4, 0.52, 0.8), vec3(1.0), sh) * mix(vec3(0.5, 0.62, 0.9), vec3(1.0), micro);
      roughnessFactor = 0.86;
`;
const NEAR_FINAL = `
      // Sparkle: every crystal has its own facet and flashes when the light bounces off it into the eye, so the glitter
      // gathers on a path toward the sun and changes as you move. Cells grow with distance: a flash is always a few pixels.
      float lit = smoothstep(0.05, 0.4, dot(reflectedLight.directDiffuse, vec3(0.333))) * (1.0 - rock);
      vec3 vdir = normalize(cameraPosition - vWPos);
      vec3 hv = normalize(vdir + uSunW);
      vec3 hl = normalize(vdir + vec3(0.0, 1.0, 0.0));
      float lod = log2(max(cd, 1.5));
      float l0 = floor(lod);
      float lf = lod - l0;
      float spark = 0.0;
      float sparkL = 0.0;
      for (int i = 0; i < 2; i++) {
        float lv = l0 + float(i);
        vec2 g2 = vWPos.xz * (52.0 / exp2(lv));
        vec2 cell = floor(g2) + lv * 17.0;
        vec2 fr = fract(g2) - 0.5 - (vec2(hash12(cell + 1.3), hash12(cell + 8.1)) - 0.5) * 0.7;
        vec3 facet = normalize(wN + (vec3(hash12(cell + 3.1), hash12(cell + 5.9), hash12(cell + 7.7)) - 0.5) * 0.85);
        // A flash is a round point on the screen, however flat the snow lies to the eye: measured in pixels, not in metres
        vec2 ja = dFdx(g2), jb = dFdy(g2);
        float det = ja.x * jb.y - jb.x * ja.y;
        vec2 px = vec2(fr.x * jb.y - jb.x * fr.y, ja.x * fr.y - fr.x * ja.y) / (abs(det) + 1e-7);
        float dotm = step(0.6, hash12(cell)) * smoothstep(1.7, 0.5, length(px)) * (i == 0 ? 1.0 - lf : lf);
        spark += dotm * pow(max(dot(facet, hv), 0.0), 70.0);
        sparkL += dotm * pow(max(dot(facet, hl), 0.0), 50.0);
      }
      float reach = 1.0 - smoothstep(70.0, 200.0, cd);
      float path = 0.3 + 0.7 * pow(max(dot(wN, hv), 0.0), 8.0);
      outgoingLight += uSparkCol * lit * reach * (spark * path * 7.0 + 0.012 * pow(1.0 - max(dot(wN, vdir), 0.0), 3.0));
      // Snow lets light through: seen against the sun, every crest, lump and lip of loose snow glows from inside
      float crest = clamp(smoothstep(0.5, 0.95, t1.z) * min(wild1, 1.0) * nearK + smoothstep(0.55, 0.9, t2.z) * wild2 + loose, 0.0, 1.0);
      outgoingLight += uSparkCol * diffuseColor.rgb * crest * lit * pow(max(-dot(vdir, uSunW), 0.0), 3.0) * 0.035;
      outgoingLight += vec3(1.0, 0.5, 0.17) * bk.g * (1.0 + bk.g) * max(uLamp, 0.35) * smoothstep(uWave + 8.0, uWave - 8.0, -vWPos.z) * (1.0 - rock) * (1.0 + sparkL * reach * 9.0);
`;
const ALPEN = `      // Last light: the valley is already in shade, the sun still reaches the peaks above a line that climbs as it sets
      if (uAlpen.w < 1e5) {
        float up = smoothstep(uAlpen.w, uAlpen.w + 110.0, vWPos.y + (vnoise2(q * 0.004) - 0.5) * 60.0);
        outgoingLight += uAlpen.rgb * diffuseColor.rgb * up * (0.3 + 0.7 * max(dot(wN, normalize(vec3(uSunDir.x, 0.3, uSunDir.z))), 0.0));
      }
`;

// soft: no graphics card. Then the pictures of the relief are left flat: only preparing their shaders would take seconds.
export async function makeTerrain(scene, { small, soft, renderer }) {
  if (soft) {
    const flat = new THREE.DataTexture(new Uint8Array([128, 128, 128, 0]), 1, 1);
    flat.needsUpdate = true;
    U.uRelief.value = U.uDrift.value = U.uPiste.value = flat; // (never looked at: see PLAIN in the shader)
  } else {
    U.uRelief.value = bakeRelief(renderer, small ? 512 : 1024, false);
    U.uDrift.value = bakeRelief(renderer, 512, true);
    U.uPiste.value = bakePiste(renderer, small ? 512 : 1024);
  }
  await breathe();
  const grid = (nx, nz) => {
    const idx = new Uint32Array(nx * nz * 6);
    let k = 0;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1;
        idx.set([a, b, c, b, c + 1, c], k);
        k += 6;
      }
    return idx;
  };
  const sheet = (pos, side, nx, nz) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
    geo.setIndex(new THREE.BufferAttribute(grid(nx, nz), 1));
    geo.computeVertexNormals();
    return geo;
  };

  // Near strip: follows the run. Its columns follow the edge of the piste exactly, so the bank between groomed and deep
  // snow is a real step with a clean line; cells are a step wide over the drifts beside the piste and grow toward the trees.
  // cols: [metres from the middle line as a share of the half width of the piste, metres added outside its edge]
  const cols = [];
  const IN = small ? 7 : 12;
  for (let k = 0; k <= IN; k++) cols.push([k / IN, 0]);
  for (const b of [0.3, 0.6, 0.9, 1.4, 1.9]) cols.push([1, b]);
  for (let b = 1.9, w = small ? 1.5 : 1.05, k = 0; b + w * 1.5 < 247; k++) cols.push([1, (b += w)]), k > (small ? 14 : 30) && (w *= small ? 1.19 : 1.12);
  cols.push([1, 247]); // 260 m from the middle line: there the far sheet takes over
  const HALF = cols.length - 1;
  const NX = HALF * 2, NZ = small ? 560 : 1000;
  const D0 = -220, D1 = RUN + 240;
  let pos = new Float32Array((NX + 1) * (NZ + 1) * 3);
  let side = new Float32Array((NX + 1) * (NZ + 1));
  let n = 0;
  for (let j = 0; j <= NZ; j++) {
    const d = D0 + ((D1 - D0) * j) / NZ, px = pathX(d), edge = pisteEdge(d);
    for (let i = 0; i <= NX; i++) {
      const c = cols[Math.abs(i - HALF)], dx = Math.sign(i - HALF) * (c[0] * edge + c[1]), x = px + dx;
      pos.set([x, height(x, d), -d], n * 3);
      side[n++] = dx;
    }
    if (j % 20 === 0) await breathe();
  }
  const nearGeo = sheet(pos, side, NX, NZ);
  await breathe();

  // Far sheet: the valley walls, the ranges on both sides and the big peaks that close the valley
  const FX = small ? 120 : 240, FZ = small ? 150 : 300;
  pos = new Float32Array((FX + 1) * (FZ + 1) * 3);
  side = new Float32Array((FX + 1) * (FZ + 1)).fill(999);
  n = 0;
  for (let j = 0; j <= FZ; j++) {
    const d = -1500 + (7000 * j) / FZ;
    const along = smooth(d, D0 - 70, D0) * (1 - smooth(d, D1, D1 + 70));
    for (let i = 0; i <= FX; i++) {
      const x = -2800 + (5600 * i) / FX;
      // Tucked under the near strip, so the two never fight for the same pixels
      const under = along * (1 - smooth(Math.abs(x - pathX(d)), 228, 262)) * 9;
      pos.set([x, height(x, d) - under, -d], n++ * 3);
    }
    if (j % 10 === 0) await breathe();
  }
  const farGeo = sheet(pos, side, FX, FZ);
  await breathe();

  // Painted sheet. Red: how much light reaches the snow (tree and cabin shadows). Green: warm light pools under lamps.
  const cv = document.createElement("canvas");
  cv.width = small ? 256 : 512;
  cv.height = cv.width * 3;
  const g = cv.getContext("2d");
  g.fillStyle = "#f0f";
  g.fillRect(0, 0, cv.width, cv.height);
  const sx = cv.width / BOX.w, sy = cv.height / BOX.l;
  const mood = {};
  const bake = {
    // A soft shadow that falls away from the light of that hour of the run. tall: height of the thing, wide: its width.
    shadow(x, d, tall, wide, dark = 0.5) {
      moodAt(tOf(d), mood);
      const az = (mood.lightAz * Math.PI) / 180;
      const len = Math.min(tall / Math.tan((Math.max(mood.lightEl, 8) * Math.PI) / 180), 34) + wide;
      g.save();
      g.globalCompositeOperation = "multiply";
      g.translate((x - BOX.x0) * sx, (d - BOX.d0) * sy);
      g.scale(sx, sy);
      g.rotate(Math.atan2(-Math.cos(az), -Math.sin(az)));
      g.translate(-wide * 0.5, 0);
      g.scale(len / 2, wide / 2);
      const grad = g.createRadialGradient(1, 0, 0, 1, 0, 1);
      const v = Math.round(255 * (1 - dark));
      grad.addColorStop(0, `rgba(${v},255,255,1)`);
      grad.addColorStop(0.55, `rgba(${v},255,255,0.75)`);
      grad.addColorStop(1, `rgba(${v},255,255,0)`);
      g.fillStyle = grad;
      g.fillRect(0, -1, 2, 2);
      g.restore();
    },
    lamp(x, d, r = 11, power = 1) {
      g.save();
      g.globalCompositeOperation = "lighter";
      g.translate((x - BOX.x0) * sx, (d - BOX.d0) * sy);
      g.scale(sx * r, sy * r);
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      grad.addColorStop(0, `rgba(0,${Math.round(255 * power)},0,1)`);
      grad.addColorStop(0.35, `rgba(0,${Math.round(110 * power)},0,1)`);
      grad.addColorStop(1, "rgba(0,0,0,1)");
      g.fillStyle = grad;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    },
    done: () => (tex.needsUpdate = true),
  };
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  U.uBake.value = tex;
  U.uBakeBox.value.set(BOX.x0, BOX.w, BOX.d0, BOX.l);

  // Two shaders from one text. Near (the strip under the run, and the ramps): everything a ride leaves on snow and
  // everything the wind does to it. FAR (the mountains): ribs, gullies and layered rock, and none of the small things
  // nobody could see from here.
  const snowMaterial = (far) => {
    const m = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0 }), far ? "snow-far" : "snow-terrain", {
      uniforms: U,
      vhead: "attribute float aSide; varying float vSide;\n",
      vert: "vSide = aSide;\n",
      head: `varying float vSide; uniform sampler2D uBake; uniform vec4 uBakeBox; uniform vec3 uFocus; uniform float uShadowR; uniform sampler2D uRelief; uniform sampler2D uDrift; uniform sampler2D uPiste;
        uniform vec3 uSunW; uniform vec3 uSparkCol; uniform float uLamp; uniform float uWave; uniform vec3 uSunDir; uniform vec4 uAlpen;
      `,
      frag: far ? FAR_FRAG : NEAR_FRAG,
      final: (far ? "" : NEAR_FINAL) + ALPEN,
    });
    if (soft) m.defines.PLAIN = 1;
    return m;
  };
  const material = snowMaterial(false);
  const near = new THREE.Mesh(nearGeo, material);
  const far = new THREE.Mesh(farGeo, snowMaterial(true));
  near.receiveShadow = true;
  near.frustumCulled = far.frustumCulled = false;
  scene.add(near, far);
  return { near, far, bake, material };
}
