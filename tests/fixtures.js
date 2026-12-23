const base = require("@playwright/test");

// Every test runs offline: anything not served from localhost (CDNs such as three.js, fonts, analytics)
// is blocked, so a test never depends on a third-party service. Without three.js the page uses its
// no-WebGL path, which is exactly the part with the text, links and navigation.
const test = base.test.extend({
  page: async ({ page }, use) => {
    await page.route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.abort());
    await use(page);
  },
});

module.exports = { test, expect: base.expect };
