// Free ride: the game layer over the ride. Switches between the two modes, keeps the score board and the personal best,
// reads the extra keys, the touch buttons and a gamepad, shows the place just passed, and writes the summary at the lodge.
import { reduceMotion, clamp } from "./core.js";
import { STARS } from "./props.js";

const fmt = (n) => Math.round(n).toLocaleString("en-US");

export function makePlay({ ride, inp, maxScroll, stops, stopT, showTrick, showLive }) {
  const s = ride.s, run = s.run;
  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);
  const [modes, board, pts, combo, kmh, bestEl, place, stopHere, help, pad, sayEl, summary] = ["modes", "play", "pts", "combo", "kmh", "best", "place", "stopHere", "help", "pad", "say", "summary"].map($);
  const off = { frame() {}, event: (e) => e.type === "trick" && showTrick(e.name), toTour() {} };
  if (reduceMotion) return off; // with reduced motion the page stays a calm tour
  const mixer = $("mixer");
  const touch = matchMedia("(hover: none)").matches;
  let best = { score: 0 };
  try {
    best = JSON.parse(localStorage.getItem("snow-best")) || best;
  } catch {}
  bestEl.textContent = fmt(best.score);
  const say = (text) => (sayEl.textContent = text);
  const block = (e) => e.target.closest?.("#mixer, #menu") || e.preventDefault(); // the volume and the menu still slide
  let started = false, left = 0, placeI = -1, placeD = 0, shown = {}, count = 0, countAt = 0, bankedUntil = 0;
  const set = (el, key, value) => shown[key] !== value && (el.textContent = shown[key] = value);

  const setMode = (mode) => {
    if (mode === s.mode) return;
    const free = mode === "free";
    if (free) {
      const again = s.tt > Math.min(0.97, stopT().at(-1) - 0.01); // from the lodge: up again, from the top
      const fresh = !started || again || s.tt < 0.02 || s.tt < left - 0.02; // higher up than where the last ride ended: a new ride
      if (again) {
        scrollTo({ top: 0, behavior: "instant" });
        ride.jumpTo(0);
      }
      ride.setMode("free", fresh);
      if (fresh) for (const el of document.querySelectorAll("[data-stars]")) el.textContent = 0;
      started = true;
      summary.hidden = true;
      document.activeElement?.blur(); // Space is the jump key now, not "press this button"
      say("Free ride. Left and right arrows steer, Space jumps, Shift grabs, up tucks, down brakes. Escape goes back to the tour.");
    } else {
      left = s.tt;
      ride.setMode("tour");
      scrollTo({ top: s.tt * maxScroll(), behavior: "instant" });
      inp.up = inp.down = inp.grab = false;
      showLive("");
    }
    root.classList.toggle("free", free);
    for (const b of modes.children) b.setAttribute("aria-pressed", b.dataset.mode === mode);
    board.hidden = help.hidden = !free;
    pad.hidden = !(free && touch);
    place.hidden = true;
    // The page must not scroll under the game; in Free ride the game moves the page itself
    for (const type of ["wheel", "touchmove"]) free ? addEventListener(type, block, { passive: false }) : removeEventListener(type, block, { passive: false });
  };
  root.classList.add("game");
  modes.hidden = false;
  for (const b of document.querySelectorAll("[data-mode]")) b.addEventListener("click", () => setMode(b.dataset.mode));
  // A link to a section (rail, menu, "Ride again") is a wish to read: back to the tour first, then the browser scrolls there
  addEventListener("click", (e) => s.mode === "free" && e.target.closest?.('a[href^="#"]') && setMode("tour"), true);
  stopHere.addEventListener("click", () => {
    const i = placeI;
    setMode("tour");
    scrollTo({ top: stopT()[i] * maxScroll(), behavior: "smooth" });
    stops[i].querySelector("h2, h1")?.setAttribute("tabindex", "-1");
    stops[i].querySelector("h2, h1")?.focus({ preventScroll: true });
  });

  // ---- Keys of the game (steering and Space live in game.js and work in both modes) ----
  const shortcut = (e) => e.ctrlKey || e.metaKey || e.altKey;
  const role = { ArrowUp: "up", w: "up", W: "up", ArrowDown: "down", s: "down", S: "down", Shift: "grab", e: "grab", E: "grab", x: "grab", X: "grab" };
  addEventListener("keydown", (e) => {
    if (s.mode !== "free" || shortcut(e) || e.target.closest?.("input, textarea")) return;
    if (e.key === "Escape") return e.defaultPrevented || !mixer.hidden || setMode("tour"); // it closes an open panel first
    if (e.key === "Enter" && !place.hidden && !e.target.closest?.("a, button")) return stopHere.click();
    if (role[e.key]) inp[role[e.key]] = true;
    else if (e.key === " ") {
      if (e.target.closest?.("a, button")) return; // Space presses the button that has the focus
      if (!e.repeat) inp.jump = inp.jumpHeld = true;
    } else if (!["PageUp", "PageDown", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
  });
  addEventListener("keyup", (e) => {
    if (role[e.key]) inp[role[e.key]] = false;
    if (e.key === " " && s.mode === "free" && !e.target.closest?.("a, button")) e.preventDefault(), (inp.jumpHeld = false);
  });

  // ---- Touch: a thumb anywhere on the left steers (and tucks or brakes), two round buttons on the right ----
  let stick = null;
  addEventListener("touchstart", (e) => {
    const t = e.changedTouches[0];
    if (s.mode === "free" && !stick && t.clientX < innerWidth * 0.6 && !e.target.closest?.("button, a, #mixer, #menu")) stick = { id: t.identifier, x: t.clientX, y: t.clientY };
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    const t = stick && [...e.changedTouches].find((c) => c.identifier === stick.id);
    if (!t) return;
    inp.steer = clamp((t.clientX - stick.x) / 46, -1, 1);
    inp.up = t.clientY - stick.y < -40;
    inp.down = t.clientY - stick.y > 40;
  }, { passive: true });
  const lift = (e) => {
    if (!stick || ![...e.changedTouches].some((c) => c.identifier === stick.id)) return;
    stick = null;
    inp.steer = 0;
    inp.up = inp.down = false;
  };
  addEventListener("touchend", lift);
  addEventListener("touchcancel", lift);
  for (const b of pad.children) {
    const down = b.dataset.pad === "jump" ? () => (inp.jump = inp.jumpHeld = true) : () => (inp.grab = true);
    const up = b.dataset.pad === "jump" ? () => (inp.jumpHeld = false) : () => (inp.grab = false);
    b.addEventListener("pointerdown", (e) => (e.preventDefault(), down()));
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(type, up);
  }

  // ---- Gamepad: left stick steers, A jumps, X or B grabs, triggers tuck and brake, Start switches the mode ----
  let padUsed = false, was = {};
  const pollPad = () => {
    const gp = navigator.getGamepads?.().find((g) => g && g.connected);
    if (!gp) return;
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    const on = (i) => !!gp.buttons[i]?.pressed;
    const edge = (i) => on(i) && !was[i];
    if (Math.abs(ax) > 0.18) (inp.steer = ax), (padUsed = true);
    else if (padUsed) (inp.steer = 0), (padUsed = false);
    if (edge(0)) inp.jump = true;
    if (edge(9)) setMode(s.mode === "free" ? "tour" : "free");
    if (s.mode === "free") {
      const any = on(0) || on(1) || on(2) || on(6) || on(7) || Math.abs(ay) > 0.5;
      if (any || was.any) {
        inp.jumpHeld = on(0);
        inp.grab = on(1) || on(2);
        inp.up = on(7) || ay < -0.5;
        inp.down = on(6) || ay > 0.5;
      }
      was.any = any;
    }
    for (const i of [0, 9]) was[i] = on(i);
  };

  const finish = () => {
    const t = Math.round(run.time);
    const record = run.score > best.score;
    if (record) {
      best = { score: run.score, stars: run.stars, time: t };
      try {
        localStorage.setItem("snow-best", JSON.stringify(best));
      } catch {}
      bestEl.textContent = fmt(best.score);
    }
    const text =
      `Free ride: ${fmt(run.score)} points in ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}, ${run.stars} of ${STARS} stars, ${run.tricks} trick${run.tricks === 1 ? "" : "s"}, ` +
      `${run.gates} flag gate${run.gates === 1 ? "" : "s"}${run.best > 1 ? `, best combo ×${run.best}` : ""}. ` +
      (record ? "A new personal best!" : `Personal best: ${fmt(best.score)}.`);
    setMode("tour");
    summary.textContent = text;
    summary.hidden = false;
    document.getElementById("haul").hidden = true; // the summary says it all
    requestAnimationFrame(() => scrollTo({ top: stopT().at(-1) * maxScroll(), behavior: "instant" })); // the whole card in view, title included
    say(text);
  };

  return {
    setMode,
    toTour: () => setMode("tour"),
    event(e) {
      if (s.mode !== "free") return e.type === "trick" && showTrick(e.name);
      if (e.type === "trick") showTrick(e.points ? `${e.name} +${e.points}` : e.name);
      else if (e.type === "fall") showTrick("Wipe-out");
      else if (e.type === "land") showLive(""); // (a plain landing: nothing was turned far enough to have a name)
      else if (e.type === "bank") {
        // The combo is paid out: the sum stands beside the points for a moment
        board.classList.remove("pop");
        void board.offsetWidth;
        board.classList.add("pop");
        set(combo.firstElementChild, "combo", `+${fmt(e.gain)}`);
        combo.classList.add("on", "paid");
        shown.live = true;
        bankedUntil = performance.now() + 1500;
      } else if (e.type === "flow") {
        combo.classList.remove("beat");
        void combo.offsetWidth;
        combo.classList.add("beat");
      } else if (e.type === "checkpoint" && e.i > 0 && e.i < stops.length - 1) {
        placeI = e.i;
        placeD = s.d;
        place.firstElementChild.textContent = `${stops[e.i].querySelector(".eyebrow").textContent.split("·")[0].trim()} · ${stops[e.i].querySelector("h2").textContent.trim()}`;
        place.hidden = false;
        help.hidden = true; // one line at a time
      } else if (e.type === "finish") finish();
    },
    frame() {
      pollPad();
      if (s.mode !== "free") return;
      const top = s.tt * maxScroll();
      if (Math.abs(scrollY - top) > 1) scrollTo({ top, behavior: "instant" });
      // The points run up to their new sum instead of jumping there
      const now = performance.now(), step = Math.min(0.1, (now - countAt) / 1000);
      countAt = now;
      count = run.score < count || run.score - count < 1 ? run.score : count + (run.score - count) * Math.min(1, step * 9);
      set(pts, "pts", fmt(count));
      set(kmh, "kmh", Math.round(s.speed * 3.6));
      if (s.airborne) showLive(s.live);
      const paid = now < bankedUntil && !run.mult, live = run.mult > 0 || paid;
      if (live !== shown.live) combo.classList.toggle("on", (shown.live = live));
      if (!paid) combo.classList.remove("paid");
      if (run.mult > 0) {
        set(combo.firstElementChild, "combo", run.pot ? `×${run.mult}  +${fmt(run.pot)}` : `×${run.mult}  flow`);
        combo.style.setProperty("--left", clamp(run.timer / 3.6, 0, 1).toFixed(2));
      }
      if (!place.hidden && s.d - placeD > 110) place.hidden = true;
    },
  };
}
