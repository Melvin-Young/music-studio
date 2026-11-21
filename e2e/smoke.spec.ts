import { expect, test } from "@playwright/test";
import { openInNewBrowser, startSong } from "./support.ts";

test("a song started on one phone opens on another through Convex", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "Lyrics" })).toHaveAttribute("aria-selected", "true");
  const title = `Smoke ${Date.now()}`;
  await startSong(page, title);

  const other = await openInNewBrowser(browser, title);
  await other.context().close();
  expect(errors).toEqual([]);
});
