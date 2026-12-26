import { gotoAndWait } from "../helper";
import { takeScreenshots } from "./helper";
import { test } from "@playwright/test";

test.describe("screenshots", () => {
  test("talk", async ({ page }) => {
    await gotoAndWait(page, "/");

    // <video> の controls が差異になってしまうので削除する
    await page.evaluate(() => {
      document.querySelectorAll("video").forEach((video) => {
        video.removeAttribute("controls");
      });
    });

    await takeScreenshots(page);
  });

  test("song", async ({ page }) => {
    await gotoAndWait(page, "/song/");
    await takeScreenshots(page);
  });

  test("dormitory", async ({ page }) => {
    await gotoAndWait(page, "/dormitory/");
    await takeScreenshots(page, { fromBottom: true });
  });

  test("dormitory call_names", async ({ page }) => {
    await gotoAndWait(page, "/dormitory/call_names/");
    await takeScreenshots(page);
  });

  test("nemo", async ({ page }) => {
    await gotoAndWait(page, "/nemo/");
    await takeScreenshots(page);
  });

  test("nemo term", async ({ page }) => {
    await gotoAndWait(page, "/nemo/term/");
    await takeScreenshots(page);
  });

  test("how_to_use", async ({ page }) => {
    await gotoAndWait(page, "/how_to_use/");
    await takeScreenshots(page);
  });

  test("term", async ({ page }) => {
    await gotoAndWait(page, "/term/");
    await takeScreenshots(page);
  });

  test("qa", async ({ page }) => {
    await gotoAndWait(page, "/qa/");
    await takeScreenshots(page);
  });

  test("update_history", async ({ page }) => {
    await gotoAndWait(page, "/update_history/");
    await takeScreenshots(page, { fromBottom: true });
  });

  test("voice_library_inquiry", async ({ page }) => {
    await gotoAndWait(page, "/voice_library_inquiry/");
    await takeScreenshots(page);
  });
});
