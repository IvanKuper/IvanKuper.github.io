// The game itself: builds the mountain, runs every frame, and ties the page (scroll, cards, counters) to the ride.
import * as THREE from "three";
import { tOf, distAt, pathDX, height, moodAt, reduceMotion, breathe, clamp, lerp, damp, smooth, U } from "./core.js";
import { makeTerrain } from "./terrain.js";
import { makeSky } from "./sky.js";
import { makePost, TIERS } from "./post.js";
import { makeRider } from "./rider.js";
import { makeRide } from "./ride.js";
import { makeFx } from "./fx.js";
import { makeProps, STARS } from "./props.js";
import { makeScenery } from "./scenery.js";
import { makeLife } from "./life.js";
import { makeSound } from "./sound.js";
import { makePlay } from "./play.js";

export async function start({ stops, maxScroll, noWebgl }) {
  const root = document.documentElement;
  const canvas = document.getElementById("scene");
  let renderer, play = null, sfx = null;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  } catch {
    return noWebgl();
  }
  // The browser took the graphics memory back (common on weak phones): show the plain page, not an empty scene
  canvas.addEventListener("webglcontextlost", () => {
    renderer.setAnimationLoop(null);
    play?.toTour(); // Free ride hides the cards and holds the page still: give both back
    sfx?.on(false);
    noWebgl();
  });
  renderer.debug.checkShaderErrors = /[?&]debug/.test(location.search); // asking for shader logs makes the page wait for the graphics driver
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  // Quality tiers (see post.js): phones start two steps down, and a device found too slow on an earlier visit starts lower
  let small = innerWidth < 720;
  let tier = small ? 2 : 0;
  try {
    // (for a week only: the slow visit may have been a full computer or a phone saving its battery)
    const saved = JSON.parse(localStorage.getItem("snow-quality"));
    if (saved && Date.now() - saved.at < 7 * 864e5 && saved.tier > tier && saved.tier < TIERS.length) tier = saved.tier;
  } catch {}
  // No graphics card at all (software drawing): the lightest tier with fewer pixels, straight away
  const gl = renderer.getContext();
  const card = gl.getExtension("WEBGL_debug_renderer_info");
  const soft = /swiftshader|llvmpipe|software/i.test(card ? gl.getParameter(card.UNMASKED_RENDERER_WEBGL) : "");
  if (soft) {
    tier = TIERS.length - 1;
    TIERS[tier].pixels = 0.3e6;
    small = true; // and the thinner forest of the phones
  }
  const asked = /[?&]tier=(\d)/.exec(location.search);
  if (asked) tier = clamp(+asked[1], 0, TIERS.length - 1);
  for (const [, k, val] of location.search.matchAll(/[?&]q_(\w+)=([\d.]+)/g)) TIERS[tier][k] = +val; // debugging: ?tier=0&q_msaa=0

  await breathe(); // starting the graphics context alone is a long step
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.4, 9000);
  const mark = (name) => performance.mark("snow:" + name); // shows in the browser's performance panel where the loading time goes
  mark("start");
  const terrain = await makeTerrain(scene, { small, soft, renderer });
  mark("terrain");
  const props = await makeProps(scene, { stops, small, bake: terrain.bake, snow: terrain.material });
  const scenery = await makeScenery(scene, { small, bake: terrain.bake });
  mark("props+scenery");
  const life = await makeLife(scene, { small, bake: terrain.bake, smokeFrom: scenery.smokeFrom });
  mark("life");
  terrain.bake.done();
  await breathe();
  const sky = makeSky(scene, renderer);
  const fx = makeFx(scene, { small });
  const post = makePost(renderer);
  const hero = makeRider();
  scene.add(hero.root);
  // Soft round shadow under the board, for the tiers without real shadows
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.95, 24).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: "varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vP; void main() { gl_FragColor = vec4(0.03, 0.06, 0.14, smoothstep(0.95, 0.1, length(vP)) * 0.5); }",
    })
  );
  scene.add(blob);
  await breathe();

  // ---- Page layout -> the run. Gates sit where their section is centred on the screen. ----
  let stopT = [], stopShift = [], stopLift = [], spans = null, barH = 60, vh = innerHeight, gapY = 0;
  const world = props.world;
  const relayout = () => {
    const bar = document.querySelector(".topbar").offsetHeight;
    // The rider stops, and the gate stands, where a section is at rest on the screen: its card centred beside him, or
    // (phones and tall tablets, where the card lies under the picture) the moment the card has come in under its free strip
    const stacked = getComputedStyle(root).getPropertyValue("--stacked").trim() === "1";
    stopT = stops.map((s, i) => clamp((stacked ? (i < stops.length - 1 ? s.offsetTop : 1e9) : s.offsetTop + s.offsetHeight / 2 - innerHeight / 2) / maxScroll(), 0, 1));
    const boxes = stops.map((s) => s.querySelector(".card").getBoundingClientRect());
    // Pixels to slide the picture at each stop, so the rider and the gate sit beside the card and not behind it
    stopShift = boxes.map((c) => (c.width > innerWidth * 0.7 ? 0 : ((c.left + c.right < innerWidth ? c.right + innerWidth - 100 : c.left) - innerWidth) / 2)); // 100: the altitude panel
    // On phones the cards are as wide as the screen: move the picture into the larger gap above or below the card
    // (measured from the middle of the picture, which on a phone is taller than what is in view while the browser shows its bars)
    const mid = (canvas.clientHeight || innerHeight) / 2;
    stopLift = boxes.map((c, i) => {
      if (c.width <= innerWidth * 0.7) return innerHeight * 0.1; // card beside the rider: he stands low in the frame, the peaks get the top
      const top = c.top + scrollY - stopT[i] * maxScroll();
      const above = top - bar, below = innerHeight - top - c.height;
      if (Math.max(above, below) < 100) return 0;
      return (above > below ? bar + above * 0.56 : innerHeight - below * 0.5) - mid;
    });
    // Phones (cards as wide as the screen): where every card begins and ends on the page, to find the free strip while scrolling
    spans = stacked ? boxes.map((c) => [c.top + scrollY, c.bottom + scrollY]) : null;
    barH = bar;
    vh = innerHeight;
    // The project board stands on the side the card leaves free
    world.rest = stopT.map(distAt);
    world.gates = props.layout(
      stopT,
      boxes.map((c, i) => (c.width > innerWidth * 0.7 ? (i % 2 ? 1 : -1) : c.left + c.right < innerWidth ? 1 : -1)),
      // (with the card under the picture, the slope is hidden until the card has scrolled out at the top)
      boxes.map((c, i) => distAt(stacked ? clamp((c.bottom + scrollY - innerHeight) / maxScroll(), stopT[i], 1) : stopT[i]))
    );
  };
  // Phones and tall tablets: his place in the tallest strip the cards leave free right now, in pixels from the middle of
  // the screen. He stands below the middle of the strip: what is worth seeing (gate, trees, peaks) is above him.
  const LOW = 0.64;
  const freeY = (rest) => {
    let a = barH, best = 0, from = 0;
    for (const [t, b] of spans) {
      const top = t - scrollY, bot = b - scrollY;
      if (bot < a) continue;
      if (top >= vh) break;
      if (top - a > best) (best = top - a), (from = a);
      a = Math.max(a, bot);
    }
    if (vh - a > best) (best = vh - a), (from = a);
    // (in a low strip he stands in its middle: there is no room to give the view above him)
    const mid = from + best * lerp(0.56, LOW, smooth(best, 130, 240));
    // A strip too thin for a rider, or a screen with no card on it: the rider takes his usual place.
    // Measured from the middle of the picture, not of the screen: on a phone the picture is taller than what is in view
    // while the browser shows its bars, and the rider would stand that much too low, behind the card.
    return lerp(rest, mid - tall / 2, smooth(best, 70, 110) * (1 - smooth(best, vh * 0.55, vh * 0.8)));
  };
  const shiftAt = (t, by = stopShift) => {
    const i = stopT.findIndex((s) => s >= t);
    if (i <= 0) return by.at(i) ?? 0;
    return lerp(by[i - 1], by[i], smooth(t, stopT[i - 1], stopT[i]));
  };

  let quiet = 0; // seconds with nothing moving (reduced motion only)
  let width = 0, tall = 0, bufH = 1;
  const resize = () => {
    quiet = Math.min(quiet, 1.9);
    relayout();
    // The canvas keeps its size while a phone hides its address bar, so scrolling does not rebuild the picture
    const { clientWidth, clientHeight } = canvas;
    const dpr = Math.min(devicePixelRatio, TIERS[tier].dpr, Math.sqrt(TIERS[tier].pixels / (clientWidth * clientHeight)));
    if (clientWidth === width && clientHeight === tall && dpr === renderer.getPixelRatio()) return;
    width = clientWidth;
    tall = clientHeight;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, tall, false);
    bufH = Math.round(tall * dpr);
    post.setSize(Math.round(width * dpr), bufH);
    camera.aspect = width / tall;
  };
  const setTier = (n) => {
    tier = n;
    root.dataset.tier = n;
    post.setTier(TIERS[n]);
    sky.setShadows(TIERS[n].shadow);
    scenery.setDetail(n);
    blob.visible = !TIERS[n].shadow;
    resize();
  };
  setTier(tier);
  addEventListener("resize", resize);
  new ResizeObserver(resize).observe(document.body); // late fonts move the cards

  // (?debug: where everything stands on the run, for the helpers that look at the page from outside)
  if (renderer.debug.checkShaderErrors) {
    window.__world = () => Object.fromEntries(["rest", "gates", "kicks", "rails", "flags"].map((k) => [k, world[k].map((v) => Math.round(v.d ?? v))]));
    window.__scene = scene;
    window.__ride = () => s;
    renderer.info.autoReset = false; // (one count for the whole frame, shadow pass and film steps included)
    window.__drawn = () => ({ ...renderer.info.render, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures });
  }
  const ride = makeRide(world, Math.min(1, scrollY / maxScroll()));
  const s = ride.s;

  // ---- Input: arrows / A-D steer, Space or W jumps, a sideways swipe steers on a phone, a tap on the snow jumps ----
  const inp = { steer: 0, swipe: 0, jump: false, jumpHeld: false, up: false, down: false, grab: false };
  const shortcut = (e) => e.ctrlKey || e.metaKey || e.altKey; // Ctrl+A, Alt+Left and friends belong to the browser
  const keyDir = { ArrowLeft: -1, ArrowRight: 1, a: -1, d: 1, A: -1, D: 1 };
  addEventListener("keydown", (e) => {
    if (shortcut(e) || e.target.closest?.("input, textarea")) return;
    if (keyDir[e.key]) {
      inp.steer = keyDir[e.key];
      e.preventDefault();
    } else if ((e.key === " " || ((e.key === "w" || e.key === "W") && s.mode === "tour")) && !e.repeat && !e.target.closest?.("a, button, select")) {
      inp.jump = inp.jumpHeld = true;
      e.preventDefault();
    }
  });
  addEventListener("keyup", (e) => {
    if (keyDir[e.key] === inp.steer) inp.steer = 0;
    if (e.key === " " || e.key === "w" || e.key === "W") inp.jumpHeld = false;
  });
  let touchX = 0;
  addEventListener("touchstart", (e) => (touchX = e.touches[0].clientX), { passive: true });
  addEventListener("touchmove", (e) => {
    const x = e.touches[0].clientX;
    inp.swipe += (x - touchX) * 0.06;
    touchX = x;
  }, { passive: true });
  addEventListener("click", (e) => {
    if (!e.target.closest?.("a, button, .card, .topbar, .hud, .place")) inp.jump = true;
  });

  // ---- Counters and messages on the page ----
  for (const el of document.querySelectorAll("[data-stars-total]")) el.textContent = STARS;
  const scoreEls = [...document.querySelectorAll("[data-stars]")];
  const haul = document.getElementById("haul");
  const trickEl = document.getElementById("trick");
  const altEl = document.getElementById("alt");
  let shownAlt = -1;
  const showHaul = () => {
    const { stars, tricks } = s.run;
    haul.hidden = false;
    const text = stars === STARS ? `Perfect run: all ${STARS} stars caught` : `Your run: ${stars} of ${STARS} stars caught`;
    haul.textContent = text + (tricks ? `, ${tricks} trick${tricks > 1 ? "s" : ""} landed` : "") + (stars === STARS ? "!" : ".");
  };
  const showStars = () => {
    for (const el of scoreEls) {
      el.textContent = s.run.stars;
      el.parentElement.classList.remove("pop");
      void el.parentElement.offsetWidth; // restart the pop animation
      el.parentElement.classList.add("pop");
    }
  };
  let trickUntil = 0;
  const placeTrick = () => {
    trickEl.style.left = `${clamp(riderPx[0], 110, innerWidth - 110).toFixed(1)}px`;
    trickEl.style.top = `${Math.max(barH + 34, riderPx[1] - riderPx[2]).toFixed(1)}px`;
  };
  // Free ride: the trick as it is being turned, in small letters over the rider, until the landing says what it was worth
  const showLive = (name) => {
    if (!name) return trickEl.classList.remove("live");
    if (trickEl.textContent !== name) trickEl.textContent = name;
    trickEl.classList.remove("show");
    trickEl.classList.add("live");
    trickUntil = performance.now() + 300;
  };
  const showTrick = (name) => {
    // The name travels over the rider's head; in the tour a name that would land on a card is simply not shown
    const x = clamp(riderPx[0], 110, innerWidth - 110), y = Math.max(barH + 34, riderPx[1] - riderPx[2]);
    trickEl.classList.remove("live");
    trickEl.textContent = name;
    const half = trickEl.offsetWidth / 2 + 8;
    if (s.mode !== "free" && [-half, 0, half].some((dx) => document.elementsFromPoint(x + dx, y).some((el) => el.closest?.(".card")))) return trickEl.classList.remove("show");
    trickUntil = performance.now() + 1500;
    placeTrick();
    trickEl.classList.remove("show");
    void trickEl.offsetWidth;
    trickEl.classList.add("show");
  };

  play = makePlay({ ride, inp, maxScroll, stops, stopT: () => stopT, showTrick, showLive });

  // Sound is off until the visitor turns it on; music and effects have their own volume
  const soundBtn = document.getElementById("sound");
  const mixBtn = document.getElementById("mixBtn");
  const mixer = document.getElementById("mixer");
  soundBtn.hidden = false;
  const openMixer = (open) => {
    mixer.hidden = !open;
    mixBtn.setAttribute("aria-expanded", open);
  };
  soundBtn.addEventListener("click", (e) => {
    if (e.detail) soundBtn.blur(); // after a mouse click, Space should jump, not switch the sound back off
    const on = soundBtn.getAttribute("aria-pressed") !== "true";
    sfx ||= makeSound();
    sfx.on(on);
    soundBtn.setAttribute("aria-pressed", on);
    soundBtn.querySelector("span").textContent = on ? "Sound on" : "Sound off";
    mixBtn.hidden = !on;
    openMixer(on); // the two volumes show up with the sound, on any screen
    if (on) for (const [id, kind] of [["volMusic", "music"], ["volFx", "fx"]]) document.getElementById(id).value = Math.round(sfx.volume(kind) * 100);
  });
  let mixKey = false; // opened with the keyboard: then the focus goes back to the button
  mixBtn.addEventListener("click", (e) => {
    mixKey = !e.detail;
    if (e.detail) mixBtn.blur();
    openMixer(mixer.hidden);
  });
  mixer.addEventListener("pointerup", (e) => e.target.blur()); // and the arrows belong to the rider again
  for (const [id, kind] of [["volMusic", "music"], ["volFx", "fx"]]) document.getElementById(id).addEventListener("input", (e) => sfx?.volume(kind, e.target.value / 100));
  addEventListener("pointerdown", (e) => mixer.hidden || e.target.closest("#mixer, #mixBtn") || openMixer(false));
  addEventListener("keydown", (e) => e.key === "Escape" && !mixer.hidden && (openMixer(false), (mixKey || s.mode !== "free") && mixBtn.focus()));

  const mood = {};
  const [camGoal, camPos, lookGoal, look, v3] = Array.from({ length: 5 }, () => new THREE.Vector3());
  const rayCol = new THREE.Color();
  const view = { exposure: 1, fog: [0, 0, 0], air: 0, sun: [0, 0, 0], rayCol, dof: [0, 1, 0], shutter: 0, rider: [0.5, 0.5, 0.1], bloom: 0.5, seed: 0 };
  let first = true, time = 0, frames = 0, fov = 55, lastSpeed = 0, lastWay = 1, shiftK = 1, seenX = 0, seenY = 0;
  let heroK = 0, shake = 0, wave = -1e9, lampN = 0, lastD = 0, punch = 0, hold = 0, airK = 0;
  const lampD = props.lampAt.map((p) => -p.z);
  const riderPx = [0, 0, 150]; // where the rider is on the screen, for the trick names

  const SYNC = /[?&]sync/.test(location.search);
  const pixel = new Uint8Array(4);
  let cost = 0;
  const frame = (dt, raw) => {
    const t0 = performance.now();
    if (!renderer.info.autoReset) renderer.info.reset();
    // A hard landing in Free ride holds the world for a blink: the weight of it is felt before the ride goes on
    if (hold > 0) (hold -= raw), (dt *= 0.25);
    const target = Math.min(1, scrollY / maxScroll());
    U.uTime.value = time;
    ride.update(dt, inp, target);
    inp.jump = false;
    inp.swipe = 0;
    if (first) s.events.length = 0; // checkpoints passed before the page opened are not news
    // A page flung past by the menu or the scroll bar crosses stars and gates by the dozen: they count, but they do not all ring at once
    const flung = s.mode === "tour" && Math.abs(s.d - lastD) > 2.5;
    lastD = s.d;
    for (const e of s.events) {
      if (!flung) sfx?.event(e);
      play.event(e);
      if (e.type === "star") showStars(), showHaul();
      else if (e.type === "trick") showHaul();
      else if (e.type === "land") {
        const perfect = e.grade === 2 && s.mode === "free";
        fx.burst(s.pos, e.rail ? 6 : Math.round(10 + e.power * 30) * (e.hero || perfect ? 2 : 1), (0.5 + e.power) * (e.hero ? 1.5 : perfect ? 1.25 : 1));
        if (!e.rail) shake = Math.max(shake, e.power * (e.hero ? 1.6 : 0.7));
        if (s.mode === "free" && !e.rail && !reduceMotion) {
          punch = Math.max(punch, e.power * (perfect ? 1.5 : 1));
          if (e.power > 0.4) hold = 0.05 + e.power * 0.04;
        }
      } else if (e.type === "fall") fx.burst(s.pos, 40, 1.4);
      else if (e.type === "launch" && e.big) fx.burst(s.pos, e.hero ? 40 : 14, e.hero ? 1.3 : 0.8);
      else if (e.type === "pump") fx.burst(s.pos, 8, 0.6 + e.power * 0.4);
    }
    s.events.length = 0;
    play.frame();
    // Coming to a stop throws a last fan of snow
    if (s.mode === "tour" && lastSpeed > 5 && s.speed < 1.2 && !s.airborne) fx.fan(s.pos, Math.sin(s.yaw) * lastWay, -Math.cos(s.yaw) * lastWay, 30, 1), (lastSpeed = 0);
    if (s.speed > 5) (lastSpeed = s.speed), (lastWay = s.vd < 0 ? -1 : 1);

    hero.root.position.copy(s.pos);
    hero.root.quaternion.copy(s.quat);
    hero.spinner.rotation.set(s.flip - s.grab * 0.3, s.spin + s.slide, s.cork);
    hero.pose(s.pose, dt);
    blob.position.set(s.x, height(s.x, s.d) + 0.03, -s.d);
    blob.scale.setScalar(1 / (1 + s.air * 0.5));

    moodAt(tOf(s.d), mood);
    // When the sun gets low the lamps of the lower run come on one after another, a wave of light running down to the lodge
    if (s.tt < 0.6) (wave = -1e9), (lampN = 0);
    else if (s.tt > 0.655 || wave > 0) {
      const ran = Math.max(wave, s.d - 70) + 90 * dt;
      wave = reduceMotion ? 1e9 : Math.max(ran, s.d + 30);
      for (; lampN < lampD.length && lampD[lampN] < wave; lampN++) if (wave === ran && !first) sfx?.event({ type: "lamp", i: lampN });
    }
    U.uWave.value = wave;
    sky.apply(mood, s.pos);
    fx.light(mood);
    fx.carve(s, dt);
    fx.track(s);
    fx.update(dt);
    scenery.update(s.d, mood.lamp);
    life.update(time, dt, s, mood);

    // Camera: behind and above, looking a little ahead of the rider; it trails the turns and widens gently with speed
    const phone = camera.aspect < 0.8;
    const fast = smooth(s.speed, 5, 24);
    // On the big ramp the lens drops back and low and swings a little to the side: the rider hangs against the sky
    heroK = reduceMotion ? 0 : damp(heroK, s.airborne && s.hero ? 1 : 0, 2.6, dt);
    const aim = lerp(Math.atan(pathDX(s.d - 5)), s.yaw, s.mode === "free" ? 0.5 : 0.2) + heroK * 0.3;
    // In Free ride no card needs room and the rider is the whole picture: the lens rides closer and lower, closer still
    // in a tuck and in the air, and it keeps to the piste when he goes into the deep snow (the trees stand there)
    const game = 1 - shiftK;
    airK = damp(airK, s.airborne && !s.hero ? 1 : 0, 4, dt);
    const back = ((phone ? 7.8 : 5.7) - game * ((phone ? 2.5 : 1.7) + s.tuck * 0.5 + airK * 0.5) + fast * (1.1 + game * 0.5) - heroK * 0.4) * (1 - s.stop * 0.08);
    const offCam = s.off * 0.82, keep = lerp(11.5, 7, game);
    camGoal.set(s.x - s.off + clamp(offCam, -keep, keep) - Math.sin(aim) * back, 0, -s.d + Math.cos(aim) * back);
    // (a narrow screen looks from higher up, to see the piste ahead; in the tour it comes down again, so the strip above a card shows more than snow)
    const high = phone ? 1 - shiftK * 0.6 : 0;
    camGoal.y = Math.max(ride.surface(camGoal.x, -camGoal.z) + 1.15 + high * 0.95, s.pos.y + 2.5 - game * (0.4 + s.tuck * 0.25) + high * 1.6 - s.air * (0.55 + heroK * 0.12)) + fast * 0.5;
    const reach = 5 * (1 - s.stop * 0.85) + fast * 7;
    lookGoal.set(s.x + Math.sin(s.yaw) * reach, 0, -s.d - Math.cos(s.yaw) * reach);
    lookGoal.y = lerp(s.pos.y + 1.1, height(lookGoal.x, -lookGoal.z) + 1.3, 0.55 * (1 - s.stop) * (1 - heroK * 0.85)) + s.air * 0.25 * (1 - heroK);
    if (first || reduceMotion) camPos.copy(camGoal), look.copy(lookGoal);
    else {
      // Soft at riding speed, stiffer the faster the page is scrolled, so the rider never runs away from the lens
      const hurry = Math.abs(s.vd);
      camPos.lerp(camGoal, 1 - Math.exp(-Math.max(6, hurry / 1.3) * dt));
      look.lerp(lookGoal, 1 - Math.exp(-Math.max(8, hurry / 1.1) * dt));
    }
    camera.position.copy(camPos);
    if (shake > 0.01 && !reduceMotion) {
      // A landing is felt in the lens for a moment
      camera.position.y += Math.sin(time * 47) * shake * 0.05;
      camera.position.x += Math.sin(time * 61) * shake * 0.03;
      shake = damp(shake, 0, 7, dt);
    }
    // At full speed in Free ride the lens trembles a little, as if it were strapped to somebody following
    if (game > 0.5 && fast > 0.75 && !reduceMotion) camera.position.y += Math.sin(time * 53) * (fast - 0.75) * 0.03;
    camera.lookAt(look);
    if (!reduceMotion) camera.rotateZ(-s.edge * (0.04 + game * 0.04) * (1 - s.stop));
    fov = first || reduceMotion ? (phone ? 68 : 55) : damp(fov, (phone ? 68 : 55) + fast * (8 + game * 3) * (1 - heroK * 0.6) + s.tuck * game * 3, 2.5, dt);
    punch = damp(punch, 0, 6, dt);
    camera.fov = fov + punch * 4.5; // (and a landing opens it for a moment)
    shiftK = damp(shiftK, s.mode === "free" ? 0 : 1, 4, dt); // in Free ride no card needs room: the rider takes the middle
    // Where the lens alone would put the rider, smoothed, so that he sways in the frame but on average stands exactly
    // on the spot the layout keeps free for him (beside the card, or in the gap above or below it on a phone)
    camera.clearViewOffset();
    camera.updateMatrixWorld();
    v3.copy(s.pos).setY(s.pos.y + 0.9).project(camera);
    const rx = clamp(v3.x, -0.9, 0.9) * 0.5 * width, ry = clamp(-v3.y, -0.9, 0.9) * 0.5 * tall;
    seenX = first || reduceMotion ? rx : damp(seenX, rx, 1.6, dt);
    seenY = first || reduceMotion ? ry : damp(seenY, ry, 1.6, dt);
    const restY = tall * (phone ? 0.14 : 0.1);
    gapY = spans ? (first ? freeY(restY) : damp(gapY, freeY(restY), 5, dt)) : shiftAt(s.tt, stopLift);
    const wantX = shiftAt(s.tt) * shiftK, wantY = lerp(restY, gapY, shiftK);
    camera.setViewOffset(width, tall, seenX - wantX, seenY - wantY, width, tall);
    riderPx[0] = width / 2 + rx - seenX + wantX;
    riderPx[1] = tall / 2 + ry - seenY + wantY;
    riderPx[2] = (0.95 * camera.projectionMatrix.elements[5] * 0.5 * tall) / Math.max(1, camera.position.distanceTo(s.pos)) + 40; // from his middle to above his head
    if (performance.now() < trickUntil) placeTrick();
    const scale = bufH * camera.projectionMatrix.elements[5] * 0.5;
    fx.setScale(scale);
    life.setScale(scale);
    props.setScale(scale);
    props.update(time, mood.lamp, camera, mood.exp, camera.position.distanceTo(s.pos));

    // The film: exposure and fog of the hour, light shafts when the sun is in view, soft distance at a stop, streaks at speed
    view.exposure = mood.exp;
    view.fog[0] = mood.fog * 0.001;
    view.fog[1] = s.pos.y - 55;
    view.fog[2] = 1 / 95;
    view.air = 0.00007 + mood.fog * 0.00011;
    v3.copy(camera.position).addScaledVector(mood.sunDir, 1000).project(camera);
    const facing = v3.z < 1 && Math.abs(v3.x) < 2.2 && Math.abs(v3.y) < 2.2;
    view.sun[0] = v3.x * 0.5 + 0.5;
    view.sun[1] = v3.y * 0.5 + 0.5;
    view.sun[2] = facing ? smooth(mood.el, -7, 3) * mood.glow : 0;
    rayCol.copy(mood.sun).multiplyScalar(0.42);
    v3.copy(s.pos).setY(s.pos.y + 0.9).project(camera);
    const far = camera.position.distanceTo(s.pos);
    view.rider[0] = v3.x * 0.5 + 0.5;
    view.rider[1] = v3.y * 0.5 + 0.5;
    view.rider[2] = (1.6 * camera.projectionMatrix.elements[5] * 0.5) / far;
    if (renderer.debug.checkShaderErrors) canvas.dataset.rider = `${view.rider[0].toFixed(3)},${view.rider[1].toFixed(3)}`;
    view.dof[0] = far + 16;
    view.dof[1] = 240;
    view.dof[2] = (1 + s.stop * 0.9) * (bufH / 900); // (a little softer at a stop, but the rock faces stay faces)
    view.shutter = reduceMotion ? 0 : clamp(s.speed / 26, 0, 1) * 0.22 * Math.min(2, 1 / 60 / Math.max(raw, 0.004));
    view.seed = reduceMotion ? 0 : frames % 64;
    post.render(scene, camera, view);
    if (SYNC) {
      // Measuring only (?sync): wait for the graphics card, so the time of a frame is its real cost
      const gl = renderer.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      cost += (performance.now() - t0 - cost) * 0.05;
      root.dataset.ms = cost.toFixed(2);
    }
    sfx?.update(s, time, mood);

    const alt = Math.round(2400 - s.tt * 1650);
    if (alt !== shownAlt) altEl.textContent = (shownAlt = alt).toLocaleString("en-US");
    first = false;
    frames++;
  };

  // Shaders and first uploads happen while the canvas is still invisible
  mark("built");
  resize();
  frame(0.016, 0.016);
  first = true;
  mark("first-frame");
  await breathe();

  // Too slow here? Step the quality down, and remember that for the next visit.
  let probe = 0, probeTime = 0, slowRuns = 0, odd = false, before = 0, capped = false;
  const keepTier = () => {
    try {
      localStorage.setItem("snow-quality", JSON.stringify({ tier, at: Date.now() }));
    } catch {}
  };
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    // Phones and slow computers draw every second frame while the rider rests, which halves the work and saves battery
    if (s.resting && tier > 1 && !inp.jump && !inp.steer && (odd = !odd)) return;
    const raw = clock.getDelta();
    const dt = Math.min(raw, 0.05);
    // Every 90 frames: two slow runs in a row (under 40 frames a second) step the quality down
    if ((tier < TIERS.length - 1 || before) && !asked && !capped && !(s.resting && tier > 1) && raw < 0.25 && !document.hidden) {
      probeTime += raw;
      if (++probe === 90) {
        const mean = probeTime / 90;
        slowRuns = mean > 1 / 40 ? slowRuns + 1 : 0;
        if (!slowRuns) before = 0;
        else if (slowRuns === 2) {
          slowRuns = 0;
          // Still about 30 frames a second after a step down: the device holds the rate itself (battery saving), the
          // drawing is not what is slow. Take the better picture back and stop measuring.
          if (before && mean < 1 / 27 && mean > before * 0.92) (capped = true), setTier(tier - 1);
          else if (tier < TIERS.length - 1) (before = mean), setTier(tier + 1);
          else before = 0;
          keepTier();
        }
        probe = probeTime = 0;
      }
    }
    // With reduced motion a still page needs no new frames: two seconds after the last change the drawing stops
    if (reduceMotion) {
      const moving = Math.min(1, scrollY / maxScroll()) !== s.tt || !s.resting || inp.jump || inp.steer || inp.swipe;
      if (moving) quiet = 0;
      else if (quiet > 2) return;
      quiet += raw;
    } else time += dt;
    frame(dt, raw);
    root.dataset.scene = "ready";
  });
  return play;
}
