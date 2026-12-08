import { expect, test } from "@playwright/test";
import { encodeWav } from "../src/audio/wav";
import { startSong, toneWav } from "./support";

test("a pending import leaves another recording, range handles and note capture usable", async ({
  page,
}) => {
  await page.goto("/");
  await startSong(page, `Sources ${Date.now()}`);
  await page.getByRole("tab", { name: "Sources" }).click();
  let release = () => {};
  const hold = new Promise<void>((r) => {
    release = r;
  });
  const large = Buffer.from(
    encodeWav({ sampleRate: 44100, channels: [new Float32Array(600000)] }, { bitDepth: 16 }),
  );
  await page.route("**/api/storage/upload**", async (route) => {
    if ((route.request().postDataBuffer()?.length ?? 0) >= large.length) await hold;
    await route.continue();
  });
  try {
    await page.getByLabel("Import audio file").setInputFiles([
      { name: "Long memo.wav", mimeType: "audio/wav", buffer: large },
      { name: "Short memo.wav", mimeType: "audio/wav", buffer: toneWav() },
    ]);
    await expect(page.getByRole("button", { name: "Play Short memo.wav" })).toBeVisible();
    await page.getByRole("textbox", { name: "Text note" }).fill("An image in the rain");
    await page.getByRole("button", { name: "Add text note" }).click();
    await expect(page.getByRole("region", { name: "Text note" })).toContainText(
      "An image in the rain",
    );
    await expect(page.getByRole("button", { name: "Retry transcription" })).toBeVisible();
    await page.getByRole("slider", { name: "Range start for Short memo.wav" }).press("ArrowRight");
    await expect(
      page.getByRole("slider", { name: "Range start for Short memo.wav" }),
    ).toHaveAttribute("aria-valuetext", "0:00.1");
    await page.getByRole("button", { name: "Play Short memo.wav" }).click();
    await expect(page.getByRole("button", { name: "Stop Short memo.wav" })).toBeVisible();
    await expect(page.getByText("Importing Long memo.wav…")).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByRole("button", { name: "Play Long memo.wav" })).toBeVisible();
});
