// The mountain itself: a fine strip of snow under the run, a wide coarse sheet for the valley walls and far ranges,
// and a painted sheet of soft shadows and lamp light that the snow reads far beyond the reach of the real shadows.
import * as THREE from "three";
import { RUN, pathX, height, breathe, patch, U, smooth, moodAt, tOf } from "./core.js";

const BOX = { x0: -330, w: 660, d0: -160, l: 1980 }; // the part of the world the painted sheet covers

export async function makeTerrain(scene, { small }) {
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

  // Near strip: follows the run, with small cells on the piste and larger ones toward the trees
  const NX = small ? 76 : 116, NZ = small ? 500 : 760;
  const D0 = -220, D1 = RUN + 240;
  const across = (u) => Math.sign(u) * (44 * Math.abs(u) + 216 * Math.abs(u) ** 3);
  let pos = new Float32Array((NX + 1) * (NZ + 1) * 3);
  let side = new Float32Array((NX + 1) * (NZ + 1));
  let n = 0;
  for (let j = 0; j <= NZ; j++) {
    const d = D0 + ((D1 - D0) * j) / NZ, px = pathX(d);
    for (let i = 0; i <= NX; i++) {
      const dx = across((i / NX) * 2 - 1), x = px + dx;
      pos.set([x, height(x, d), -d], n * 3);
      side[n++] = dx;
    }
    if (j % 20 === 0) await breathe();
  }
  const nearGeo = sheet(pos, side, NX, NZ);
  await breathe();

  // Far sheet: the valley walls, the ranges on both sides and the big peaks that close the valley
  const FX = small ? 110 : 160, FZ = small ? 140 : 200;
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

  const material = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0 }), "snow-terrain", {
    uniforms: U,
    vhead: "attribute float aSide; varying float vSide;\n",
    vert: "vSide = aSide;\n",
    head: `varying float vSide; uniform sampler2D uBake; uniform vec4 uBakeBox; uniform vec3 uFocus; uniform float uShadowR;
      uniform vec3 uSunW; uniform vec3 uSparkCol; uniform float uLamp; uniform float uWave; uniform vec3 uSunDir; uniform vec4 uAlpen;
      // Relief too small for the mesh: soft wind drifts a few metres across, ripples in untouched snow, grain
      float relief(vec2 p, float mid, float fine, float wild) {
        return vnoise2(p * 0.23) * 0.15 * mid + vnoise2(p * vec2(1.1, 2.6) + 3.7) * 0.02 * fine * wild + vnoise2(p * 8.0) * 0.007 * fine;
      }
    `,
    frag: `
      vec3 wN = normalize(vWN);
      vec2 q = vWPos.xz;
      float cd = length(cameraPosition - vWPos);
      // Bare rock where the mountain is too steep to hold snow
      float rock = 1.0 - smoothstep(0.6, 0.7, wN.y + (vnoise2(q * 0.02) - 0.5) * 0.2 + (vnoise2(q * 0.21) - 0.5) * 0.1);
      if (abs(vSide - 500.0) < 1.0) rock = 0.0; // a ramp is shaped snow, however steep
      float fine = 1.0 - smoothstep(8.0, 50.0, cd);
      float mid = 1.0 - smoothstep(80.0, 300.0, cd);
      float groomed = 1.0 - smoothstep(10.5, 13.5, abs(vSide));
      float r0 = relief(q, mid, fine, 1.0 - groomed * 0.85);
      vec2 grad = (vec2(relief(q + vec2(0.07, 0.0), mid, fine, 1.0 - groomed * 0.85), relief(q + vec2(0.0, 0.07), mid, fine, 1.0 - groomed * 0.85)) - r0) / 0.07;
      // Corduroy of the groomed piste: fine lines along the run, gone before they could shimmer
      float cw = vSide * 46.0;
      grad.x += cos(cw) * 0.05 * groomed * (1.0 - smoothstep(0.5, 1.9, fwidth(cw))) * (1.0 - smoothstep(20.0, 60.0, cd));
      wN = normalize(wN + vec3(-grad.x, 0.0, -grad.y) * (1.0 - rock));
      normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
      vec3 rockCol = mix(vec3(0.1, 0.095, 0.1), vec3(0.24, 0.21, 0.2), vnoise2(q * 0.09 + vWPos.y * 0.05));
      rockCol *= 0.75 + 0.5 * vnoise2(vec2(vWPos.y * 0.55 + vnoise2(q * 0.03) * 7.0, 0.5));
      vec3 bk = texture2D(uBake, vec2((vWPos.x - uBakeBox.x) / uBakeBox.y, (-vWPos.z - uBakeBox.z) / uBakeBox.w)).rgb;
      // Near the rider the real shadows take over from the painted ones
      float sh = mix(1.0, bk.r, smoothstep(uShadowR * 0.7, uShadowR, length(vWPos.xz - uFocus.xz)));
      diffuseColor.rgb = mix(vec3(0.9, 0.93, 0.98) * mix(vec3(0.4, 0.52, 0.8), vec3(1.0), sh), rockCol, rock);
      roughnessFactor = mix(0.86, 0.97, rock);
    `,
    final: `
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
      outgoingLight += vec3(1.0, 0.5, 0.17) * bk.g * (1.0 + bk.g) * max(uLamp, 0.35) * smoothstep(uWave + 8.0, uWave - 8.0, -vWPos.z) * (1.0 - rock) * (1.0 + sparkL * reach * 9.0);
      // Last light: the valley is already in shade, the sun still reaches the peaks above a line that climbs as it sets
      if (uAlpen.w < 1e5) {
        float up = smoothstep(uAlpen.w, uAlpen.w + 110.0, vWPos.y + (vnoise2(q * 0.004) - 0.5) * 60.0);
        outgoingLight += uAlpen.rgb * diffuseColor.rgb * up * (0.3 + 0.7 * max(dot(wN, normalize(vec3(uSunDir.x, 0.3, uSunDir.z))), 0.0));
      }
    `,
  });
  const near = new THREE.Mesh(nearGeo, material);
  const far = new THREE.Mesh(farGeo, material);
  near.receiveShadow = true;
  near.frustumCulled = far.frustumCulled = false;
  scene.add(near, far);
  return { near, far, bake, material };
}
