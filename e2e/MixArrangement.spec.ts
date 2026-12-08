import { mkdir, readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { BACKINGS } from "../src/audio/backings/catalog.ts";
import { decodeWav, encodeWav } from "../src/audio/wav.ts";
import { startSong } from "./support.ts";

test("moves a real waveform, punches a separate take and shares the processed solo", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/");
  await startSong(page, "Midnight signal");
  const backing = BACKINGS[0];
  if (!backing) throw new Error("Missing catalog backing");
  await page.getByRole("tab", { name: "Sounds" }).click();
  await page.getByRole("button", { name: `Use backing: ${backing.title}` }).click();
  await page.getByRole("tab", { name: "Sources" }).click();
  const rate = 44100;
  const samples = Float32Array.from(
    { length: 2 * rate },
    (_, i) => 0.4 * Math.sin(i * 0.05) * Math.sin((i / rate) * 7) ** 2 * Math.min(1, i / 2000),
  );
  const wav = encodeWav({ sampleRate: rate, channels: [samples] }, { bitDepth: 16 });
  await page
    .getByLabel("Import audio file")
    .setInputFiles({ name: "First vocal.wav", mimeType: "audio/wav", buffer: Buffer.from(wav) });
  await page.getByRole("button", { name: "Add to mix" }).click();
  const take = page.getByRole("region", { name: "Take: First vocal.wav" });
  const clip = page.getByRole("button", { name: "Move First vocal.wav" });
  await expect(clip.locator("path")).toHaveCount(1);
  await expect(page.locator('[data-type="backing"] .mix-wave')).toBeVisible({ timeout: 20000 });
  await clip.scrollIntoViewIfNeeded();
  const box = await clip.boundingBox();
  if (!box) throw new Error("Missing vocal waveform");
  await page.mouse.move(box.x + 12, box.y + 14);
  await page.mouse.down();
  await page.mouse.move(box.x + 35, box.y + 14, { steps: 4 });
  await page.mouse.up();
  await expect(take).toContainText("Starts at bar.beat 1.1.3");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Zoom out" }).click();
  await page.getByRole("slider", { name: "Timeline playhead" }).fill("1920");
  await page.getByRole("button", { name: "Arm punch-in" }).click();
  await expect(page.getByText(/Wear headphones/)).toBeVisible();
  await page.getByRole("button", { name: "Record at playhead" }).click();
  await expect(page.getByText(/Count in ·/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop punch-in" })).toBeVisible();
  await page.waitForTimeout(1100);
  await page.getByRole("button", { name: "Stop punch-in" }).click();
  const punch = page.getByRole("region", { name: /^Take: Punch-in/ });
  await expect(punch).toContainText("Starts at bar.beat 1.3");
  const shots = process.env.MIX_SHOTS;
  if (shots) {
    await mkdir(shots, { recursive: true });
    await page.getByRole("heading", { name: "Arrangement" }).scrollIntoViewIfNeeded();
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: `${shots}/arrangement-${colorScheme}.png`, scale: "css" });
    }
  }
  await take.getByText("Trim recording").click();
  await take.getByRole("slider", { name: "First vocal.wav trim start" }).fill(String(rate / 2));
  await take.getByRole("slider", { name: "First vocal.wav trim end" }).fill(String(rate));
  await take.getByRole("button", { name: "Solo" }).click();
  await take.getByRole("button", { name: "Vocal chain off" }).click();
  await expect(take).toContainText("room reverb applied");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export WAV" }).click();
  const file = await pending;
  const result = decodeWav(new Uint8Array(await readFile(await file.path())));
  const seconds = (result.channels[0]?.length ?? 0) / result.sampleRate;
  expect(seconds).toBeCloseTo(30 / backing.bpm + 0.5 + 0.22, 2);
  expect(result.channels[0]?.some((sample) => Math.abs(sample) > 0.01)).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async ({ files }: { files?: { name: string }[] }) => {
        Reflect.set(navigator, "lastSharedFile", files?.[0]?.name);
      },
    });
  });
  await page.getByRole("button", { name: "Share WAV" }).click();
  expect(await page.evaluate(() => Reflect.get(navigator, "lastSharedFile"))).toBe(
    "Midnight signal.wav",
  );
  await page.evaluate(() =>
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false }),
  );
  const fallback = page.waitForEvent("download");
  await page.getByRole("button", { name: "Share WAV" }).click();
  expect((await fallback).suggestedFilename()).toBe("Midnight signal.wav");
  await page.reload();
  await expect(take.getByRole("button", { name: "Vocal chain on" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(punch).toContainText("Starts at bar.beat 1.3");
});
