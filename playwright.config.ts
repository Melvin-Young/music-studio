import { defineConfig, devices } from "@playwright/test";

const appUrl = "http://localhost:5173";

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
  // `convex dev --start` launches vite only after the first function push, so the app URL
  // answering means both the frontend and the pushed Convex functions are ready.
  webServer: {
    command: "pnpm convex:dev --start vite",
    url: appUrl,
    gracefulShutdown: { signal: "SIGINT", timeout: 5_000 },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
