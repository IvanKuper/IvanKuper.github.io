// How the rider moves.
// "Tour": the page scroll sets the place on the run; the rider follows with weight and draws easy S-turns by himself.
// "Free ride": gravity pulls down the slope, edges turn the board, ramps throw it into the air, tricks build a combo.
// Either way nothing can go wrong for long: a bad landing is a short sit-down slide, deep snow steers back to the run.
import * as THREE from "three";
import { END, distAt, tOf, pathX, pathDX, height, clamp, lerp, damp, smooth, reduceMotion } from "./core.js";

export const KL = 8; // ramp: length
export const KW = 3.4; // half width
export const LIP = 1.55; // height of the lip
export const RL = 11; // rail: length
export const RH = 0.55; // height of the bar
export const KBACK = 4.6; // the snow falls away behind the lip over this many metres
export const KSH = 3.6; // and rounds off to the sides
export const HERO = 4; // the fifth ramp of the run is the big one
export const AHEAD = 16; // a gate stands this far past the place where the rider stops to read
export const lipLift = (u) => LIP * (u / KL) ** 2;
// Height of a ramp u metres past its foot and w metres from its middle line: a curve up to the lip, round shoulders, a soft back
export const kickLift = (u, w) => {
  const aw = Math.abs(w);
  if (u <= 0 || u >= KL + KBACK || aw >= KW + KSH) return 0;
  const along = u <= KL ? (u / KL) ** 2 : 0.5 + 0.5 * Math.cos((Math.PI * (u - KL)) / KBACK);
  return LIP * along * (aw <= KW ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (aw - KW)) / KSH));
};
const GRAVITY = 13;
const TAU = Math.PI * 2;
const WAVE = TAU / 58; // one S-turn every 58 metres
const ease = (p) => p * p * (3 - 2 * p);
const pathDD = (d) => -0.003168 * Math.sin(d * 0.012) - 0.008649 * Math.sin(d * 0.031 + 1);
// Tricks the rider throws by himself in Tour (in Free ride the player makes them)
const BIG = reduceMotion
  ? [{ name: "Straight air" }]
  : [{ name: "Backflip", flip: -1 }, { name: "Backside 360", spin: -1 }, { name: "Method grab", grab: 1, kind: 1 }, { name: "Cork 720", spin: 2, cork: 1 }, { name: "Frontflip", flip: 1 }, { name: "Indy 360", spin: 1, grab: 1 }];
const HERO_TRICK = reduceMotion ? { name: "Big air" } : { name: "Backflip Indy", flip: -1, grab: 1, kind: 0 };
const SMALL = reduceMotion ? [{ name: "Ollie" }] : [{ name: "Ollie" }, { name: "Nose grab", grab: 1, kind: 2 }, { name: "Shifty", shifty: 1 }];
const GRABS = ["Indy", "Method", "Nose grab"];
// The stops where the rider waits on his heel edge, facing the valley (the rest poses themselves are in rider.js)
const HEEL = [0, 1, 0, 1, 0, 1, 0, 0];

