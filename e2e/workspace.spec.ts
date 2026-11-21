import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { BACKINGS } from "../src/audio/backings/catalog.ts";
import { BACKING_SAMPLE_RATE, barSeconds, renderBacking } from "../src/audio/backings/render.ts";
import type { BackingSpec } from "../src/audio/backings/spec.ts";
import { mixdown } from "../src/audio/mixdown.ts";
import { peakAbs } from "../src/audio/pcm.ts";
import { decodeWav } from "../src/audio/wav.ts";
import { db, dbToGain } from "../src/domain/ids.ts";
import { openInNewBrowser, saved, shot, startSong, TONE, toneWav } from "./support.ts";

function raise(message: string): never {
  throw new Error(message);
}

const backing: BackingSpec = BACKINGS[0] ?? raise("empty backing catalog");

const LYRICS = [
  "The city lights are calling me",
  "I don't sleep until the morning",
  "Mi corazón is on the radio",
  "And every song is free",
];
const TAKE_GAIN_DB = db(-6);
const TAKE_START_SECONDS = (2 * 60) / backing.bpm;
const DIRECTION = "melodic dubstep, female vocal";
const UNCONFIGURED = "Song generation isn't connected yet. Your lyrics and mix are unaffected.";

const sheet = (page: Page) => page.getByRole("list", { name: "Lyrics" });
const line = (page: Page, n: number) =>
  sheet(page)
    .locator(":scope > li")
    .nth(n - 1);

/** The innermost element under `scope` that contains every one of `parts` (page-rooted locators). */
const around = (scope: Page | Locator, ...parts: Locator[]) =>
  parts.reduce((all, part) => all.filter({ has: part }), scope.locator("div, section")).last();

/** Amplitude of the `hz` component of `signal[from, to)`: correlation with a quadrature pair. */
function toneAmplitude(signal: Float32Array, hz: number, from: number, to: number): number {
  let re = 0;
  let im = 0;
  for (let n = from; n < to; n++) {
    const phase = (2 * Math.PI * hz * n) / BACKING_SAMPLE_RATE;
    const s = signal[n] ?? 0;
    re += s * Math.cos(phase);
    im += s * Math.sin(phase);
  }
  return (2 / (to - from)) * Math.hypot(re, im);
}

let backingOnly: Float32Array | undefined;

/**
 * Backings render deterministically, so the test renders the same backing through the same
 * mixdown without the take. Subtracting it from the export leaves only what the take added,
 * which keeps the backing's own 440 Hz notes (it plays A4) out of the measurement. The tone
 * is then measured by correlation in 50 ms windows on both sides of where the take should
 * start and end: a take a sixteenth early or late lands on the wrong side of a boundary.
 */
async function expectExportedMix(download: { path(): Promise<string> }) {
  const bytes = new Uint8Array(await readFile(await download.path()));
  expect(new TextDecoder().decode(bytes.subarray(0, 4)), "RIFF header").toBe("RIFF");
  expect(new TextDecoder().decode(bytes.subarray(8, 12)), "WAVE format").toBe("WAVE");
  const wav = decodeWav(bytes);
  const left = wav.channels[0] ?? new Float32Array();
  expect(wav.sampleRate).toBe(44_100);
  const seconds = left.length / wav.sampleRate;
  const backingSeconds = backing.bars * barSeconds(backing);
  expect(Math.abs(seconds - backingSeconds) / backingSeconds).toBeLessThan(0.01);
  expect(peakAbs(wav), "non-silent").toBeGreaterThan(0.01);

  backingOnly ??= mixdown({
    backing: renderBacking(backing),
    backingSpec: backing,
    backingGainDb: db(0),
    takes: [],
    limiter: true,
    sampleRate: BACKING_SAMPLE_RATE,
  }).channels[0];
  if (!backingOnly) throw new Error("backing render has no channels");
  expect(left.length).toBe(backingOnly.length);
  const added = left.map((s, i) => s - (backingOnly?.[i] ?? 0));

  const expected = TONE.amplitude * dbToGain(TAKE_GAIN_DB);
  const start = Math.round(TAKE_START_SECONDS * BACKING_SAMPLE_RATE);
  const end = start + TONE.seconds * BACKING_SAMPLE_RATE;
  const edge = Math.round(0.05 * BACKING_SAMPLE_RATE);
  const tone = (from: number, to: number) => toneAmplitude(added, TONE.hz, from, to) / expected;
  expect(tone(start, end), "tone over the whole take, relative to its level").toBeCloseTo(1, 1);
  expect(tone(start - edge, start), "tone just before the take starts").toBeLessThan(0.05);
  expect(tone(start, start + edge), "tone just after the take starts").toBeGreaterThan(0.8);
  expect(tone(end - edge, end), "tone just before the take ends").toBeGreaterThan(0.8);
  expect(tone(end, end + edge), "tone just after the take ends").toBeLessThan(0.05);
}

