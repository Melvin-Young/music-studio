import { expect, type Page, test, type WebSocketRoute } from "@playwright/test";
import { shot, startSong } from "./support.ts";

/** Routes Convex's sync socket so the test can take the server away and bring it back. */
async function controllableServer(page: Page) {
  let online = true;
  const live = new Set<WebSocketRoute>();
  await page.routeWebSocket(/\/api\/.*sync/, (ws) => {
    if (!online) {
      void ws.close();
      return;
    }
    ws.connectToServer();
    live.add(ws);
  });
  return {
    async drop() {
      online = false;
      await Promise.all([...live].map((ws) => ws.close()));
      live.clear();
    },
    restore() {
      online = true;
    },
  };
}

const songs = (page: Page) => page.getByRole("dialog", { name: "Your songs" });

test("Your songs says the server is unreachable instead of showing an empty list", async ({
  page,
}) => {
  const server = await controllableServer(page);
  await page.goto("/");
  const title = `Harbor ${Date.now()}`;
  await startSong(page, title);

  await server.drop();
  await page.getByRole("button", { name: "Your songs" }).click();
  await expect(
    songs(page)
      .getByRole("button", { name: title })
      .or(songs(page).getByText(/can't reach/i)),
  ).toBeVisible({ timeout: 3000 });
  await shot(page, "songs-unreachable");

  server.restore();
  await expect(songs(page).getByRole("button", { name: title })).toBeVisible({ timeout: 15_000 });
});

test("opening a song while the server is unreachable says so, then opens once it returns", async ({
  page,
}) => {
  const server = await controllableServer(page);
  await page.goto("/");
  const first = `Harbor ${Date.now()}`;
  await startSong(page, first);
  await startSong(page, `Lantern ${Date.now()}`);
  await page.getByRole("button", { name: "Your songs" }).click();
  await expect(songs(page).getByRole("button", { name: first })).toBeVisible();

  await server.drop();
  await songs(page).getByRole("button", { name: first }).click();

  // The tap must never look ignored: the screen says the song is opening and why it's waiting.
  const opening = page.getByRole("status").filter({ hasText: `Opening ${first}` });
  await expect(opening).toBeVisible({ timeout: 3000 });
  await expect(opening).toContainText(/can't reach/i, { timeout: 10_000 });
  await shot(page, "opening-unreachable");

  server.restore();
  await expect(
    page.getByRole("button", { name: `Song title: ${first}. Tap to rename` }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(opening).toBeHidden();
});