// world: kicks [{d, o}], rails [{d, o, turn, name, ridden}], stars {d, o, h, got}, flags [{d, o, got}], gates [d], rest [d: where the rider stops at each card]  (d < 0: not on the slope)
export function makeRide(world, t0) {
  const events = [];
  const emit = (type, data) => events.push({ type, ...data });
  const run = { score: 0, pot: 0, mult: 0, timer: 0, stars: 0, tricks: 0, gates: 0, best: 0, time: 0, falls: 0, carves: 0 };
  const s = {
    mode: "tour", tt: t0, d: distAt(t0), x: pathX(distAt(t0)), off: 0, vo: 0, vd: 0, speed: 0, th: 0, turn: 0, auto: reduceMotion ? 0 : 1,
    air: 0, vy: 0, airborne: false, airT: 0, airDur: 1, spin: 0, flip: 0, cork: 0, spinV: 0, flipV: 0, grab: 0, grabbed: 0, kind: 0,
    trick: null, live: "", rail: null, hero: false, pump: 0, slide: 0, squash: 0, fall: 0, stop: 1, skid: 0, edge: 0, edgeT: 0, yaw: 0, yawT: 0, ramp: 0, tuck: 0,
    pos: new THREE.Vector3(), quat: new THREE.Quaternion(), ground: new THREE.Quaternion(), resting: false,
    spot: 0, idleT: 0, // the stop he stands at (or stood at last), and for how many seconds
    pose: { crouch: 0.2, edge: 0, lean: 0, turn: 0, air: 0, grab: 0, kind: 0, tuck: 0, sit: 0, rest: 1, idle: 0, idleT: 0, time: 0 },
    run, events,
  };
  let steerT = 0, manual = 0, bigN = 0, smallN = 0, gateN = 0, time = 0, lastT = t0, lockUp = false, lockDown = false, charge = 0, lastSide = 0, link = 0, linkAt = -9;
  // On the big ramp the air is slow at the top of the arc: a long moment to hang there
  const pull = (vy, hero) => GRAVITY * (hero ? 1 - 0.62 * Math.exp(-((vy / 4) ** 2)) : 1);

  // A combo grows by variety: every trick it has not seen yet lifts the multiplier, the same one again is worth half
  // each time and lifts nothing. (In the tour a trick is only a name over the rider.)
  const seen = new Map();
  let bridged = 0; // carves since the last trick: each buys the combo less time than the one before
  const award = (name, points) => {
    run.tricks++;
    if (s.mode === "free") {
      const kind = name.replace(/^(Perfect|Sketchy) /, ""), times = seen.get(kind) || 0;
      seen.set(kind, times + 1);
      points = Math.round((points * 0.5 ** times) / 10) * 10;
      run.pot += points;
      if (!times) run.mult = Math.min(run.mult + 1, 9);
      run.best = Math.max(run.best, run.mult);
      run.timer = 3.6;
      bridged = 0;
    }
    emit("trick", { name, points });
  };
  // A carve held on its edge and let go into the next one. It pays at once, a little more for every turn linked to the
  // one before; it keeps a running combo alive toward the next ramp, and by itself lifts the multiplier as far as x2.
  // (it buys the combo a little more than a second, so good turns carry it to the next ramp but not down the whole mountain)
  const flow = (points) => {
    run.carves++;
    if (run.mult < 2) (run.mult++), (run.best = Math.max(run.best, run.mult));
    const gain = points * Math.min(run.mult, 3);
    run.score += gain;
    run.timer = Math.min(3.6, Math.max(run.timer, 1.4) + 1.2 * 0.8 ** bridged++);
    emit("flow", { points: gain, link });
  };
  // What the rider has turned so far, in words: "Backflip Backside 360 Indy"
  const nameOf = (halves, flips, grab) => {
    const names = [];
    if (flips) names.push((Math.abs(flips) > 1 ? "Double " : "") + (flips > 0 ? "Frontflip" : "Backflip"));
    if (halves) names.push((halves > 0 ? "Frontside " : "Backside ") + Math.abs(halves) * 180);
    if (grab) names.push(GRABS[s.kind]);
    return names.join(" ");
  };
  const bank = () => {
    if (run.pot) emit("bank", { gain: run.pot * Math.max(1, run.mult) });
    run.score += run.pot * Math.max(1, run.mult);
    run.pot = run.mult = run.timer = bridged = 0;
    seen.clear();
  };
  // big: true = off a ramp, false = a hop on the snow, null = a plain drop with no trick
  const launch = (v, from, big, hero = false) => {
    Object.assign(s, { airborne: true, air: from, vy: v, airT: 0, spin: 0, flip: 0, cork: 0, spinV: 0, flipV: 0, grab: 0, grabbed: 0, hero, live: "" });
    s.airDur = 0;
    for (let y = from, vy = v; y > 0 || vy > 0; s.airDur += 0.01) (vy -= pull(vy, hero) * 0.01), (y += vy * 0.01);
    s.trick = s.mode === "free" || big === null ? null : hero ? HERO_TRICK : big ? BIG[bigN++ % BIG.length] : SMALL[smallN++ % SMALL.length];
    // Keys held on the way up the ramp (tuck, brake) do not start a flip: only a fresh press in the air does
    lockUp = lockDown = true;
    if (big !== null) emit("launch", { big, hero });
  };
  const land = (lift, onRail) => {
    s.airborne = false;
    s.air = lift;
    const power = clamp(-s.vy / 10, 0, 1);
    s.squash = Math.max(s.squash, power);
    let clean = true, grade = 1;
    if (s.mode === "free") {
      const halves = Math.round(s.spin / Math.PI), flips = Math.round(s.flip / TAU);
      const offSpin = Math.abs(s.spin - halves * Math.PI), offFlip = Math.abs(s.flip - flips * TAU);
      clean = offSpin < 0.95 && offFlip < 1.15;
      if (clean) {
        let name = nameOf(halves, flips, s.grabbed > 0.25);
        let points = 500 * Math.abs(flips) + 100 * Math.abs(halves) + (s.grabbed > 0.25 ? 150 + Math.round(s.grabbed * 20) * 10 : 0);
        if (!name && s.airT > 0.95) (name = "Big air"), (points = Math.round(s.airT * 6) * 10);
        if (name) {
          // How he came down. Board level and straight: the trick is worth half as much again and the landing gives a push.
          // Still turning when the snow arrived: he rides it out, for less, and it costs speed.
          // (and a hand still on the board at the moment of landing is never a perfect one)
          grade = name !== "Big air" && offSpin < 0.3 && offFlip < 0.36 && s.grab < 0.4 ? 2 : offSpin > 0.66 || offFlip > 0.82 ? 0.5 : 1;
          if (grade === 2) (points = Math.round(points * 0.15) * 10), (s.speed += 1.3);
          else if (grade === 0.5) (points = Math.round(points * 0.06) * 10), (s.speed *= 0.85), (s.squash = 1);
          award((grade === 2 ? "Perfect " : grade === 0.5 ? "Sketchy " : "") + name, points);
        }
        s.spin -= Math.round(s.spin / TAU) * TAU; // a half turn left over is ridden out as a revert
        s.flip -= flips * TAU;
      } else {
        s.fall = 1.25;
        s.speed *= 0.6;
        s.spin = s.flip = 0;
        run.pot = run.mult = run.timer = bridged = 0;
        seen.clear();
        run.falls++;
        emit("fall", {});
      }
    } else {
      if (s.trick && s.airT / s.airDur > 0.85) award(s.trick.name, 0);
      s.spin = s.flip = s.cork = 0;
    }
    s.live = "";
    s.grab = 0;
    s.trick = null;
    emit("land", { power, rail: !!onRail, clean, grade, hero: s.hero });
    s.hero = false;
  };

  // How close a ramp or a rail is ahead, 0..1, and where across the run it stands: the rider lines up for it by himself
  const ahead = { near: 0, o: 0 };
  const lineUp = (d) => {
    ahead.near = 0;
    for (const list of [world.kicks, world.rails])
      for (const f of list) {
        if (f.d < 0) continue;
        const n = smooth(d, f.d - 36, f.d - 12) * (1 - smooth(d, f.d + 10, f.d + 16));
        if (n > ahead.near) (ahead.near = n), (ahead.o = f.o);
      }
    return ahead;
  };

  const tour = (dt, inp, target) => {
    s.tt = reduceMotion ? target : damp(s.tt, target, 3.5, dt);
    if (Math.abs(target - s.tt) < 2e-5) s.tt = target;
    const d = distAt(s.tt);
    s.vd = damp(s.vd, dt > 0 ? (d - s.d) / dt : 0, 12, dt);
    s.d = d;
    s.speed = Math.min(Math.abs(s.vd), 26);
    if (inp.steer || inp.swipe) manual = 2.5;
    steerT = clamp(steerT + inp.steer * dt * 13 + inp.swipe, -11, 11);
    manual = Math.max(0, manual - dt);
    s.auto = reduceMotion ? 0 : damp(s.auto, manual > 0 ? 0 : 1, 1.2, dt);
    if (!manual && !reduceMotion) steerT = damp(steerT, 0, 0.35, dt);
    const f = lineUp(d);
    const pull = f.near * s.auto;
    // Coming up to a checkpoint the turns die away: the rider arrives on the middle line and stops framed by the gate
    let calm = 1;
    for (const r of world.rest) calm = Math.min(calm, smooth(Math.abs(d - r), 4, 30));
    const amp = 3.2 * s.auto * (1 - f.near) * calm * (1 - smooth(Math.abs(s.vd), 28, 60)); // no slalom when the page is flung past
    const want = s.rail ? s.rail.o : clamp(lerp(steerT, f.o, pull) + amp * Math.sin(d * WAVE), -11.5, 11.5);
    if (first) (s.off = want), (s.vo = 0); // he is already standing there when the page opens
    const acc = (want - s.off) * 16 - s.vo * 7;
    s.vo += acc * dt;
    s.off += s.vo * dt;
    s.x = pathX(d) + s.off;
    const curve = pathDD(d) - amp * WAVE * WAVE * Math.sin(d * WAVE);
    s.edgeT = clamp((curve * s.speed * s.speed) / 9.8 + (manual > 0 ? acc * 0.05 : 0), -1, 1);
    s.yawT = Math.atan(pathDX(d) + amp * WAVE * Math.cos(d * WAVE) + s.vo / Math.max(s.speed, 7));
    s.th = s.yawT;
    s.tuck = 0;
    s.resting = Math.abs(target - s.tt) < 0.0002 && !inp.steer && !s.airborne && Math.abs(s.vo) < 0.02 && Math.abs(want - s.off) < 0.02 && s.stop > 0.985 && s.squash <= 0;
  };

  const free = (dt, inp) => {
    const v = s.speed;
    const run0 = Math.atan(pathDX(s.d)); // the way the run points here
    if (!s.airborne) {
      const grip = s.fall > 0 ? 0.15 : 1;
      s.turn = damp(s.turn, inp.steer * grip * Math.min(1.7, 10.5 / Math.max(v, 4)) * (inp.down ? 1.2 : 1), 6.5, dt); // edges need a moment to bite
      s.th += s.turn * dt;
      if (s.rail) s.th = damp(s.th, run0, 10, dt);
      // Deep snow beside the piste turns the board back, and nobody can point it uphill
      const out = smooth(Math.abs(s.off), 9.5, 13.5) * Math.sign(s.off);
      const over = Math.max(0, Math.abs(s.th - run0) - 1.05) * Math.sign(s.th - run0);
      s.th -= (out * (0.9 + Math.max(0, (s.th - run0) * Math.sign(s.off)) * 2.2) + over * 6) * dt;
      const hx = Math.sin(s.th), hd = Math.cos(s.th);
      const slope = (height(s.x + hx * 1.5, s.d + hd * 1.5) - height(s.x - hx * 1.5, s.d - hd * 1.5)) / 3;
      const pull = (-15.5 * slope) / Math.sqrt(1 + slope * slope); // a little more than real gravity: a short run should still feel like flying
      const drag = (inp.up ? 0.0062 : 0.009) * v * v + 0.25 + Math.abs(s.turn) * v * 0.04 + smooth(Math.abs(s.off), 11, 14) * v * 0.2; // deep snow beside the piste slows the board, but it is there to be ridden
      s.speed = Math.max(0, v + (pull - drag - (inp.down ? 7.5 : 0) - (s.fall > 0 ? 4 : 0)) * dt);
      if (!inp.down && s.speed < 6) s.speed = Math.min(6, s.speed + 4 * dt); // a gentle push: the run always goes on
      s.edgeT = clamp((s.turn * v) / 9.5, -1, 1);
      s.tuck = damp(s.tuck, inp.up && !inp.down && v > 6 ? 1 : 0, 6, dt);
      s.skid = damp(s.skid, inp.down && v > 1.5 ? 1 : 0, 7, dt);
      // Pumping: a turn held on its edge loads the board like a spring, and changing edge lets it go as a push forward
      const sideNow = Math.abs(s.edge) > 0.3 ? Math.sign(s.edge) : 0;
      if (sideNow && !inp.down && s.fall <= 0) charge = Math.min(1, charge + Math.abs(s.edge) * dt * 1.4);
      if (sideNow && lastSide && sideNow !== lastSide) {
        if (charge > 0.3) {
          (s.speed += charge * 1.5), (s.pump = charge), emit("pump", { power: charge });
          if (v > 8 && !s.rail) {
            link = run.time - linkAt < 2.8 ? Math.min(link + 1, 5) : 0;
            linkAt = run.time;
            flow(Math.round((1 + 2 * charge) * clamp(v / 16, 0.6, 1.5) * (1 + 0.2 * link)) * 10);
          }
        }
        charge = 0;
      }
      if (sideNow) lastSide = sideNow;
      else charge = Math.max(0, charge - dt * 0.5);
    }
    s.x += Math.sin(s.th) * s.speed * dt;
    s.d = Math.min(s.d + Math.cos(s.th) * s.speed * dt, END);
    if (s.rail) s.x = damp(s.x, pathX(s.d) + s.rail.o, 12, dt);
    s.off = clamp(s.x - pathX(s.d), -14.5, 14.5);
    s.x = pathX(s.d) + s.off;
    s.vd = s.speed;
    s.yawT = s.th;
    s.tt = tOf(s.d);
    s.resting = false;
    run.time += dt;
    if (run.timer > 0 && !s.airborne && !s.rail && (run.timer -= dt) <= 0) bank();
    if (s.d >= END) {
      bank();
      emit("finish", {});
    }
  };

  const liftAt = (x, d) => {
    for (const k of world.kicks) {
      if (k.d < 0 || d < k.d || d > k.d + (KL + KBACK) * k.s) continue;
      return kickLift((d - k.d) / k.s, (x - pathX(d) - k.o) / k.s) * k.s;
    }
    return 0;
  };
  const surface = (x, d) => height(x, d) + liftAt(x, d);
  const [fwd, rgt, nrm, xa, za] = Array.from({ length: 5 }, () => new THREE.Vector3());
  const [q1, q2] = [new THREE.Quaternion(), new THREE.Quaternion()];
  const m4 = new THREE.Matrix4();
  const YA = new THREE.Vector3(0, 1, 0), ZA = new THREE.Vector3(0, 0, 1);
  let first = true;

  const update = (dt, inp, target) => {
    const prevD = s.d;
    time += dt;
    const isFree = s.mode === "free";
    if (isFree) free(dt, inp);
    else tour(dt, inp, target);
    const d = s.d, off = s.off;
    const lo = Math.min(prevD, d), hi = Math.max(prevD, d);

    // Ground under the board: snow, the curve of a ramp, or a rail. Crossing a ramp's lip going down is a launch.
    let lift = 0, hop = 0, onRail = null;
    s.ramp = 0;
    for (const k of world.kicks) {
      if (k.d < 0) continue;
      const u = (d - k.d) / k.s, w = (off - k.o) / k.s, lip = k.d + KL * k.s, big = k.s > 1;
      lift = Math.max(lift, kickLift(u, w) * k.s);
      if (u >= 0 && u <= KL && Math.abs(w) <= KW) s.ramp = u / KL;
      // (a page flung past by the menu or the scroll bar does not send the rider into the air: he would still be flying at the next card)
      if (!s.airborne && prevD < lip && d >= lip && Math.abs(w) <= KW + 0.5 && s.fall <= 0 && (isFree || Math.abs(s.vd) < 42))
        launch(isFree ? clamp(s.speed * 0.3 + (inp.jumpHeld ? 1.6 : 0), 4.6, 10.5) * (big ? 1.3 : 1) : big ? 11 : 7.4, kickLift(KL, w) * k.s, true, big);
    }
    // Rails: lined up with the bar, the rider hops on by himself and slides it to the end
    for (const r of world.rails) {
      if (r.d < 0) continue;
      const u = d - r.d, lined = Math.abs(off - r.o) < 0.95;
      if (u < -3.2) r.ridden = 0;
      if (u > -2.8 && u < 0 && lined && !s.airborne) {
        const w = (u + 2.8) / 2.8;
        hop = RH * Math.sin((Math.PI / 2) * w) + 0.24 * Math.sin(Math.PI * w);
      }
      if (u >= 0 && u <= RL && (lined || s.rail === r) && s.air >= RH - 0.3) {
        lift = RH;
        onRail = r;
        r.ridden = Math.max(r.ridden, u);
      }
    }
    if (inp.jump && !s.airborne && s.fall <= 0) launch(isFree ? 5.4 : 5.8, Math.max(lift, hop), false);
    if (s.airborne) {
      s.airT += dt;
      s.vy -= pull(s.vy, s.hero) * dt;
      s.air += s.vy * dt;
      if (isFree) {
        if (s.airT > 0.08) {
          lockUp &&= inp.up;
          lockDown &&= inp.down;
          const flipIn = (inp.up && !lockUp ? 1 : 0) - (inp.down && !lockDown ? 1 : 0);
          s.spinV = damp(s.spinV, -inp.steer * 6.2, 6, dt);
          s.flipV = damp(s.flipV, flipIn * 6.6, 6, dt);
          s.spin += s.spinV * dt;
          s.flip += s.flipV * dt;
          // Hands off the keys: the board levels out toward the nearest clean landing
          if (!inp.steer) s.spin = damp(s.spin, Math.round(s.spin / Math.PI) * Math.PI, 3, dt);
          if (!flipIn) s.flip = damp(s.flip, Math.round(s.flip / TAU) * TAU, 3, dt);
          if (inp.grab && s.grabbed === 0) s.kind = inp.up && !lockUp ? 2 : inp.steer || (inp.down && !lockDown) ? 1 : 0;
          if (inp.grab) s.grabbed += dt;
          s.grab = damp(s.grab, inp.grab ? 1 : 0, 12, dt);
          s.live = nameOf(Math.round(s.spin / Math.PI), Math.round(s.flip / TAU), s.grabbed > 0.25);
        }
      } else {
        const p = Math.min(1, s.airT / s.airDur), e = ease(p), tr = s.trick || {};
        s.grab = (tr.grab || 0) * Math.sin(Math.PI * p);
        s.kind = tr.kind || 0;
        s.spin = (tr.spin || 0) * TAU * e + (tr.shifty || 0) * Math.sin(Math.PI * p) * 1.2;
        s.flip = (tr.flip || 0) * TAU * e;
        s.cork = (tr.cork || 0) * Math.sin(Math.PI * p) * 0.9;
      }
      if (s.air <= lift && s.vy < 0) land(lift, onRail);
    }
    // Off the end of a rail or the side of a ramp: drop down instead of snapping to the snow
    if (!s.airborne && s.air > Math.max(lift, hop) + 0.08) launch(0, s.air, null);
    if (!s.airborne) {
      s.air = Math.max(lift, hop);
      s.spin = damp(s.spin, 0, 8, dt);
      s.flip = damp(s.flip, 0, 14, dt);
      // Back on the snow after a rail: it counts if most of the bar was ridden
      if (s.rail && s.rail !== onRail && s.rail.ridden > RL * 0.6) award(s.rail.name, 200);
      if (onRail && onRail !== s.rail) emit("rail", {});
      s.rail = onRail;
    }
    if (s.fall > 0) s.fall = Math.max(0, s.fall - dt);

    // Stars and slalom gates are taken by passing close; checkpoints by riding through
    const st = world.stars;
    for (let i = 0; i < st.d.length; i++) {
      if (st.got[i] || st.d[i] <= lo - 1 || st.d[i] >= hi + 1 || Math.abs(st.o[i] - off) > 2.3 || Math.abs(st.h[i] - s.air) > 2.6) continue;
      st.got[i] = 1;
      run.stars++;
      if (isFree) {
        run.score += 50 * Math.max(1, run.mult);
        if (run.timer > 0) run.timer = Math.min(3.6, run.timer + 1);
      }
      emit("star", { i });
    }
    for (const f of world.flags) {
      if (f.got || f.d < 0 || f.d <= lo || f.d > hi || d < prevD || Math.abs(f.o - off) > 2.6) continue;
      f.got = true;
      run.gates++;
      if (isFree) {
        run.score += 100 * Math.max(1, run.mult);
        if (run.timer > 0) run.timer = Math.min(3.6, run.timer + 1.2);
      }
      emit("flag", { f });
    }
    while (gateN < world.gates.length && d >= world.gates[gateN]) emit("checkpoint", { i: gateN++ });
    while (gateN > 0 && d < world.gates[gateN - 1] - 4) gateN--;

    // Where the board is and how it lies on the ground
    const still = !isFree && s.speed < 0.9 && !s.airborne && !s.rail;
    s.stop = reduceMotion ? 1 : damp(s.stop, still ? 1 : 0, still ? 3 : 6.5, dt);
    // Each stop has its own way of waiting. Which one is settled while he is still riding in, so he never changes his mind standing.
    if (s.stop < 0.3 || first || reduceMotion) s.spot = world.rest.reduce((best, r, i) => (Math.abs(r - d) < Math.abs(world.rest[best] - d) ? i : best), 0);
    s.idleT = still && !reduceMotion ? s.idleT + dt : 0;
    const way = HEEL[s.spot % HEEL.length] ? -1 : 1; // +1: toe edge, facing up the hill. -1: heel edge, facing the valley.
    if (!isFree) s.skid = 0;
    s.squash = Math.max(0, s.squash - dt * 2.4);
    s.pump = Math.max(0, s.pump - dt * 3);
    s.slide = damp(s.slide, s.rail ? s.rail.turn : 0, 12, dt);
    const side = s.edge >= 0 ? 1 : -1;
    s.edge = damp(s.edge, s.edgeT * (s.airborne || s.rail ? 0.25 : 1) * (1 - s.stop) + s.stop * 0.36 * way + s.skid * 0.45 * side, 7, dt);
    s.yaw = first ? s.yawT : damp(s.yaw, s.yawT, 10, dt);
    const hx = Math.sin(s.yaw), hd = Math.cos(s.yaw), e = 0.8;
    const sf = (surface(s.x + hx * e, d + hd * e) - surface(s.x - hx * e, d - hd * e)) / (2 * e);
    const sl = (surface(s.x + hd * e, d - hx * e) - surface(s.x - hd * e, d + hx * e)) / (2 * e);
    fwd.set(hx, sf, -hd).normalize();
    rgt.set(hd, sl, hx).normalize();
    nrm.crossVectors(rgt, fwd).normalize();
    xa.crossVectors(nrm, fwd).normalize();
    za.crossVectors(xa, nrm);
    q1.setFromRotationMatrix(m4.makeBasis(xa, nrm, za));
    if (first || reduceMotion) s.ground.copy(q1);
    else s.ground.slerp(q1, 1 - Math.exp(-(s.airborne ? 3.5 : 14) * dt)); // the board follows the ground with a little lag
    first = false;
    // Standing still, the board lies across the slope on its toe edge; braking, it skids sideways
    s.quat.copy(s.ground).multiply(q1.setFromAxisAngle(YA, -s.stop * 1.22 * way - s.skid * 0.9 * side)).multiply(q2.setFromAxisAngle(ZA, s.edge * 0.62));
    s.pos.set(s.x, height(s.x, d) + s.air + 0.02, -d);

    const p = s.pose;
    p.time = time;
    p.edge = s.edge;
    p.rest = s.stop;
    p.idle = s.spot;
    p.idleT = s.idleT;
    p.air = s.airborne ? Math.min(1, s.airT * 5) * (1 - s.grab * 0.6) : s.rail ? 0.5 : 0;
    p.grab = s.grab;
    p.kind = s.kind;
    p.tuck = s.airborne ? 0 : s.tuck;
    p.turn = clamp(isFree ? s.turn * 0.8 : s.edgeT * 1.2, -1, 1);
    p.sit = s.fall > 0 ? Math.sin(Math.PI * clamp(1 - s.fall / 1.25, 0, 1)) ** 0.6 : 0;
    p.lean = s.ramp > 0 ? -0.5 : s.airborne ? 0 : clamp(s.speed / 40, 0, 0.4);
    p.crouch = Math.max(s.squash, s.ramp > 0 ? 0.3 + s.ramp * 0.45 : 0, s.grab * 0.75, s.rail ? 0.35 : 0, s.tuck * 0.8, s.skid * 0.5, 0.1 + Math.abs(s.edge) * 0.42 * (1 - s.stop) - s.pump * 0.12, s.airborne ? 0.12 + 0.5 * Math.sin(Math.PI * Math.min(1, s.airT / Math.max(s.airDur, 0.3))) ** 1.5 : 0);
    lastT = s.tt;
  };

  // Switching: Free ride starts where the rider stands and keeps the speed; Tour takes over at the same place
  const setMode = (mode, fresh) => {
    if (fresh) {
      Object.assign(run, { score: 0, pot: 0, mult: 0, timer: 0, stars: 0, tricks: 0, gates: 0, best: 0, time: 0, falls: 0, carves: 0 });
      link = 0;
      linkAt = -9;
      world.stars.got.fill(0);
      for (const f of world.flags) f.got = false;
    }
    if (mode === "free") {
      s.th = Math.atan(pathDX(s.d));
      s.turn = 0;
      s.speed = Math.max(s.speed, 5);
    } else {
      bank();
      s.vo = 0;
      steerT = s.off;
      manual = 1.5;
      s.skid = s.tuck = 0;
    }
    s.mode = mode;
  };
  const jumpTo = (t) => {
    s.tt = t;
    s.d = distAt(t);
    s.x = pathX(s.d);
    s.off = s.vo = s.vd = s.speed = 0;
    gateN = 0;
    first = true;
  };
  return { s, update, setMode, jumpTo, bank, surface };
}
