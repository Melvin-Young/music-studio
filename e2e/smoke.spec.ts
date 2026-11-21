import { expect, test } from "@playwright/test";

test("app shell renders on a phone viewport and connects to Convex", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Creativity Biome" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Connected");
  expect(errors).toEqual([]);
});
