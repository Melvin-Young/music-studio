import { defineConfig, devices } from "@playwright/test";

const appPort = 5174;
const appUrl = `http://127.0.0.1:${appPort}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: appUrl,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "phone",
      use: {
        ...devices["iPhone 14"],
        // iPhone device presets default to WebKit; this app is verified on Chromium with fake media.
        browserName: "chromium",
        defaultBrowserType: "chromium",
        permissions: ["microphone"],
        launchOptions: {
          args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
        },
      },
    },
  ],
  // The launcher checks the isolated deployment before opening the frontend port.
  webServer: {
    command: `node e2e/server.ts ${appPort}`,
    wait: { stdout: /^E2E frontend ready\.$/m },
    gracefulShutdown: { signal: "SIGINT", timeout: 5_000 },
    reuseExistingServer: false,
    stdout: "pipe",
    timeout: 120_000,
  },
});
