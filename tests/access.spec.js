const { AxeBuilder } = require("@axe-core/playwright");
const { test, expect } = require("./fixtures");

const PAGES = ["index", "classic", "cases/index", "cases/ai", "cases/greece", "cases/storm", "cases/bizik", "cases/imdb", "cases/games"];

for (const name of PAGES) {
  test(`${name}: no accessibility violations`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/${name}.html`);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);
  });
}

// WCAG contrast of white on the darkest-to-lightest thing that can sit behind it
const lum = ([r, g, b]) => [r, g, b].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const whiteOn = (rgb) => 1.05 / (lum(rgb) + 0.05);

test("ride: white text in the bars stays readable over bright snow", async ({ page }) => {
  await page.goto("/");
  for (const sel of [".topbar", ".meter", ".rail a.on span"]) {
    const [r, g, b, a = 1] = await page.locator(sel).evaluate((el) => getComputedStyle(el).backgroundColor.match(/[\d.]+/g).map(Number));
    const over = [r, g, b].map((v) => v * a + 250 * (1 - a));
    expect(whiteOn(over), sel).toBeGreaterThanOrEqual(4.5);
  }
});

test("case studies: white links at the top stay readable on the sky", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/cases/ai.html");
  await page.addStyleTag({ content: ".bar, main, footer { visibility: hidden }" });
  const png = (await page.screenshot({ clip: { x: 0, y: 45, width: 1, height: 1 } })).toString("base64");
  const px = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const g = new OffscreenCanvas(1, 1).getContext("2d");
    g.drawImage(img, 0, 0);
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, png);
  expect(whiteOn(px)).toBeGreaterThanOrEqual(4.5);
});

test("ride: the first Tab offers a way past the bar, straight to the projects", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveAttribute("href", "#greece");
  await expect(page.locator(":focus")).toBeInViewport();
});

test.describe("classic site with a keyboard", () => {
  test("phone menu: hidden links are not focusable; the button opens it and Escape closes it", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/classic.html");
    await expect(page.locator("#navbar a").first()).toBeHidden();
    const toggle = page.getByRole("button", { name: "Menu" });
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#navbar a").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#navbar a").first()).toBeHidden();
  });

  test("project filter works from the keyboard and says which one is on", async ({ page }) => {
    await page.goto("/classic.html");
    const web = page.getByRole("button", { name: "Web", exact: true });
    await web.focus();
    await page.keyboard.press("Enter");
    await expect(web).toHaveAttribute("aria-pressed", "true");
    const shown = () => page.$$eval(".portfolio-item", (items) => items.filter((i) => getComputedStyle(i).display !== "none").length);
    await expect.poll(shown).toBeLessThan(9);
  });

  test("a menu link moves the keyboard position to its section", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/classic.html");
    await page.locator('#navbar a[href="#contact"]').focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement.closest("#contact"))).toBe(true);
  });
});
