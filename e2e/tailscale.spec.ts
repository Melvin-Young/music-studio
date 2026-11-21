import { lookup } from "node:dns/promises";
import { expect, test } from "@playwright/test";
import { shot, startSong, toneWav } from "./support.ts";

const TAILNET_URL = new URL("http://<your-machine>.<your-tailnet>.ts.net:5173");
const BACKEND_PORT = "3210";

test.use({ baseURL: TAILNET_URL.origin });

test("a phone on the tailnet syncs and uploads through Convex", async ({ page }) => {
  const resolves = await lookup(TAILNET_URL.hostname).then(
    () => true,
    () => false,
  );
  test.skip(!resolves, `${TAILNET_URL.hostname} does not resolve from this machine`);

  // This browser runs on the backend's own machine, where 127.0.0.1 would also answer, so the
  // test proves the phone path by checking which host every backend request went to.
  const backendHosts = new Set<string>();
  const noteBackend = (url: string) => {
    const parsed = new URL(url);
    if (parsed.port === BACKEND_PORT) backendHosts.add(parsed.hostname);
  };
  page.on("request", (request) => noteBackend(request.url()));
  page.on("websocket", (socket) => noteBackend(socket.url()));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await startSong(page, `Tailnet ${Date.now()}`);

  await page.getByRole("tab", { name: "Sources" }).click();
  const uploaded = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && response.url().includes("/api/storage/upload"),
  );
  await page
    .getByLabel("Import audio file")
    .setInputFiles({ name: "take.wav", mimeType: "audio/wav", buffer: toneWav() });
  expect((await uploaded).status()).toBe(200);
  await expect(page.getByText("take.wav", { exact: true })).toBeVisible();

  const fetched = page.waitForResponse(
    (response) => response.request().method() === "GET" && response.url().includes("/api/storage/"),
  );
  await page.getByRole("button", { name: "Play take.wav" }).click();
  expect((await fetched).status()).toBe(200);
  await expect(page.getByRole("button", { name: "Stop take.wav" })).toBeVisible();
  await shot(page, "tailscale-sources");

  expect([...backendHosts]).toEqual([TAILNET_URL.hostname]);
  expect(errors).toEqual([]);
});
