const { test, expect } = require("./fixtures");

let errors;
test.beforeEach(({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
});

const SECTIONS = ["start", "about", "greece", "sushi", "storm", "bizik", "arcade", "contact"];
const RAIL = ["Top", "About", "Greece", "Sushi", "StoRM", "BiziK", "More", "Lodge"];

// Every local file a page asks for (images, styles, scripts, links to other local pages) must exist.
async function expectLocalFilesExist(page, request) {
  const urls = await page.evaluate(() =>
    [...document.querySelectorAll("img[src], link[href], script[src], a[href]")]
      .map((el) => el.getAttribute("src") || el.getAttribute("href"))
      .filter((u) => u && !/^(https?:|mailto:|tel:|#|data:)/.test(u))
  );
  expect(urls.length).toBeGreaterThan(5);
  for (const u of new Set(urls)) {
    const res = await request.get(new URL(u, page.url()).href);
    expect(res.status(), `${u} is missing`).toBe(200);
  }
}

test.describe("main site (snow run)", () => {
  test("loads with the headline, every section, and no script errors", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("Ivan Kuper | Full-Stack Developer");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("web apps end to end");
    for (const id of SECTIONS) await expect(page.locator(`#${id}`)).toBeAttached();
    await expect(page.locator("html.no-webgl")).toHaveCount(1); // three.js is blocked in tests, the page must still work
    expect(errors).toEqual([]);
  });

  test("the side rail lists every section and jumps to it", async ({ page }) => {
    await page.goto("/");
    const links = page.locator("#rail a");
    await expect(links).toHaveText(RAIL);
    await page.locator("#rail a", { hasText: "BiziK" }).click();
    await expect(page.locator("#bizik")).toBeInViewport();
    await expect(page.locator("#rail a.on")).toHaveText("BiziK");
    await expect(page.locator("#bizik .card")).toHaveClass(/\bin\b/);
  });

  test("scrolling down reveals every section's heading", async ({ page }) => {
    await page.goto("/");
    for (const id of SECTIONS.slice(1)) {
      await page.locator(`#${id}`).scrollIntoViewIfNeeded();
      await expect(page.locator(`#${id} h2`).first()).toBeVisible();
    }
  });

  test("project cards link to the code and the live demo", async ({ page }) => {
    await page.goto("/");
    const hrefs = {
      greece: ["https://github.com/IvanKuper/Greece", "https://greece-k88x.onrender.com/"],
      storm: ["https://github.com/IvanKuper/StoRM-Master", "https://storm-shop.onrender.com/"],
      bizik: ["https://github.com/IvanKuper/BiziK", "https://bizik.netlify.app/"],
    };
    for (const [id, [code, demo]] of Object.entries(hrefs)) {
      await expect(page.locator(`#${id} a[href="${code}"]`)).toBeVisible();
      await expect(page.locator(`#${id} a[href="${demo}"]`)).toBeVisible();
    }
    await expect(page.locator("#arcade li a")).toHaveCount(6);
  });

  test("contact section: email, LinkedIn, GitHub, and the classic site link", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('#contact a[href="mailto:IvanKuper7@gmail.com"]')).toBeVisible();
    await expect(page.locator('#contact a[href="https://www.linkedin.com/in/ivankuper/"]')).toBeVisible();
    await expect(page.locator('#contact a[href="https://github.com/IvanKuper"]')).toBeVisible();
    await page.getByRole("link", { name: "Classic site" }).click();
    await expect(page).toHaveURL(/classic\.html$/);
  });

  test("every external link opens in a new tab safely, every #link has a target, every local file exists", async ({ page, request }) => {
    await page.goto("/");
    const bad = await page.$$eval("a[href^='http']", (as) =>
      as.filter((a) => a.target !== "_blank" || !/noopener/.test(a.rel)).map((a) => a.href)
    );
    expect(bad).toEqual([]);
    const missing = await page.$$eval("a[href^='#']", (as) =>
      as.map((a) => a.getAttribute("href")).filter((h) => h.length > 1 && !document.querySelector(h))
    );
    expect(missing).toEqual([]);
    await expectLocalFilesExist(page, request);
  });

  test.describe("phone width", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("no sideways scrolling and every section fits the screen", async ({ page }) => {
      await page.goto("/");
      for (const id of SECTIONS) {
        await page.locator(`#${id}`).scrollIntoViewIfNeeded();
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(wide, `#${id} makes the page wider than the phone`).toBeLessThanOrEqual(1);
      }
      const cards = await page.$$eval(".card", (cs) => cs.filter((c) => c.getBoundingClientRect().right > innerWidth + 1).length);
      expect(cards).toBe(0);
    });
  });
});

