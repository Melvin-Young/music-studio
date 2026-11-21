import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { BACKINGS } from "../src/audio/backings/catalog.ts";
import { barSeconds } from "../src/audio/backings/render.ts";
import { decodeWav, encodeWav } from "../src/audio/wav.ts";

const SHOTS_DIR = process.env.DARTFISH_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS_DIR) await page.screenshot({ path: `${SHOTS_DIR}/${name}.png` });
}

/** Two seconds of a 440 Hz tone at 44.1 kHz, as a phone might export a voice memo. */
function toneWav(): Buffer {
  const sampleRate = 44_100;
  const samples = new Float32Array(sampleRate * 2);
  for (let i = 0; i < samples.length; i++)
    samples[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
  return Buffer.from(encodeWav({ sampleRate, channels: [samples] }, { bitDepth: 16 }));
}

const sheet = (page: Page) => page.getByRole("list", { name: "Lyrics" });
const line = (page: Page, n: number) =>
  sheet(page)
    .locator(":scope > li")
    .nth(n - 1);

test("a song survives a full writing session and a reload", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");

  await page.getByRole("button", { name: "Your songs" }).click();
  await page.getByRole("button", { name: "New song" }).click();
  await expect(page.getByRole("button", { name: /Song title: Untitled song/ })).toBeVisible();

  await page.getByRole("button", { name: "Write a line…" }).click();
  const lyrics = [
    "The city lights are calling me",
    "I drive until the morning",
    "Your name is on the radio",
    "And every song is free",
  ];
  for (const [i, text] of lyrics.entries()) {
    await page.getByRole("textbox", { name: `Line ${i + 1}` }).pressSequentially(text);
    if (i < lyrics.length - 1) await page.keyboard.press("Enter");
  }
  await page.getByRole("button", { name: "Lock line 2" }).click();
  await expect(page.getByRole("button", { name: "Lock line 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await shot(page, "lyrics");

  await line(page, 1).getByRole("button", { name: "city", exact: true }).click();
  const assist = page.getByRole("region", { name: "Assist for city" });
  await expect(assist.getByText(/syllables/)).toBeVisible({ timeout: 20_000 });
  const rhyme = assist.locator(".chip").first();
  const rhymeWord = (await rhyme.textContent()) ?? "";
  await rhyme.click();
  await shot(page, "assist");
  await assist.getByRole("heading", { name: "Ways to sing it" }).scrollIntoViewIfNeeded();
  await expect(assist.getByRole("img", { name: /delivery over/ }).first()).toBeVisible();
  await shot(page, "assist-deliveries");
  await assist.getByRole("button", { name: `Replace city with ${rhymeWord}` }).click();
  await expect(line(page, 1)).toContainText(`The ${rhymeWord} lights`);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(line(page, 1)).toContainText("The city lights are calling me");

  await page.getByRole("button", { name: "Record", exact: true }).first().click();
  await expect(page.getByRole("button", { name: /Stop \d:\d\d/ })).toBeVisible();
  await page.waitForTimeout(3_000);
  await page.getByRole("button", { name: /Stop \d:\d\d/ }).click();
  await expect(page.getByText(/^Voice memo/)).toBeVisible({ timeout: 10_000 });

  await page
    .getByLabel("Import audio file")
    .setInputFiles({ name: "hum.wav", mimeType: "audio/wav", buffer: toneWav() });
  await expect(page.getByText("hum.wav", { exact: true })).toBeVisible();
  await shot(page, "sources");

  const backing = BACKINGS[0];
  if (!backing) throw new Error("empty backing catalog");
  await page.getByRole("tab", { name: "Sounds" }).click();
  await page.getByRole("button", { name: `Use this backing: ${backing.title}` }).click();
  await expect(page.getByText("In use")).toBeVisible();
  await page.getByRole("button", { name: `Audition ${backing.title}`, exact: false }).click();
  await expect(page.getByText(`Audition: ${backing.title}`)).toBeVisible();
  await shot(page, "sounds");
  await page.getByRole("button", { name: "Stop", exact: true }).click();

  await page.getByRole("tab", { name: "Sources" }).click();
  const hum = page.locator(".card").filter({ hasText: "hum.wav" });
  await hum.getByRole("button", { name: "Keep this performance" }).click();
  const take = page.getByRole("region", { name: "Take: hum.wav" });
  await expect(take).toContainText("1.1");
  await take.getByRole("button", { name: "+1 beat" }).click();
  await take.getByRole("button", { name: "+1/16" }).click();
  await expect(take.locator(".position")).toContainText("1.2.2");
  await shot(page, "mix");

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export WAV" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("Untitled song.wav");
  const wav = decodeWav(new Uint8Array(await readFile((await download.path()) ?? "")));
  const seconds = (wav.channels[0]?.length ?? 0) / wav.sampleRate;
  expect(wav.sampleRate).toBe(44_100);
  expect(Math.abs(seconds - backing.bars * barSeconds(backing)) / seconds).toBeLessThan(0.01);
  expect(wav.channels[0]?.some((s) => Math.abs(s) > 0.01)).toBe(true);
  await expect(page.getByText(/Exported \d+:\d\d of audio/)).toBeVisible();

  await page.getByRole("tab", { name: "Sing" }).click();
  await page.getByRole("button", { name: "Generate a sung demo from these lyrics" }).click();
  await expect(
    page.getByText("Song generation isn't connected yet. Your lyrics and mix are unaffected."),
  ).toBeVisible();
  await shot(page, "sing-failed");

  await page.getByRole("tab", { name: "Mix" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.reload();

  await expect(page.getByRole("tab", { name: "Mix" })).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("region", { name: "Take: hum.wav" }).locator(".position"),
  ).toContainText("1.2.2");
  await expect(page.getByText(backing.title).first()).toBeVisible();
  await page.getByRole("tab", { name: "Lyrics" }).click();
  for (const [i, text] of lyrics.entries()) await expect(line(page, i + 1)).toContainText(text);
  await expect(page.getByRole("button", { name: "Lock line 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("tab", { name: "Sources" }).click();
  await expect(page.locator(".card")).toHaveCount(2);
  await page.getByRole("tab", { name: "Sing" }).click();
  await expect(page.getByText("Didn't finish")).toBeVisible();
  expect(errors).toEqual([]);
});
