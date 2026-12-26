const { test: base, expect } = require("@playwright/test");

// The 3D run itself. three.js is served from node_modules in place of the CDN, so these tests also run offline.
const test = base.extend({
  page: async ({ page }, use) => {
    await page.route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => {
      const file = route.request().url().match(/three@0\.180\.0\/build\/([\w.]+)$/)?.[1];
      return file ? route.fulfill({ path: `node_modules/three/build/${file}`, headers: { "access-control-allow-origin": "*" } }) : route.abort();
    });
    await use(page);
  },
});

const open = async (page) => {
  await page.goto("/");
  await expect(page.locator("html[data-scene=ready]")).toBeAttached({ timeout: 45_000 });
};

test("steering keys leave browser shortcuts alone", async ({ page }) => {
  await open(page);
  const press = (init) =>
    page.evaluate((i) => {
      const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...i });
      document.body.dispatchEvent(e);
      return e.defaultPrevented;
    }, init);
  expect(await press({ key: "ArrowLeft" })).toBe(true); // steering
  expect(await press({ key: "ArrowLeft", altKey: true })).toBe(false); // back in history
  expect(await press({ key: "a", ctrlKey: true })).toBe(false); // select all
  expect(await press({ key: "d", metaKey: true })).toBe(false); // bookmark
  expect(await press({ key: "w", ctrlKey: true })).toBe(false); // close the tab
});

test("losing the graphics context falls back to the plain page", async ({ page }) => {
  await open(page);
  await page.evaluate(() => document.getElementById("scene").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
  await expect(page.locator("html.no-webgl")).toBeAttached();
  await expect(page.locator("#contact .card")).toHaveCSS("opacity", "1");
});

test("reduced motion: the scene stops drawing when nothing moves, and draws again on scroll", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    window.draws = 0;
    const real = WebGL2RenderingContext.prototype.drawElements;
    WebGL2RenderingContext.prototype.drawElements = function (...a) {
      window.draws++;
      return real.apply(this, a);
    };
  });
  await open(page);
  const drawn = async (ms) => {
    const before = await page.evaluate(() => window.draws);
    await page.waitForTimeout(ms);
    return (await page.evaluate(() => window.draws)) - before;
  };
  await expect.poll(() => drawn(300), { timeout: 30_000 }).toBe(0);
  await page.evaluate(() => scrollTo(0, 900));
  expect(await drawn(500)).toBeGreaterThan(0);
});

test("phone: the first screen shows the mountain above the card, and the whole card under it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const card = await page.locator("#start .card").boundingBox();
  const bar = await page.locator(".topbar").boundingBox();
  expect(card.y - (bar.y + bar.height)).toBeGreaterThan(200); // room for the rider under the start gate
  expect(card.y + card.height).toBeLessThanOrEqual(844); // and nothing of the card is cut off
});

test("short laptop screen: each project's title and buttons are in view together", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  for (const id of ["greece", "sushi", "storm", "bizik"]) {
    const [title, buttons, bar] = await page.evaluate((i) => {
      const s = document.getElementById(i);
      document.documentElement.style.scrollBehavior = "auto";
      scrollTo(0, s.offsetTop + s.offsetHeight / 2 - innerHeight / 2);
      const box = (q) => document.querySelector(q).getBoundingClientRect();
      return [box(`#${i} h2`).top, box(`#${i} .btn:last-of-type`).bottom, box(".topbar").bottom];
    }, id);
    expect(title, `${id} title`).toBeGreaterThanOrEqual(bar);
    expect(buttons, `${id} buttons`).toBeLessThanOrEqual(720);
  }
});

test("tablet and laptop: the star counter never covers a card", async ({ page }) => {
  await page.goto("/");
  for (const width of [768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const [card, meter] = await page.evaluate(() => [
      Math.max(...[...document.querySelectorAll(".card")].map((c) => c.getBoundingClientRect().right)),
      document.querySelector(".hud").getBoundingClientRect().left,
    ]);
    expect(card, `at ${width}`).toBeLessThanOrEqual(meter);
  }
});
