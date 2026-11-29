import { expect, test } from "@playwright/test";
import { startSong } from "./support";

test("a vibe proposal can be retried on the keyless deployment and direction survives a tab switch", async ({
  page,
}) => {
  await page.goto("/");
  await startSong(page, "Sing keyless draft");
  await page.getByRole("tab", { name: "Sing" }).click();
  await page.getByLabel("Start from a vibe").fill("Low clouds, rising chorus");
  const bass = page.getByRole("button", { name: "Melodic bass", exact: true });
  await bass.click();
  await page.getByRole("button", { name: "Propose lyrics" }).click();
  await expect(page.getByRole("alert")).toContainText("lyric writer is disconnected");
  await expect(page.getByRole("button", { name: "Propose lyrics" })).toBeEnabled();
  await page.getByRole("tab", { name: "Lyrics" }).click();
  await page.getByRole("tab", { name: "Sing" }).click();
  await expect(bass).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Start from a vibe")).toHaveValue("Low clouds, rising chorus");
});
