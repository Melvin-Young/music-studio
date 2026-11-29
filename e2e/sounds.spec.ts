import { expect, test } from "@playwright/test";
import { saved, shot, startSong } from "./support.ts";

test("find a backing, audition its sections and undo a saved choice", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await startSong(page, "Sounds catalog");
  await page.getByRole("tab", { name: "Sounds" }).click();
  const panel = page.getByRole("tabpanel", { name: "Sounds" });
  const cards = panel.getByRole("region");
  const skyline = panel.getByRole("region", { name: "Skyline Drop" });
  const ember = panel.getByRole("region", { name: "Ember Growl" });
  const audition = skyline.getByRole("button", { name: /^Audition Skyline Drop/ });
  const scrubber = skyline.getByRole("slider");
  const useSkyline = skyline.getByRole("button", { name: "Use backing: Skyline Drop" });
  await expect(cards).toHaveCount(6);
  await shot(page, "catalog-dark");

  const dubstep = panel.getByRole("button", { name: "Melodic dubstep", exact: true });
  const dreamy = panel.getByRole("button", { name: "Dreamy", exact: true });
  const description = panel.getByRole("searchbox", { name: "Describe a sound" });
  await dubstep.click();
  await expect(cards).toHaveCount(2);
  await dreamy.click();
  await expect(cards).toHaveCount(1);
  await description.fill("vinyl");
  await expect(panel.getByText("No backings match.", { exact: false })).toBeVisible();
  await dubstep.click();
  await expect(cards).toHaveCount(1);
  await expect(panel.getByRole("region", { name: "Rainy Window" })).toBeVisible();
  await description.fill("");
  await dreamy.click();

  await useSkyline.click();
  await expect(skyline.getByText("In use", { exact: true })).toBeVisible();
  await expect(saved(page)).toBeVisible();
  await page.getByRole("tab", { name: "Mix" }).click();
  const dock = page.getByRole("navigation", { name: "Workspace" });
  await dock.getByRole("button", { name: "Play Mix with Skyline Drop" }).click();
  await expect(dock.locator(".what")).toHaveText("Mix");
  await page.getByRole("tab", { name: "Sounds" }).click();

  await audition.click();
  await expect(scrubber).toHaveAttribute("aria-valuetext", "drop, bar 17");
  await expect(dock.getByText("Audition: Skyline Drop", { exact: true })).toBeVisible();
  await expect(skyline.getByText("Playing excerpt")).toBeVisible();
  await scrubber.press("ArrowLeft");
  await expect(scrubber).toHaveAttribute("aria-valuetext", "build, bar 9");
  await expect(skyline.getByText("Playing excerpt")).toBeVisible();
  await shot(page, "section-dark");

  const auditionEmber = ember.getByRole("button", { name: /^Audition Ember Growl/ });
  await auditionEmber.click();
  await expect(dock.getByText("Audition: Ember Growl", { exact: true })).toBeVisible();
  await expect(auditionEmber).toHaveAttribute("aria-pressed", "true");
  await expect(audition).toHaveAttribute("aria-pressed", "false");
  await dock.getByRole("button", { name: "Stop", exact: true }).click();

  await ember.getByRole("button", { name: "Use backing: Ember Growl" }).click();
  await expect(ember.getByText("In use", { exact: true })).toBeVisible();
  await description.fill("808");
  await panel.getByRole("button", { name: "Undo backing" }).click();
  await expect(saved(page)).toBeVisible();
  await page.reload();
  await expect(skyline.getByText("In use", { exact: true })).toBeVisible();

  await page.emulateMedia({ colorScheme: "light" });
  await shot(page, "catalog-light");
});
