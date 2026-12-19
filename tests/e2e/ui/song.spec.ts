import { gotoAndWait } from "../helper";
import { getLocators, isMobile } from "./helper";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await gotoAndWait(page, "/song/");
});

test("ダウンロードボタン", async ({ page }) => {
  const { header, modal } = getLocators(page);

  await test.step("ファーストビューのダウンロードボタンでモーダルが表示される", async () => {
    const downloadButton = page.getByTestId("first-view").getByRole("button", {
      name: "ダウンロード",
    });
    await downloadButton.scrollIntoViewIfNeeded();
    await downloadButton.click();
    await expect(modal).toContainText("VOICEVOX ダウンロード");
  });

  await test.step("モーダルを閉じれる", async () => {
    await page.getByRole("button", { name: "閉じる" }).click();
  });

  await test.step("ヘッダーのダウンロードボタンでモーダルが表示される", async () => {
    if (isMobile(page)) await header.getByLabel("メニュー").click();
    const headerDownloadButton = header.getByRole("button", {
      name: "ダウンロード",
    });
    await headerDownloadButton.click();
    await expect(modal).toContainText("VOICEVOX ダウンロード");
  });
});

test("ソングとハミングのサンプルを個別に選択できる", async ({ page }) => {
  const song = page
    .getByRole("region", { name: "ソング", exact: true })
    .getByRole("article", { name: "波音リツ" });
  const songSample = song.getByRole("button", { name: /サンプルを選択/ });

  await test.step("ソングのサンプルを変更できる", async () => {
    await song.scrollIntoViewIfNeeded();
    await expect(
      song.getByRole("button", { name: /サンプル01を再生$/ }),
    ).toBeEnabled();

    await songSample.press("Enter");
    await page.getByRole("menuitemradio", { name: "サンプル02" }).click();
    await expect(songSample).toContainText("サンプル02");
  });

  await test.step("ハミングのスタイルを変えるとサンプル01に戻り、ソングの選択は変わらない", async () => {
    const humming = page
      .getByRole("region", { name: "ハミング", exact: true })
      .getByRole("article", { name: "波音リツ" });
    await humming.scrollIntoViewIfNeeded();
    await expect(
      humming.getByRole("button", { name: /ノーマルのサンプル01を再生$/ }),
    ).toBeEnabled();

    await humming
      .getByRole("button", { name: "次のサンプル音声へ" })
      .press("Enter");
    await expect(
      humming.getByRole("button", { name: /ノーマルのサンプル02を再生$/ }),
    ).toBeEnabled();

    await humming
      .getByRole("button", { name: /スタイルを選択/ })
      .press("Enter");
    await page.getByRole("menuitemradio", { name: "クイーン" }).click();
    await expect(
      humming.getByRole("button", { name: /クイーンのサンプル01を再生$/ }),
    ).toBeEnabled();
    await expect(songSample).toContainText("サンプル02");
  });
});
