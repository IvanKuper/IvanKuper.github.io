const { test: base, expect } = require("@playwright/test");

// The mountain at the sizes a phone browser really shows, the rider's ways of waiting at a stop, and the points of a
// Free ride. three.js is served from node_modules, so these run offline.
const test = base.extend({
  page: async ({ page }, use) => {
    await page.route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => {
      const file = route.request().url().match(/three@0\.180\.0\/build\/([\w.]+)$/)?.[1];
      return file ? route.fulfill({ path: `node_modules/three/build/${file}`, headers: { "access-control-allow-origin": "*" } }) : route.abort();
    });
    await use(page);
  },
});

const open = async (page, query = "") => {
  await page.goto("/" + query);
  await expect(page.locator("html[data-scene=ready]")).toBeAttached({ timeout: 45_000 });
};
// Where the middle of the rider is on the screen, in pixels from the top (the page tells it when ?debug is set)
const riderY = (page) =>
  page.evaluate(() => {
    const scene = document.getElementById("scene");
    return (1 - scene.dataset.rider.split(",")[1]) * scene.getBoundingClientRect().height;
  });

// A phone browser with its own bars showing leaves about 390x664 of a 390x844 screen, a small phone 375x553
for (const [width, height] of [[390, 664], [375, 553]]) {
  test(`phone at ${width}x${height}: name, text and the four buttons are on the first screen, and the rider stands above the card`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, "?debug");
    const bar = await page.locator(".topbar").boundingBox();
    const card = await page.locator("#start .card").boundingBox();
    const inView = async (locator, name) => {
      const box = await locator.boundingBox();
      expect(box.y, name).toBeGreaterThanOrEqual(bar.y + bar.height);
      expect(box.y + box.height, name).toBeLessThanOrEqual(height);
    };
    await inView(page.locator("#start h1"), "name");
    await inView(page.locator("#start .card > p:not([class])"), "text");
    const buttons = page.locator("#start .cta a");
    await expect(buttons).toHaveCount(4);
    for (const name of ["Email me", "Resume", "GitHub", "LinkedIn"]) await inView(page.locator("#start .cta").getByRole("link", { name }), name);
    expect(card.y - (bar.y + bar.height), "room for the rider").toBeGreaterThan(120);
    // his middle is in the strip between the bar and the card, a quarter of his height clear of both
    await expect.poll(() => riderY(page), { timeout: 30_000 }).toBeGreaterThan(bar.y + bar.height + 25);
    await expect.poll(() => riderY(page), { timeout: 30_000 }).toBeLessThan(card.y - 20);
  });
}

test("phone: when the picture is taller than what is in view (the browser shows its bars), the rider still stands above the card", async ({ page }) => {
  // On a real phone the canvas is as tall as the screen without the bars. Here: 90 px taller than the window.
  await page.addInitScript(() =>
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "#scene { height: calc(100vh + 90px) !important; }";
      document.head.append(style);
    })
  );
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page, "?debug");
  for (const id of ["start", "about"]) {
    await page.evaluate((i) => {
      document.documentElement.style.scrollBehavior = "auto";
      scrollTo(0, document.getElementById(i).offsetTop);
    }, id);
    const top = () => page.evaluate((i) => document.querySelector(`#${i} .card`).getBoundingClientRect().top, id);
    await expect.poll(async () => (await top()) - (await riderY(page)), { message: id, timeout: 30_000 }).toBeGreaterThan(20);
  }
});

// The page is opened at the stop, so the rider starts there: without a graphics card the ride from one stop to the next takes minutes
const STOPS = ["start", "about", "greece", "sushi", "storm", "bizik", "arcade", "contact"];
for (const [n, id] of STOPS.entries()) {
  test(`the rider waits in his own way at stop ${n + 1}: ${id}`, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "?debug#" + id);
    expect(await page.evaluate(() => [...document.querySelectorAll(".stop")].map((s) => s.id))).toEqual(STOPS);
    await page.evaluate((i) => {
      const s = document.getElementById(i);
      document.documentElement.style.scrollBehavior = "auto";
      scrollTo(0, s.offsetTop + s.offsetHeight / 2 - innerHeight / 2);
    }, id);
    // arrived and standing still: the pose is the one that belongs to this stop (-1: still on the way)
    const pose = () => page.evaluate(() => (window.__ride().resting ? window.__ride().pose.idle : -1));
    await expect.poll(pose, { message: id, timeout: 70_000 }).toBe(n);
  });
}

test("Free ride: a carve let go into the next one pays points and starts a combo", async ({ page }) => {
  test.setTimeout(150_000); // without a graphics card a second of riding takes many seconds
  await open(page, "?debug");
  await page.locator(".modes [data-mode=free]").click();
  await expect(page.locator("html.free")).toBeAttached();
  // Hold one edge for a second of the game's own time, then the other, until a carve has been counted
  await page.evaluate(() => {
    const ride = window.__ride();
    const key = (k, on) => dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { key: k, bubbles: true, cancelable: true }));
    let side = "ArrowLeft", since = ride.run.time;
    key(side, true);
    const turn = () => {
      if (ride.run.carves || ride.mode !== "free") return key(side, false);
      if (ride.run.time - since > 1) {
        key(side, false);
        side = side === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
        key(side, true);
        since = ride.run.time;
      }
      requestAnimationFrame(turn);
    };
    requestAnimationFrame(turn);
  });
  await expect.poll(() => page.evaluate(() => window.__ride().run.carves), { timeout: 120_000 }).toBeGreaterThan(0);
  const run = await page.evaluate(() => ({ ...window.__ride().run }));
  expect(run.score).toBeGreaterThan(0);
  expect(run.mult).toBeGreaterThanOrEqual(1);
  await expect(page.locator("#combo")).toHaveClass(/on/);
});
