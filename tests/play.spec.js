const { test: base, expect } = require("@playwright/test");

// The two ways to ride, the menu and the sound controls. three.js is served from node_modules, so these run offline.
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

test("Free ride: the rider goes down by himself, the cards step aside, Escape returns to the tour at the same place", async ({ page }) => {
  test.setTimeout(120_000); // without a graphics card a frame takes long, and so does the way down
  await open(page);
  await expect(page.locator("#greece .card")).toBeVisible();
  await page.locator(".modes [data-mode=free]").click();
  await expect(page.locator("html.free")).toBeAttached();
  await expect(page.locator(".modes [data-mode=free]")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#play")).toBeVisible();
  await expect(page.locator("#greece .card")).toBeHidden();
  await expect(page.locator("#say")).toContainText("Free ride");
  // Gravity does the riding: the page follows the rider down without any scrolling by the visitor
  await expect.poll(() => page.evaluate(() => scrollY), { timeout: 80_000 }).toBeGreaterThan(150);
  // Contact links stay one click away during the game
  for (const href of ["mailto:IvanKuper7@gmail.com", "classic.html#resume", "https://github.com/IvanKuper", "https://www.linkedin.com/in/ivankuper/"]) {
    await expect(page.locator(`.links a[href="${href}"]`)).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(page.locator("html.free")).toHaveCount(0);
  await expect(page.locator("#play")).toBeHidden();
  await expect(page.locator(".modes [data-mode=tour]")).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(150);
});

test("Free ride: the game keys do not scroll the page, and browser shortcuts stay with the browser", async ({ page }) => {
  await open(page);
  await page.locator(".hint .go").click();
  await expect(page.locator("html.free")).toBeAttached();
  const press = (init) =>
    page.evaluate((i) => {
      const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...i });
      document.body.dispatchEvent(e);
      document.body.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, ...i }));
      return e.defaultPrevented;
    }, init);
  for (const key of ["ArrowUp", "ArrowDown", " ", "ArrowLeft", "s", "PageDown"]) expect(await press({ key }), key).toBe(true);
  expect(await press({ key: "ArrowLeft", altKey: true })).toBe(false);
  expect(await press({ key: "s", metaKey: true })).toBe(false);
});

test("Free ride: a section link from the menu goes back to the tour and to that card", async ({ page }) => {
  await open(page);
  await page.locator(".modes [data-mode=free]").click();
  await expect(page.locator("html.free")).toBeAttached();
  await page.locator("#menuBtn").click();
  await expect(page.locator("#menu li a")).toHaveCount(8);
  await page.locator('#menu a[href="#sushi"]').click();
  await expect(page.locator("html.free")).toHaveCount(0);
  await expect(page.locator("#sushi .card")).toBeInViewport({ timeout: 15_000 });
});

test("the personal best is remembered and shown on the score board", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("snow-best", JSON.stringify({ score: 4321 })));
  await open(page);
  await page.locator(".modes [data-mode=free]").click();
  await expect(page.locator("#best")).toHaveText("4,321");
});

test("reduced motion: only the calm tour is offered", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(page.locator(".modes")).toBeHidden();
  await expect(page.locator(".hint .go")).toBeHidden();
});

test("sound is off until asked for, then music and effects have their own volume", async ({ page }) => {
  await open(page);
  const sound = page.locator("#sound");
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#mixBtn")).toBeHidden();
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Music")).toBeVisible();
  await page.getByLabel("Effects").fill("20");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("snow-vol")).fx)).toBeCloseTo(0.2);
  await page.keyboard.press("Escape");
  await expect(page.locator("#mixer")).toBeHidden();
});

