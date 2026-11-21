import { expect, test } from "@playwright/test";
import { shot, startSong, toneWav } from "./support.ts";

const TAILNET_URL = new URL("https://<your-machine>.<your-tailnet>.ts.net:8443");

test.use({ baseURL: TAILNET_URL.origin });

test("a phone on the tailnet records, syncs, and uploads over HTTPS", async ({ page }) => {
  const reachable = await fetch(TAILNET_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!reachable, `${TAILNET_URL.origin} is not served; see docs/phone.md`);

  // This browser runs on the backend's own machine, where 127.0.0.1:3210 would also answer, so
  // the test proves the phone path by checking that every request stayed on the page origin.
  const origins = new Set<string>();
  page.on("request", (request) => origins.add(new URL(request.url()).origin));
  page.on("websocket", (socket) => {
    const url = new URL(socket.url());
    url.protocol = url.protocol === "wss:" ? "https:" : "http:";
    origins.add(url.origin);
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  expect(await page.evaluate("window.isSecureContext")).toBe(true);
  await startSong(page, `Tailnet ${Date.now()}`);

  await page.getByRole("button", { name: "Record", exact: true }).first().click();
  await expect(page.getByRole("button", { name: /Stop \d:\d\d/ })).toBeVisible();
  await page.waitForTimeout(2_000);
  await page.getByRole("button", { name: /Stop \d:\d\d/ }).click();

  await page.getByRole("tab", { name: "Sources" }).click();
  await expect(page.getByText(/^Voice memo/)).toBeVisible({ timeout: 10_000 });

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

  expect([...origins]).toEqual([TAILNET_URL.origin]);
  expect(errors).toEqual([]);
});
