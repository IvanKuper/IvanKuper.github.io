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

// "Projects" menu: every section one click away from the bar, on any screen
const menu = document.getElementById("menu");
const menuBtn = document.getElementById("menuBtn");
for (const s of stops) {
  const li = document.createElement("li");
  const title = s.querySelector("h2")?.textContent.trim() || "Ivan Kuper";
  li.innerHTML = `<a href="#${s.id}"><b>${s.dataset.label}</b><span></span></a>`;
  li.querySelector("span").textContent = title;
  document.getElementById("menuList").append(li);
}
const openMenu = (open) => {
  menu.hidden = !open;
  menuBtn.setAttribute("aria-expanded", open);
};
let byKey = false; // opened with the keyboard
menuBtn.addEventListener("click", (e) => {
  byKey = !e.detail;
  if (e.detail) menuBtn.blur(); // after a mouse click Space is the jump key, not this button
  openMenu(menu.hidden);
});
menu.addEventListener("click", (e) => e.target.closest("a") && openMenu(false));
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || menu.hidden) return;
  e.preventDefault(); // this Escape is used up: it does not end a Free ride as well
  openMenu(false);
  if (byKey || !root.classList.contains("free")) menuBtn.focus();
});
addEventListener("pointerdown", (e) => menu.hidden || e.target.closest("#menu, #menuBtn") || openMenu(false));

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
// Everything 3D lives in game.js and the modules it brings in. Without WebGL, or if the 3D library cannot load,
// the page stays what it already is: the same content as plain cards.
// "Free ride" pressed while the mountain is still being built: remembered, unless the visitor has moved on since.
let wish = false;
const early = (e) => (wish = !!e.target.closest?.("[data-mode=free]"));
addEventListener("click", early, true);
import("./game.js")
  .then((game) => game.start({ stops, maxScroll, noWebgl }))
  .then((play) => {
    removeEventListener("click", early, true);
    if (wish && scrollY < 40) play?.setMode?.("free");
  })
  .catch(noWebgl);
