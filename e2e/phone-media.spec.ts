import { expect, test } from "@playwright/test";
import { shot, startSong, toneWav } from "./support.ts";

test("a phone records, syncs, and uploads through the app origin", async ({ page, baseURL }) => {
  // Check that the phone never makes a direct request to the backend, including for media.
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
  await startSong(page, `Phone media ${Date.now()}`);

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
  await shot(page, "phone-media-sources");

  expect([...origins]).toEqual([baseURL]);
  expect(errors).toEqual([]);
});