test("top bar: nothing overlaps and nothing leaves the screen, at any width", async ({ page }) => {
  await open(page);
  for (const soundOn of [false, true]) {
    if (soundOn) {
      await page.locator("#sound").click(); // one more button appears in the bar
      await page.keyboard.press("Escape");
    }
  for (const width of [360, 390, 430, 600, 720, 721, 780, 900, 1010, 1024, 1140, 1141, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const bad = await page.evaluate(() => {
      const els = [...document.querySelectorAll(".topbar a, .topbar button, .meter")].filter((e) => e.getClientRects().length);
      const rs = els.map((e) => e.getBoundingClientRect());
      const out = [];
      els.forEach((a, i) => {
        if (rs[i].left < -0.5 || rs[i].right > innerWidth + 0.5) out.push(`${a.textContent.trim()} off-screen`);
        els.forEach((c, j) => {
          if (j <= i || a.contains(c) || c.contains(a)) return;
          if (Math.min(rs[i].right, rs[j].right) - Math.max(rs[i].left, rs[j].left) > 0.5 && Math.min(rs[i].bottom, rs[j].bottom) - Math.max(rs[i].top, rs[j].top) > 0.5) out.push(`${a.textContent.trim()} x ${c.textContent.trim()}`);
        });
      });
      return out;
    });
    expect(bad, `at ${width}px, sound ${soundOn ? "on" : "off"}`).toEqual([]);
  }
  }
});

test("phone: email, resume, GitHub and LinkedIn are one tap away, every section two", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  for (const name of ["Email me", "Resume", "GitHub", "LinkedIn"]) await expect(page.locator(".links").getByRole("link", { name })).toBeVisible();
  const menu = page.getByRole("button", { name: "Projects" });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.locator('#menu a[href="#bizik"]').click();
  await expect(page.locator("#menu")).toBeHidden();
  await expect(page.locator("#bizik")).toBeInViewport();
});

test("Free ride: the key help covers neither the points nor the line that names the place, at any width", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  await page.getByRole("button", { name: /free ride/i }).first().click();
  await expect(page.locator(".help")).toBeVisible();
  const hits = [];
  for (const width of [740, 780, 1024, 1200, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    hits.push(...await page.evaluate((w) => {
      const place = document.querySelector(".place");
      const was = place.hidden;
      place.hidden = false;
      const box = (q) => document.querySelector(q).getBoundingClientRect();
      const help = box(".help");
      const out = [".play", ".place"].filter((q) => {
        const b = box(q);
        return help.left < b.right && b.left < help.right && help.top < b.bottom && b.top < help.bottom;
      }).map((q) => `${w}: ${q}`);
      place.hidden = was;
      return out;
    }, width));
  }
  expect(hits).toEqual([]);
});

const ride = async (page) => {
  await page.locator("[data-mode=free]:visible").first().click();
  await expect(page.locator("html.free")).toBeAttached();
};

test("Free ride: losing the graphics context gives the cards and the scrolling back", async ({ page }) => {
  await open(page);
  await ride(page);
  await page.evaluate(() => document.getElementById("scene").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
  await expect(page.locator("html.no-webgl")).toBeAttached();
  await expect(page.locator("html.free")).toHaveCount(0);
  await expect(page.locator("main")).toBeVisible();
  const before = await page.evaluate(() => scrollY);
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 100);
});

test("Free ride: Escape closes the open menu or volume first, and only then ends the ride", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await ride(page);
  await page.locator("#menuBtn").click();
  await expect(page.locator("#menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#menu")).toBeHidden();
  await expect(page.locator("html.free")).toBeAttached();
  await page.locator("#sound").click();
  await expect(page.locator("#mixer")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#mixer")).toBeHidden();
  await expect(page.locator("html.free")).toBeAttached();
  await page.keyboard.press("Escape");
  await expect(page.locator("html.free")).toHaveCount(0);
});

test("keyboard: Tab goes from the Projects button straight into its menu", async ({ page }) => {
  await open(page);
  await page.locator("#menuBtn").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement.closest("#menu"))).toBe(true);
});

test("a menu link brings the whole project card into view, buttons included", async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    for (const id of ["greece", "sushi", "storm", "bizik"]) {
      await page.evaluate((h) => document.querySelector(h).scrollIntoView({ behavior: "instant" }), "#" + id);
      const card = await page.locator(`#${id} .card`).boundingBox();
      const last = await page.locator(`#${id} .card .btn`).last().boundingBox();
      expect(card.y, `${id} ${width}`).toBeGreaterThan(55);
      expect(last.y + last.height, `${id} ${width}`).toBeLessThanOrEqual(height);
    }
  }
});

test("Free ride pressed while the mountain is still being built starts when it is ready", async ({ page }) => {
  let go;
  const wait = new Promise((r) => (go = r));
  await page.route("**/snow/game.js", async (route) => (await wait, route.continue()));
  await page.goto("/", { waitUntil: "commit" });
  await page.locator(".play-hint [data-mode=free]").click();
  go();
  await expect(page.locator("html.free")).toBeAttached({ timeout: 45_000 });
});
