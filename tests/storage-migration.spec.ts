/**
 * tests/storage-migration.spec.ts
 * ---------------------------------------------------------------------------
 * Guards the two data-loss paths around lib/persist.ts's `__v1` key suffix:
 *
 *   1. Users whose bookmarks predate the suffix (bare `sgs-reader-bookmarks`)
 *      must still see them — persist.ts falls back to the bare key.
 *   2. Restoring a full backup must put reminder prefs back under the bare
 *      `sgs-reader-notif-prefs` key that lib/notifications.ts actually reads.
 *
 *   3. A write still inside the 500 ms debounce is flushed on `pagehide`
 *      (and idle slices are NOT rewritten — that clobbered restores).
 *
 * 1 and 2 are offline-safe; 3 skips when BaniDB can't serve Ang 1.
 */

import { test, expect } from "@playwright/test";

const SNIPPET = "ਮਾਈਗ੍ਰੇਸ਼ਨ ਟੈਸਟ";
const bookmark = { verseId: "mig-1", angNumber: 7, gurmukhiSnippet: SNIPPET, savedAt: 1 };

test("pre-__v1 bookmarks still show up", async ({ page }) => {
  await page.goto("/bookmarks");
  await page.evaluate((b) => {
    localStorage.clear();
    localStorage.setItem("sgs-reader-bookmarks", JSON.stringify([b]));
  }, bookmark);
  await page.reload();
  await expect(page.getByText(SNIPPET).first()).toBeVisible();
});

test("a bookmark saved right before reload survives the pagehide flush", async ({ page }) => {
  await page.goto("/ang/1");
  await page.evaluate(() => localStorage.clear());
  const save = page.getByRole("button", { name: "Save bookmark" }).first();
  // Network-tolerant: no BaniDB → no verses → nothing to bookmark.
  const live = await save.isVisible({ timeout: 30_000 }).catch(() => false);
  test.skip(!live, "Ang 1 did not load from BaniDB");
  await save.click();
  await page.reload(); // well inside the 500 ms debounce
  const stored = await page.evaluate(() => localStorage.getItem("sgs-reader-bookmarks__v1"));
  expect(stored ?? "").toContain('"angNumber":1');
});

test("restore writes reminder prefs where notifications.ts reads them", async ({ page }) => {
  await page.goto("/bookmarks");
  await page.evaluate(() => localStorage.clear());
  const notifs = { enabled: true, hour: 4, minute: 30 };
  const backup = {
    app: "sggs-reader",
    version: 1,
    exportedAt: new Date().toISOString(),
    data: { "sgs-reader-bookmarks": [bookmark], "sgs-reader-notif-prefs": notifs },
  };
  await page
    .locator('button[aria-label="Restore full backup"] + input[type="file"]')
    .setInputFiles({
      name: "backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(backup)),
    });
  await expect(page.getByText(SNIPPET).first()).toBeVisible({ timeout: 10_000 });
  const stored = await page.evaluate(() => localStorage.getItem("sgs-reader-notif-prefs"));
  expect(JSON.parse(stored ?? "null")).toEqual(notifs);
});
