import { expect, test } from "@playwright/test";

test("workspace opens a song on a phone viewport", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Song title:/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Lyrics" })).toHaveAttribute("aria-selected", "true");
  expect(errors).toEqual([]);
});
