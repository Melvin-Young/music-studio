import { mkdir } from "node:fs/promises";
import { type Browser, devices, expect, type Page, test } from "@playwright/test";
import { encodeWav } from "../src/audio/wav.ts";

const SHOTS_DIR = process.env.DARTFISH_SHOTS;

/** Saves a screenshot under $DARTFISH_SHOTS when set. */
export async function shot(page: Page, name: string) {
  if (!SHOTS_DIR) return;
  await mkdir(SHOTS_DIR, { recursive: true });
  await page.screenshot({ path: `${SHOTS_DIR}/${name}.png` });
}

export const TONE = { hz: 440, seconds: 3, sampleRate: 44_100, amplitude: 10 ** (-12 / 20) };

/** A 3 s 440 Hz tone at -12 dBFS, mono 16-bit, as a phone might export a voice memo. */
export function toneWav(): Buffer {
  const { hz, seconds, sampleRate, amplitude } = TONE;
  const samples = new Float32Array(sampleRate * seconds);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = amplitude * Math.sin((2 * Math.PI * hz * i) / sampleRate);
  }
  return Buffer.from(encodeWav({ sampleRate, channels: [samples] }, { bitDepth: 16 }));
}

export const saved = (page: Page) => page.getByRole("status").filter({ hasText: /^Saved$/ });

const titleButton = (page: Page, title: string) =>
  page.getByRole("button", { name: `Song title: ${title}. Tap to rename` });

/** Starts a new song from the open workspace and names it `title`. */
export async function startSong(page: Page, title: string) {
  await page.getByRole("button", { name: "Your songs" }).click();
  await page.getByRole("button", { name: "New song" }).click();
  await titleButton(page, "Untitled song").click();
  await page.getByRole("textbox", { name: "Song title" }).fill(title);
  await page.keyboard.press("Enter");
  await expect(titleButton(page, title)).toBeVisible();
  await expect(saved(page)).toBeVisible();
}

/**
 * Opens the song in a second phone browser that shares nothing with the first, through the
 * song list, so everything it shows came from Convex.
 */
export async function openInNewBrowser(browser: Browser, title: string): Promise<Page> {
  const { defaultBrowserType: _webkit, ...phone } = devices["iPhone 14"];
  const context = await browser.newContext({ ...phone, baseURL: test.info().project.use.baseURL });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Song title:/ })).toBeVisible();
  await page.getByRole("button", { name: "Your songs" }).click();
  await page
    .getByRole("dialog", { name: "Your songs" })
    .getByRole("button", { name: title })
    .click();
  await expect(titleButton(page, title)).toBeVisible();
  return page;
}
