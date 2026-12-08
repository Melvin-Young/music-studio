import { expect, test } from "@playwright/test";
import { saved, shot } from "./support.ts";

test.use({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 1, colorScheme: "dark" });

test("the lyric follows the mix and the writer can keep either rhyme presentation", async ({
  page,
}) => {
  test.setTimeout(75_000);
  await page.goto("/");
  const lyrics = page.getByRole("list", { name: "Lyrics" });
  const firstLine = lyrics.locator(":scope > li").first();
  const previousId = await firstLine.getAttribute("data-line-id");
  await page.getByRole("button", { name: "Your songs" }).click();
  await page.getByRole("button", { name: "New song" }).click();
  // The new project opens asynchronously; the previous one may also be untitled.
  await expect(firstLine).not.toHaveAttribute("data-line-id", previousId ?? "");
  await page.getByRole("button", { name: "Song title: Untitled song. Tap to rename" }).click();
  const title = page.getByRole("textbox", { name: "Song title" });
  await title.fill("Night drive");
  await title.press("Enter");
  const namedSong = page.getByRole("button", { name: "Song title: Night drive. Tap to rename" });
  const lines = [
    "The city lights are calling me",
    "I don't sleep until the morning",
    "Mi corazón is on the radio",
    "And every song is free",
  ] as const;
  await page.getByRole("button", { name: "Write a line…" }).click();
  for (const [index, text] of lines.entries()) {
    const field = page.getByRole("textbox", { name: `Line ${index + 1}` });
    await field.fill(text);
    if (index < lines.length - 1) await field.press("Enter");
  }
  await page.getByRole("button", { name: "Lock line 2" }).click();
  await page.getByRole("tab", { name: "Sounds" }).click();
  await page.getByRole("button", { name: "Use backing: Skyline Drop" }).click();
  await page.getByRole("tab", { name: "Lyrics" }).click();
  const city = page.getByRole("button", { name: "city", exact: true });
  const rail = page.getByRole("region", { name: "Assist for city" });
  const sheet = page.getByRole("dialog", { name: "Assist for city" });
  const current = page.getByRole("list", { name: "Lyrics" }).locator('li[aria-current="true"]');
  await city.click();
  await rail.getByRole("button", { name: "Close assist" }).click();
  await expect(current).toContainText(lines[0]);
  await expect(namedSong).toBeVisible();
  const focusText = current.locator(".line-text");
  const stage = page.locator(".workspace");
  const ink = () =>
    page.evaluate<string>('getComputedStyle(document.querySelector(".workspace")).color');
  await expect(focusText).toHaveCSS("color", await ink());
  await shot(page, "at-rest");
  await page.getByRole("button", { name: /^Play Mix/ }).click();
  await expect(current).toContainText(lines[1], { timeout: 30_000 });
  await expect(focusText).toHaveCSS("color", await ink());
  await shot(page, "playing");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(current).toContainText(lines[0]);

  await city.click();
  await expect(rail.getByRole("heading", { name: "Perfect" })).toBeVisible();
  await shot(page, "rhyme-inline");
  await rail.getByRole("button", { name: "Expand to full sheet" }).click();
  await expect(sheet).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await expect(sheet.getByRole("heading", { name: "Slant" })).toBeVisible();
  await shot(page, "rhyme-full");
  // Dismiss with a real pointer drag; reopening the word should retain full mode.
  const grip = await sheet.locator(".sheet-grip").boundingBox();
  if (!grip) throw new Error("Missing rhyme sheet handle");
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 240, { steps: 6 });
  await page.mouse.up();
  await expect(sheet).toHaveCount(0);

  await expect(saved(page)).toBeVisible();
  await page.reload();
  await city.click();
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Show inline rail" }).click();
  await expect(rail.getByRole("button", { name: "Expand to full sheet" })).toBeFocused();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await rail.getByRole("button", { name: "Expand to full sheet" }).click();
  await expect(sheet).toHaveCSS("transform", "none");
  // Freeze the actual opacity transition partway so the motion evidence is visible in a still.
  await page.clock.runFor(96);
  await expect(sheet).toHaveCSS("opacity", /^0\.\d*[1-9]\d*$/);
  await shot(page, "reduced-motion");
  await page.clock.resume();
  await expect(sheet).toHaveCSS("opacity", "1");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await expect(focusText).toHaveCSS("color", await ink());
  await shot(page, "light-mode");
  await page.emulateMedia({ contrast: "more" });
  await expect(stage).toHaveCSS("background-image", "none");
});