test.describe("classic site", () => {
  test("loads with its navigation, sections and no script errors", async ({ page }) => {
    await page.goto("/classic.html");
    await expect(page).toHaveTitle("Ivan Kuper | Full-Stack Developer & UI/UX Designer");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    for (const id of ["about", "resume", "portfolio", "services", "contact"]) {
      await expect(page.locator(`#${id}`)).toBeAttached();
      await expect(page.locator(`#navbar a[href="#${id}"]`)).toHaveCount(1);
    }
    expect(errors).toEqual([]);
  });

  test("portfolio filter shows only the chosen kind of project", async ({ page }) => {
    await page.goto("/classic.html");
    await page.locator("#portfolio").scrollIntoViewIfNeeded();
    const visible = () =>
      page.$$eval(".portfolio-item", (items) => items.filter((i) => getComputedStyle(i).display !== "none").length);
    const all = await visible();
    await page.locator('#portfolio-flters [data-filter=".filter-web"]').click();
    await expect.poll(visible).toBeLessThan(all);
    await page.locator('#portfolio-flters [data-filter="*"]').click();
    await expect.poll(visible).toBe(all);
  });

  test("no filter button leads to an empty list", async ({ page }) => {
    await page.goto("/classic.html");
    const empty = await page.$$eval("#portfolio-flters [data-filter^='.']", (bs) =>
      bs.filter((b) => !document.querySelector(".portfolio-item" + b.dataset.filter)).map((b) => b.textContent)
    );
    expect(empty).toEqual([]);
  });

  test("contact form needs every field, then stays on the page and opens the mail app", async ({ page }) => {
    await page.goto("/classic.html");
    await page.locator("#contact").scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: "Send Message" }).click();
    expect(await page.locator("#contact-form").evaluate((f) => f.checkValidity())).toBe(false);
    await page.locator("#name").fill("Test Visitor");
    await page.locator("#email").fill("visitor@example.com");
    await page.locator("#subject").fill("Hello");
    await page.locator("#message").fill("Testing the form");
    expect(await page.locator("#contact-form").evaluate((f) => f.checkValidity())).toBe(true);
    await page.getByRole("button", { name: "Send Message" }).click();
    await expect(page).toHaveURL(/classic\.html/);
    expect(errors).toEqual([]);
  });

  test("every local file the page uses exists, external links open safely", async ({ page, request }) => {
    await page.goto("/classic.html");
    await expectLocalFilesExist(page, request);
    const bad = await page.$$eval("a[target=_blank]", (as) => as.filter((a) => !/noopener/.test(a.rel)).map((a) => a.href));
    expect(bad).toEqual([]);
  });

  test.describe("phone width", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("no sideways scrolling", async ({ page }) => {
      await page.goto("/classic.html");
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(wide).toBeLessThanOrEqual(1);
    });

    test("form text is 16px or more: under that an iPhone zooms the page in on every tap of a field", async ({ page }) => {
      await page.goto("/classic.html");
      const small = await page.$$eval("#contact-form input, #contact-form textarea", (els) =>
        els.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id)
      );
      expect(small).toEqual([]);
    });
  });
});

test("case studies: every picture is sharp enough for its place and keeps its shape", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const name of ["index", "ai", "bizik", "games", "greece", "imdb", "storm"]) {
    await page.goto(`/cases/${name}.html`);
    const bad = await page.locator("main img").evaluateAll((imgs) =>
      Promise.all(imgs.map(async (img) => {
        const file = new Image();
        img.loading = "eager";
        await img.decode();
        file.src = img.currentSrc;
        await file.decode();
        const shape = file.naturalWidth / file.naturalHeight / (img.getAttribute("width") / img.getAttribute("height"));
        const ok = file.naturalWidth >= img.clientWidth && Math.abs(shape - 1) < 0.02;
        return ok ? "" : `${img.getAttribute("src")} file ${file.naturalWidth}x${file.naturalHeight}, shown ${img.clientWidth} wide`;
      }))
    );
    expect(bad.filter(Boolean), name).toEqual([]);
  }
});
