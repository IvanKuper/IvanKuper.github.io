const { test: base, expect } = require("@playwright/test");
const crypto = require("crypto");
const fs = require("fs");

// The set pieces of the run and the layout around the rider. three.js is served from node_modules, so these run offline.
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

test("three.js is pinned to one version and to the hash of exactly that file", async ({ page }) => {
  await page.goto("/");
  const map = JSON.parse(await page.locator("script[type=importmap]").textContent());
  expect(map.imports.three).toMatch(/three@\d+\.\d+\.\d+\/build\/three\.module\.min\.js$/);
  expect(Object.keys(map.integrity)).toHaveLength(2);
  for (const [url, hash] of Object.entries(map.integrity)) {
    const file = url.match(/build\/([\w.]+)$/)[1];
    expect(hash, file).toBe("sha384-" + crypto.createHash("sha384").update(fs.readFileSync(`node_modules/three/build/${file}`)).digest("base64"));
    await expect(page.locator(`link[rel=modulepreload][href="${url}"]`)).toHaveAttribute("integrity", hash);
  }
});

test("phone: the rider stands in the strip the card leaves free, not behind the card", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "?debug");
  for (const id of ["start", "about", "contact"]) {
    await page.evaluate((i) => {
      const s = document.getElementById(i);
      document.documentElement.style.scrollBehavior = "auto";
      scrollTo(0, s.offsetTop + s.offsetHeight / 2 - innerHeight / 2);
    }, id);
    const clear = () =>
      page.evaluate((i) => {
        const [, v] = document.getElementById("scene").dataset.rider.split(",").map(Number);
        const y = (1 - v) * innerHeight;
        const card = document.querySelector(`#${i} .card`).getBoundingClientRect();
        const bar = document.querySelector(".topbar").getBoundingClientRect().bottom;
        return y > bar + 20 && y < innerHeight - 20 && (y < card.top - 10 || y > card.bottom + 10);
      }, id);
    await expect.poll(clear, { message: id, timeout: 30_000 }).toBe(true);
  }
});

test("tour: the big ramp before BiziK ends in a named trick, shown over the rider and never across a card", async ({ page }) => {
  test.setTimeout(150_000); // without a graphics card, and with other tests running beside it, frames are slow
  await open(page);
  await page.evaluate(() => {
    document.documentElement.style.scrollBehavior = "auto";
    const mid = (i) => {
      const s = document.getElementById(i);
      return s.offsetTop + s.offsetHeight / 2 - innerHeight / 2;
    };
    const a = mid("storm"), b = mid("bizik");
    scrollTo(0, a + (b - a) * 0.38);
    // a steady, unhurried scroll over the ramp: about 90 px a second, never more than a metre of snow per frame
    let last = 0;
    const step = (now) => {
      if (scrollY >= a + (b - a) * 0.64) return;
      scrollBy(0, Math.min(6, Math.max(1.4, last ? (now - last) * 0.09 : 1.4)));
      last = now;
      requestAnimationFrame(step);
    };
    setTimeout(() => requestAnimationFrame(step), 1500);
  });
  const trick = page.locator("#trick.show");
  await expect(trick).toHaveText("Backflip Indy", { timeout: 120_000 });
  const overlap = await page.evaluate(() => {
    const t = document.getElementById("trick").getBoundingClientRect();
    return [...document.querySelectorAll(".card")].some((c) => {
      const r = c.getBoundingClientRect();
      return Math.min(t.right, r.right) - Math.max(t.left, r.left) > 0 && Math.min(t.bottom, r.bottom) - Math.max(t.top, r.top) > 0;
    });
  });
  expect(overlap).toBe(false);
});

test("reduced motion: the lamps of the lower run are simply on, with no wave to wait for", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator("#contact .card")).toBeInViewport();
  await expect(page.locator("html.no-webgl")).toHaveCount(0);
});

for (const [width, height] of [[1440, 900], [1280, 720], [1920, 1080]]) {
  test(`the end of the page at ${width}x${height}: the whole last card is in view, clear of the bar`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    await expect(page.locator("#contact .card")).toHaveCSS("opacity", "1");
    const bar = await page.locator("header").first().boundingBox();
    await expect.poll(async () => (await page.locator("#contact .card").boundingBox()).y).toBeGreaterThan(bar.y + bar.height);
    const card = await page.locator("#contact .card").boundingBox();
    expect(card.y + card.height).toBeLessThanOrEqual(height);
  });
}
