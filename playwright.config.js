const { defineConfig } = require("@playwright/test");

// Static site: serve the folder locally, no network and no database needed.
module.exports = defineConfig({
  testDir: "tests",
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { actionTimeout: 10_000, baseURL: "http://127.0.0.1:4173", trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: {
    command: "npx http-server . -p 4173 -a 127.0.0.1 -c-1 --silent",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
  },
});