async function exportWav(page: Page, title: string) {
  await page.getByRole("tab", { name: "Mix" }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export WAV" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`${title}.wav`);
  const file = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await expect(
    page.getByText(
      new RegExp(`^${file}\\.wav ready · \\d+:\\d\\d · [\\d.]+ (MB|kB) · download started$`),
    ),
  ).toBeVisible();
  const again = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download again" }).click();
  expect((await again).suggestedFilename()).toBe(`${title}.wav`);
  return download;
}

test("a song survives a full writing session and opens again from Convex", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const title = `Night drive ${Date.now()}`;
  await page.goto("/");
  await startSong(page, title);

  await page.getByRole("button", { name: "Write a line…" }).click();
  for (const [i, text] of LYRICS.entries()) {
    await page.getByRole("textbox", { name: `Line ${i + 1}` }).pressSequentially(text);
    if (i < LYRICS.length - 1) await page.keyboard.press("Enter");
  }
  await page.getByRole("button", { name: "Line 1 options" }).click();
  await page
    .getByRole("group", { name: "Line 1 options" })
    .getByRole("button", { name: "Edit" })
    .click();
  await expect(page.getByRole("textbox", { name: "Line 1" })).toBeFocused();
  await page.getByRole("button", { name: "Lock line 2" }).click();
  await expect(page.getByRole("button", { name: "Lock line 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Edit line 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit line 2" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Line 2" })).toHaveCount(0);
  await expect(saved(page)).toBeVisible();
  await expect(
    page.getByText("Tap a word for rhymes. Tap ⋯ to edit, lock, or move a line."),
  ).toBeVisible();
  await shot(page, "lyrics");

  await line(page, 1).getByRole("button", { name: "city", exact: true }).click();
  const assist = page.getByRole("region", { name: "Assist for city" });
  await expect(assist.getByText(/^Line: \d+ syllables$/)).toBeVisible({ timeout: 20_000 });
  await assist.getByRole("button", { name: "Rhythm" }).click();
  await expect(
    assist.getByRole("img", { name: /^Bar 1: The (on|after) \d, city (on|after) \d/ }).first(),
  ).toBeVisible();
  await shot(page, "assist-rhythm");
  await assist.getByRole("button", { name: "Rhymes" }).click();
  const perfect = around(assist, page.getByRole("heading", { name: "Perfect", exact: true }));
  const rhyme = perfect.getByRole("button").first();
  const rhymeWord = (await rhyme.textContent()) ?? "";
  await rhyme.click();
  await shot(page, "assist");
  await assist.getByRole("button", { name: `Replace city with ${rhymeWord}` }).click();
  await expect(line(page, 1)).toContainText(`The ${rhymeWord} lights`);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(line(page, 1)).toContainText(LYRICS[0] ?? "");

  await page.getByRole("button", { name: "Record", exact: true }).first().click();
  await expect(page.getByRole("button", { name: /Stop \d:\d\d/ })).toBeVisible();
  await page.waitForTimeout(3_000);
  await page.getByRole("button", { name: /Stop \d:\d\d/ }).click();
  await expect(page.getByText(/^Voice memo/)).toBeVisible({ timeout: 10_000 });

  await page
    .getByLabel("Import audio file")
    .setInputFiles({ name: "take.wav", mimeType: "audio/wav", buffer: toneWav() });
  await expect(page.getByText("take.wav", { exact: true })).toBeVisible();
  await shot(page, "sources");

  await page.getByRole("tab", { name: "Sounds" }).click();
  const audition = page.getByRole("button", { name: `Audition ${backing.title}`, exact: false });
  await audition.click();
  await expect(audition).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(`Audition: ${backing.title}`)).toBeVisible();
  await page.getByRole("button", { name: `Use backing: ${backing.title}` }).click();
  await expect(page.getByText("In use")).toBeVisible();
  await shot(page, "sounds");
  await page.getByRole("button", { name: "Stop", exact: true }).click();

  await page.getByRole("tab", { name: "Sources" }).click();
  await around(
    page,
    page.getByRole("button", { name: "Play take.wav" }),
    page.getByRole("button", { name: "Add to mix" }),
  )
    .getByRole("button", { name: "Add to mix" })
    .click();
  const take = page.getByRole("region", { name: "Take: take.wav" });
  await expect(take).toContainText("Just added");
  await expect(take).toContainText("1.1");
  await take.getByRole("button", { name: "+1 beat" }).click();
  await take.getByRole("button", { name: "+1 beat" }).click();
  await expect(take).toContainText("Starts at bar.beat 1.3");
  await take.getByRole("slider", { name: "take.wav level" }).fill(String(TAKE_GAIN_DB));
  await expect(take).toContainText("-6 dB");
  await shot(page, "mix");

  await expectExportedMix(await exportWav(page, title));

  await page.getByRole("tab", { name: "Sing" }).click();
  await expect(
    page.getByText("Song generation isn't connected yet. You can still record your own vocal."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Record your own vocal" })).toBeVisible();
  await page.getByLabel("Direction: genre, mood, voice").fill(DIRECTION);
  await page.getByRole("button", { name: "Generate a sung demo from these lyrics" }).click();
  const job = page.getByRole("region", { name: "Demo request: Didn't finish" });
  await expect(job).toContainText(UNCONFIGURED, { timeout: 10_000 });
  await expect(job).toContainText("Current lyrics");
  await expect(job).toContainText(`Direction: ${DIRECTION}`);
  await shot(page, "sing-failed");

  await page.getByRole("tab", { name: "Mix" }).click();
  await expect(saved(page)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("tab", { name: "Mix" })).toHaveAttribute("aria-selected", "true");
  expect(errors).toEqual([]);

  const fresh = await openInNewBrowser(browser, title);
  fresh.on("pageerror", (error) => errors.push(error.message));
  await fresh.getByRole("tab", { name: "Lyrics" }).click();
  await expect(sheet(fresh).locator(":scope > li")).toHaveCount(LYRICS.length);
  for (const [i, text] of LYRICS.entries()) await expect(line(fresh, i + 1)).toContainText(text);
  await expect(fresh.getByRole("button", { name: "Lock line 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(fresh.getByRole("button", { name: "Edit line 2" })).toHaveCount(0);

  await fresh.getByRole("tab", { name: "Sounds" }).click();
  await expect(
    around(fresh, fresh.getByRole("button", { name: `Audition ${backing.title}`, exact: false })),
  ).toContainText("In use");

  await fresh.getByRole("tab", { name: "Sources" }).click();
  await expect(fresh.getByRole("button", { name: "Play take.wav" })).toBeVisible();
  await expect(fresh.getByRole("button", { name: /^Play Voice memo/ })).toBeVisible();

  await fresh.getByRole("tab", { name: "Mix" }).click();
  const restoredTake = fresh.getByRole("region", { name: "Take: take.wav" });
  await expect(restoredTake).toContainText("Starts at bar.beat 1.3");
  await expect(restoredTake).toContainText("-6 dB");
  await expectExportedMix(await exportWav(fresh, title));

  await fresh.getByRole("tab", { name: "Sing" }).click();
  const restoredJob = fresh.getByRole("region", { name: "Demo request: Didn't finish" });
  await expect(restoredJob).toContainText(UNCONFIGURED);
  await expect(restoredJob).toContainText("Current lyrics");
  await fresh.context().close();
  expect(errors).toEqual([]);
});

test("words used from a text note stay linked to the note after a reload", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await startSong(page, `Fog ${Date.now()}`);

  await page.getByRole("tab", { name: "Sources" }).click();
  await page
    .getByRole("textbox", { name: "Text note" })
    .fill("neon rain on the glass\nyour name in the fog");
  await page.getByRole("button", { name: "Add text note" }).click();
  const note = page
    .getByRole("region", { name: "Text note" })
    .filter({ hasText: "neon rain on the glass" });
  await note.getByRole("button", { name: "Use these words" }).click();

  await expect(page.getByRole("tab", { name: "Lyrics" })).toHaveAttribute("aria-selected", "true");
  await expect(line(page, 1)).toContainText("neon rain on the glass");
  await expect(line(page, 2)).toContainText("your name in the fog");
  await expect(page.getByRole("button", { name: "Where line 1 came from" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Where line 2 came from" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Where line 3 came from" })).toHaveCount(0);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(sheet(page).locator(":scope > li")).toHaveCount(1);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(line(page, 2)).toContainText("your name in the fog");

  await page.getByRole("button", { name: "Line 1 options" }).click();
  await page
    .getByRole("group", { name: "Line 1 options" })
    .getByRole("button", { name: "Edit" })
    .click();
  await page.getByRole("textbox", { name: "Line 1" }).pressSequentially(" again");
  await expect(saved(page)).toBeVisible();
  await page.reload();

  await expect(line(page, 1)).toContainText("neon rain on the glass again");
  await page.getByRole("button", { name: "Where line 1 came from" }).click();
  const origin = page.getByRole("region", { name: "Origin of line 1" });
  await expect(origin).toContainText('From text "neon rain on the glass"');
  await shot(page, "origin-marker");

  await origin.getByRole("button", { name: "Show source" }).click();
  await expect(page.getByRole("tab", { name: "Sources" })).toHaveAttribute("aria-selected", "true");
  await expect(note).toHaveAttribute("data-shown", "true");
  await expect(note).toContainText("From your lyrics");
  await shot(page, "show-source");
  expect(errors).toEqual([]);
});

test("switching songs stops the playing mix instead of starting the next song's", async ({
  page,
}) => {
  await page.goto("/");
  await startSong(page, `Loud ${Date.now()}`);
  await page.getByRole("tab", { name: "Sounds" }).click();
  await page.getByRole("button", { name: `Use backing: ${backing.title}` }).click();
  await page.getByRole("tab", { name: "Mix" }).click();
  await page.getByRole("button", { name: "Play mix" }).first().click();
  const stopButton = page.getByRole("navigation", { name: "Workspace" }).getByRole("button", {
    name: "Stop",
    exact: true,
  });
  await expect(stopButton).toBeVisible();

  await startSong(page, `Quiet ${Date.now()}`);
  await expect(stopButton).toBeHidden();
  await page.waitForTimeout(500);
  await expect(stopButton).toBeHidden();
});
