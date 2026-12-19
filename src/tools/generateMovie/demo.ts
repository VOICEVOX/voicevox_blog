import { type SpeechClip, phraseTimes, prepareSpeech } from "./audio";
import { editorUrl, engineUrl } from "./servers";
import { assertNonNullable } from "@/helper";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { type Locator, type Page, type Request, chromium } from "playwright";
import { expect } from "playwright/test";
import z from "zod";

export const movieSize = { width: 2048, height: 1280 };
export const fps = 30;
const viewport = { width: 1064, height: 665 };
const lines = [
  "ここに文章を入力します",
  "再生ボタンを押すと文章が読まれます",
  "読み方が変なときは、イントネーションを修正することもできます",
  "もっと細かく調整することもできます",
  "ぜひ、みなさんもダウンロードして、遊んでみてください",
];
const kobako = "ブイブイ・コバコ";
const metan = "四国めたん";
const cursorStart = { x: 360, y: 35 };
const cursorArrival = 120;
const synthesisPaths = new Set(["/synthesis", "/streaming_synthesis"]);

type Point = { x: number; y: number };
type Box = Point & { width: number; height: number };
export type PhraseBounds = { left: number; right: number };
type PhraseTimes = ReturnType<typeof phraseTimes>;
type Speech = { clip: SpeechClip; times: PhraseTimes };
type PlaybackPause = { pauseAfter: number };
type AccentSwitch = { switchToAccentOn: "downloadRo" };
type PlaybackPlan = PlaybackPause | AccentSwitch;
type ActivePlayback = PlaybackPause | (AccentSwitch & { tabPosition: Point });
type PlaybackEnding = PlaybackPause | { switchToAccentAt: number };
type Playback = {
  clip: SpeechClip;
  offsets: number[];
  phrases: PhraseBounds[];
  ending: PlaybackEnding;
};
type CursorMove = {
  from: Point;
  to: Point;
  startedAt: number;
  arrivedAt: number;
};
type RecordedActions = { playbacks: Playback[]; cursorMoves: CursorMove[] };
type RecordedFrame = { name: string; time: number };
type RecordingTime = { wallTime: number; elapsed: number };
export type ScreenCapture = {
  frames: string[];
  playbacks: Playback[];
  cursorMoves: {
    from: Point;
    to: Point;
    firstFrame: number;
    lastFrame: number;
  }[];
};

/** 撮り直しが必要な録画中のタイミング異常。 */
export class RecordingTimingError extends Error {}

declare global {
  interface Window {
    voicevoxDemoAudio: {
      capture: { mode: "idle" } | { mode: "collect"; chunks: AudioBuffer[] };
      playback: { phase: "waiting" } | { phase: "started"; time: number };
    };
  }
}

/** エディターで台本どおりの再生を撮影する。 */
export async function captureDemo(directory: string): Promise<ScreenCapture> {
  const scale = movieSize.width / viewport.width;
  const browser = await chromium.launch({
    args: [
      "--autoplay-policy=no-user-gesture-required",
      `--force-device-scale-factor=${scale}`,
    ],
  });
  try {
    const page = await browser.newPage({
      viewport,
      locale: "ja-JP",
      deviceScaleFactor: scale,
    });
    const demo = new Demo(page);
    page.on("pageerror", (error) => console.error("ブラウザー例外", error));
    page.on("requestfailed", (request) =>
      console.warn(
        "通信失敗",
        request.method(),
        new URL(request.url()).pathname,
        request.failure(),
      ),
    );

    await installAudioHook(page);
    await page.goto(editorUrl, { waitUntil: "domcontentloaded" });
    await demo.prepare();
    const rehearsal = await demo.rehearse();
    await demo.prepareRecording();
    return await recordScreen(demo, page, directory, rehearsal);
  } finally {
    await browser.close();
  }
}

async function installAudioHook(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const audio: Window["voicevoxDemoAudio"] = {
      capture: { mode: "idle" },
      playback: { phase: "waiting" },
    };
    window.voicevoxDemoAudio = audio;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (
      this: AudioBufferSourceNode,
      ...args: Parameters<typeof start>
    ): void {
      start.apply(this, args);
      if (audio.capture.mode === "collect") {
        if (this.buffer == null) {
          throw new Error("再生する音声バッファがありません");
        }
        audio.capture.chunks.push(this.buffer);
      }
      if (audio.playback.phase === "waiting") {
        audio.playback = {
          phase: "started",
          time:
            performance.now() +
            Math.max(0, (args[0] ?? 0) - this.context.currentTime) * 1000,
        };
      }
    };
  });
}

async function readAudio(page: Page): Promise<SpeechClip> {
  const packet = await page.evaluate(() => {
    const audio = window.voicevoxDemoAudio;
    if (audio.capture.mode !== "collect" || audio.capture.chunks.length === 0) {
      throw new Error("リハーサルで再生した音声バッファがありません");
    }
    const chunks = audio.capture.chunks;
    audio.capture = { mode: "idle" };

    const rate = chunks[0].sampleRate;
    const pcm = new Int16Array(
      2 * chunks.reduce((length, chunk) => length + chunk.length, 0),
    );
    let offset = 0;
    for (const chunk of chunks) {
      if (chunk.sampleRate !== rate) {
        throw new Error("台詞の途中でサンプルレートが変わりました");
      }

      const left = chunk.getChannelData(0);
      const right = chunk.numberOfChannels > 1 ? chunk.getChannelData(1) : left;
      for (let index = 0; index < chunk.length; index++) {
        pcm[offset++] = Math.round(
          Math.max(-1, Math.min(1, left[index])) * 32767,
        );
        pcm[offset++] = Math.round(
          Math.max(-1, Math.min(1, right[index])) * 32767,
        );
      }
    }

    return { rate, data: new Uint8Array(pcm.buffer) };
  });
  return prepareSpeech(packet);
}

async function installCursor(page: Page): Promise<void> {
  await page.evaluate(() => {
    const cursor = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg",
    );
    cursor.setAttribute("viewBox", "0 0 30 38");
    cursor.style.cssText =
      "position:fixed;left:0;top:0;width:30px;height:38px;z-index:2147483647;pointer-events:none;visibility:hidden";
    cursor.innerHTML =
      '<path d="M2 2L3 29L10 22L16 34L21 31L15 19L26 18Z" fill="#16201d" stroke="white" stroke-width="2.3" stroke-linejoin="round"/>';
    document.body.append(cursor);

    window.addEventListener(
      "pointermove",
      (event) => {
        cursor.style.visibility = "visible";
        cursor.style.transform = `translate(${event.clientX - 2}px,${event.clientY - 2}px)`;
      },
      true,
    );

    window.addEventListener(
      "pointerdown",
      (event) => {
        const ring = document.createElement("div");
        ring.style.cssText = [
          "position:fixed",
          `left:${event.clientX - 14}px`,
          `top:${event.clientY - 14}px`,
          "width:28px",
          "height:28px",
          "box-sizing:border-box",
          "border:3px solid #14865c",
          "border-radius:50%",
          "z-index:2147483646",
          "pointer-events:none",
        ].join(";");
        document.body.append(ring);
        ring.animate(
          [
            { transform: "scale(.45)", opacity: 1 },
            { transform: "scale(1.65)", opacity: 0 },
          ],
          450,
        ).onfinish = () => ring.remove();
      },
      true,
    );
  });
}

class Demo {
  private readonly playButton: Locator;
  private readonly pitchTab: Locator;
  private readonly accentTab: Locator;
  private readonly speakerMenu: Locator;
  private cursor = cursorStart;
  private cursorMoves: CursorMove[] | undefined;

  constructor(private readonly page: Page) {
    this.playButton = page.locator(".play-button-wrapper button");
    this.pitchTab = page.getByText("ｲﾝﾄﾈｰｼｮﾝ", { exact: true });
    this.accentTab = page.getByText("ｱｸｾﾝﾄ", { exact: true });
    this.speakerMenu = page.locator(".character-menu");
  }

  async prepare(): Promise<void> {
    await this.waitForEditor();
    await this.row(1).click();
    const speaker = this.speakerButton(1);
    await speaker.click();
    await this.speakerChoice(kobako).click();
    await expect(speaker).toHaveAttribute("aria-label", new RegExp(kobako));

    for (const [index, line] of lines.slice(1).entries()) {
      await this.page.getByRole("button", { name: "テキストを追加" }).click();
      const row = this.row(index + 2);
      await row.fill(line);
      await row.press("Enter");
    }

    await this.row(3).click();
    await this.intonationPhrase()
      .locator(".accent-select-cell")
      .first()
      .click();
    await this.row(2).click();

    await this.prepareView();
  }

  async rehearse(): Promise<Speech[]> {
    console.log("リハーサルを開始します");
    const speech: Speech[] = [];
    await this.perform(async (label, plan) => {
      await this.armAudio("collect");
      const [request, playback] = await Promise.all([
        this.page.waitForRequest(isSynthesisRequest, { timeout: 90_000 }),
        this.startPlayback(plan),
      ]);
      const times = phraseTimes(request.postDataJSON());
      await this.finishPlayback(playback, times);

      const clip = await readAudio(this.page);
      speech.push({ clip, times });
      console.log(`リハーサル ${speech.length} ${label}`);
    });
    return speech;
  }

  async prepareRecording(): Promise<void> {
    const undo = this.page.getByRole("button", {
      name: "元に戻す",
      exact: true,
    });
    for (
      let index = 0;
      index < 12 && (await this.row(1).inputValue()) !== "";
      index++
    ) {
      await undo.click();
    }
    await this.warmSpeakerMenu();
    await expect(this.row(1)).toHaveValue("");
    for (const [index, line] of lines.slice(1).entries()) {
      await expect(this.row(index + 2)).toHaveValue(line);
      await expect(this.speakerButton(index + 2)).toHaveAttribute(
        "aria-label",
        new RegExp(kobako),
      );
    }
    await this.row(1).click();

    // 台本の準備でプロジェクトは編集済みになり、本番中はその状態が続く。
    await this.page.locator(".window-title").evaluate((element) => {
      element.textContent = "VOICEVOX";
    });

    await installCursor(this.page);
    await this.resetCursor();
  }

  async act(speech: Speech[]): Promise<RecordedActions> {
    const playbacks: Playback[] = [];
    const cursorMoves: CursorMove[] = [];
    this.cursorMoves = cursorMoves;
    await this.perform(async (label, plan) => {
      const { clip, times } = speech[playbacks.length];
      const phrases = await this.readPhraseBounds(times.offsets.length);

      if ("switchToAccentOn" in plan) {
        await this.armAudio("idle");
      }
      const playback = await this.startPlayback(plan);
      const ending = await this.finishPlayback(playback, times);
      playbacks.push({ clip, offsets: times.offsets, phrases, ending });
      console.log(`本番 ${playbacks.length} ${label}`);
    });
    return { playbacks, cursorMoves };
  }

  private async perform(
    play: (label: string, plan: PlaybackPlan) => Promise<void>,
  ): Promise<void> {
    await this.page.waitForTimeout(250);
    await this.click(this.row(1), 0.2);
    await this.page.waitForTimeout(200);
    await this.page.keyboard.insertText(lines[0]);
    await this.row(1).press("Enter");
    await play(`1行目 ${kobako}`, { pauseAfter: 0.6 });

    await this.click(this.row(2), 0.25);
    await play(`2行目 ${kobako}`, { pauseAfter: 0.15 });

    await this.click(this.row(3), 0.25);
    await play(`3行目 調整前 ${kobako}`, { pauseAfter: 0.3 });
    await this.moveAccentToNe();
    await play(`3行目 調整後 ${kobako}`, { pauseAfter: 0.3 });

    await this.click(this.row(4), 0.25);
    await play(`4行目 調整前 ${kobako}`, { pauseAfter: 0.3 });
    await this.click(this.pitchTab, 0.5);
    await this.raisePitch("モ", 0, 0.06);
    await this.raisePitch("マ", -1, 0.067);
    await play(`4行目 調整後 ${kobako}`, { pauseAfter: 0.3 });

    await this.click(this.row(5), 0.25);
    const speaker = this.speakerButton(5);
    await this.click(speaker, 0.5);
    await this.click(this.speakerChoice(metan), 0.5);
    await expect(speaker).toHaveAttribute("aria-label", new RegExp(metan));
    await play(`5行目 ${metan}`, { switchToAccentOn: "downloadRo" });
    await this.page.waitForTimeout(1100);
  }

  private row(number: number): Locator {
    return this.page.getByRole("textbox", {
      name: `${number}行目`,
      exact: true,
    });
  }

  private speakerButton(number: number): Locator {
    return this.page.locator(".audio-cell .character-button").nth(number - 1);
  }

  private speakerChoice(speaker: string): Locator {
    return this.speakerMenu.getByRole("button", { name: speaker, exact: true });
  }

  private async warmSpeakerMenu(): Promise<void> {
    await this.speakerButton(lines.length).press("Enter", {
      timeout: 15_000,
    });
    const icons = this.speakerMenu.locator(".q-img");
    await expect(icons.first()).toBeVisible();
    await this.speakerMenu.evaluate((menu) => {
      for (const image of menu.querySelectorAll<HTMLImageElement>(
        ".q-img img",
      )) {
        image.loading = "eager";
      }
    });
    const loaded = icons.locator("img.q-img__image--loaded");
    await expect(loaded).toHaveCount(await icons.count(), {
      timeout: 15_000,
    });

    await this.page.keyboard.press("Escape");
    await expect(this.speakerMenu).toHaveCount(0);
  }

  private async waitForEditor(): Promise<void> {
    const deadline = performance.now() + 90_000;
    const remainingTime = (): number =>
      Math.max(1, deadline - performance.now());

    for (const name of ["同意して使用開始", "完了", "拒否"]) {
      await this.page
        .getByRole("button", { name, exact: true })
        .click({ timeout: remainingTime() });
    }

    await this.row(1).click({ trial: true, timeout: remainingTime() });
  }

  private async prepareView(): Promise<void> {
    const label = "選択音声を書き出し";
    await this.page.getByRole("button", { name: "設定", exact: true }).click();
    await this.page
      .getByText("ツールバーのカスタマイズ", { exact: true })
      .click();
    const dialog = this.page.getByRole("dialog");
    await dialog.getByRole("listitem").filter({ hasText: label }).click();
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await dialog
      .getByRole("button", { name: "ツールバーのカスタマイズを閉じる" })
      .click();
    await expect(
      this.page.getByRole("button", { name: label, exact: true }),
    ).toHaveCount(0);

    await this.pitchTab.click();
    await this.page
      .locator(".tip-tweakable-slider-by-scroll")
      .getByRole("button", { name: "OK" })
      .click();
    await this.accentTab.click();
    await this.row(1).click();
    await expect(this.row(1)).toHaveValue("");

    const splitter = this.page
      .getByTestId("audio-detail-pane-splitter")
      .locator(":scope > .q-splitter__separator");
    const { x, y } = await this.center(splitter);
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x, viewport.height * 0.61, { steps: 8 });
    await this.page.mouse.up();

    await this.page.evaluate(async () => {
      await document.fonts.ready;
    });
  }

  private async resetCursor(): Promise<void> {
    this.cursor = cursorStart;
    await this.page.mouse.move(cursorStart.x, cursorStart.y);
  }

  private glideDuration(x: number, y: number): number {
    return (
      220 + 8 * Math.sqrt(Math.hypot(x - this.cursor.x, y - this.cursor.y))
    );
  }

  private async glide(x: number, y: number): Promise<void> {
    const from = this.cursor;
    const to = { x, y };
    const duration = this.glideDuration(x, y);
    const startedAt = Date.now() / 1000;
    const started = performance.now();
    for (
      let elapsed = 0;
      elapsed < duration;
      elapsed = performance.now() - started
    ) {
      const t = elapsed / duration;
      const progress = t ** 3 * (10 - 15 * t + 6 * t * t);
      await this.page.mouse.move(
        from.x + (x - from.x) * progress,
        from.y + (y - from.y) * progress,
      );
      const nextFrame = ((Math.floor((elapsed * 60) / 1000) + 1) * 1000) / 60;
      await setTimeout(
        Math.max(
          0,
          started + Math.min(nextFrame, duration) - performance.now(),
        ),
      );
    }
    await this.page.mouse.move(x, y);
    this.cursor = to;
    this.cursorMoves?.push({
      from,
      to,
      startedAt,
      arrivedAt: Date.now() / 1000,
    });
  }

  private async approach(x: number, y: number): Promise<void> {
    await this.glide(x, y);
    await this.page.waitForTimeout(cursorArrival);
  }

  private async box(target: Locator): Promise<Box> {
    const box = await target.boundingBox();
    assertNonNullable(box);
    return box;
  }

  private async center(target: Locator): Promise<Point> {
    const { x, y, width, height } = await this.box(target);
    return { x: x + width / 2, y: y + height / 2 };
  }

  private async click(target: Locator, fractionX: number): Promise<void> {
    await target.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await this.box(target);
    const clickX = x + width * fractionX;
    const clickY = y + height / 2;
    await this.approach(clickX, clickY);
    await this.page.mouse.click(clickX, clickY);
  }

  private intonationPhrase(): Locator {
    return this.page
      .locator(".accent-phrase")
      .filter({ has: this.page.getByText("ネ", { exact: true }) });
  }

  private async moveAccentToNe(): Promise<void> {
    const phrase = this.intonationPhrase();
    const moras = await phrase.locator(".text-cell-inner").allTextContents();
    const index = moras.indexOf("ネ");
    if (index < 0 || moras.length < 2) {
      throw new Error("アクセントを移す「ネ」が見つかりませんでした");
    }
    const slider = phrase.getByRole("slider");
    await expect(slider).toHaveAttribute("aria-valuenow", "1");
    await this.dragSlider(slider, index / (moras.length - 1), "horizontal");
    await expect(slider).toHaveAttribute("aria-valuenow", String(index + 1));
  }

  private async raisePitch(
    kana: string,
    occurrence: number,
    increase: number,
  ): Promise<void> {
    const phrase = this.page
      .locator(".accent-phrase")
      .filter({
        has: this.page.getByText(kana, { exact: true }),
      })
      .nth(occurrence);
    const index = (
      await phrase.locator(".text-cell-inner").allTextContents()
    ).indexOf(kana);
    if (index < 0) {
      throw new Error(`音高を調整する「${kana}」が見つかりませんでした`);
    }
    const slider = phrase.locator(".pitch-cell").nth(index).getByRole("slider");
    const [current, min, max] = await Promise.all(
      ["aria-valuenow", "aria-valuemin", "aria-valuemax"].map((name) =>
        this.sliderValue(slider, name),
      ),
    );
    await this.dragSlider(
      slider,
      Math.min(1, (current - min) / (max - min) + increase),
      "vertical",
    );
    if ((await this.sliderValue(slider, "aria-valuenow")) <= current) {
      throw new Error(`「${kana}」の音高が上がりませんでした`);
    }
  }

  private async sliderValue(
    slider: Locator,
    attribute: string,
  ): Promise<number> {
    const value = await slider.getAttribute(attribute);
    assertNonNullable(value);
    return Number(value);
  }

  private async dragSlider(
    slider: Locator,
    fraction: number,
    axis: "horizontal" | "vertical",
  ): Promise<void> {
    const thumb = slider.locator(".q-slider__thumb");
    await thumb.scrollIntoViewIfNeeded();
    const { x, y } = await this.center(thumb);
    const track = await this.box(slider);
    await this.approach(x, y);
    await this.page.mouse.down();
    if (axis === "vertical") {
      await this.glide(x, track.y + (1 - fraction) * track.height);
    } else {
      await this.glide(track.x + fraction * track.width, y);
    }
    await this.page.mouse.up();
    await this.page.waitForTimeout(220);
  }

  private async armAudio(mode: "collect" | "idle"): Promise<void> {
    await this.page.evaluate((mode) => {
      window.voicevoxDemoAudio.capture =
        mode === "collect" ? { mode, chunks: [] } : { mode };
      window.voicevoxDemoAudio.playback = { phase: "waiting" };
    }, mode);
  }

  private async readPhraseBounds(count: number): Promise<PhraseBounds[]> {
    const table = this.page.locator(".accent-phrase-table");
    await expect(table.locator(".accent-phrase")).toHaveCount(count, {
      timeout: 15_000,
    });
    return table.evaluate((element) => {
      const table = element.getBoundingClientRect();
      return [...element.querySelectorAll(".accent-phrase")].map((phrase) => {
        const bounds = phrase.getBoundingClientRect();
        return {
          left: Math.max(table.left, bounds.left) / innerWidth,
          right: Math.min(table.right, bounds.right) / innerWidth,
        };
      });
    });
  }

  private async startPlayback(plan: PlaybackPlan): Promise<ActivePlayback> {
    // キャッシュ済みの音声はすぐに再生されるため、タブの位置を先に取得する。
    const playback =
      "switchToAccentOn" in plan
        ? { ...plan, tabPosition: await this.center(this.accentTab) }
        : plan;
    await this.click(this.playButton, 0.5);
    return playback;
  }

  private async finishPlayback(
    playback: ActivePlayback,
    times: PhraseTimes,
  ): Promise<PlaybackEnding> {
    const waitForEnd = (): Promise<void> =>
      expect(this.playButton).toContainText("play_arrow", { timeout: 90_000 });
    if ("pauseAfter" in playback) {
      await expect(this.playButton).toContainText("stop", { timeout: 15_000 });
      await waitForEnd();
      return playback;
    }

    const cue = times[playback.switchToAccentOn];
    if (cue == null) {
      throw new Error("音声クエリに「ダウンロード」の読みがありません");
    }
    const { x, y } = playback.tabPosition;
    // 描画中のブラウザーのタイマーに頼らず操作を進められるよう、再生開始からの経過時間を一度取得する。
    const playbackTime = await this.page.waitForFunction(
      () => {
        const start = window.voicevoxDemoAudio.playback;
        return (
          start.phase === "started" && {
            sinceStart: performance.now() - start.time,
          }
        );
      },
      undefined,
      { polling: 10, timeout: 90_000 },
    );
    const observedAt = performance.now();
    const { sinceStart } = z
      .object({ sinceStart: z.number() })
      .parse(await playbackTime.jsonValue());
    await playbackTime.dispose();
    const clickAt = observedAt + cue * 1000 - sinceStart;
    await setTimeout(
      Math.max(
        0,
        clickAt - performance.now() - this.glideDuration(x, y) - cursorArrival,
      ),
    );
    await this.approach(x, y);
    await this.page.mouse.click(x, y);
    await waitForEnd();
    await expect(
      this.page.getByRole("tab", { name: "ｱｸｾﾝﾄ", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    return { switchToAccentAt: cue };
  }
}

function isSynthesisRequest(request: Request): boolean {
  const url = new URL(request.url());
  return (
    url.origin === engineUrl &&
    synthesisPaths.has(url.pathname) &&
    request.method() === "POST"
  );
}

async function recordScreen(
  demo: Demo,
  page: Page,
  directory: string,
  rehearsal: Speech[],
): Promise<ScreenCapture> {
  const frames: RecordedFrame[] = [];
  let cacheMisses = 0;
  function countSynthesis(request: Request): void {
    if (isSynthesisRequest(request)) {
      cacheMisses++;
    }
  }

  // Playwright 1.59 の録画コールバックでは Chromium の描画時刻を取得できない。
  const session = await page.context().newCDPSession(page);
  const { promise: frameFailure, reject: failFrame } =
    Promise.withResolvers<never>();
  const acknowledgements: Promise<unknown>[] = [];

  function saveFrame({
    data,
    metadata,
    sessionId,
  }: {
    data: string;
    metadata: { timestamp?: number };
    sessionId: number;
  }): void {
    try {
      assertNonNullable(metadata.timestamp);
      const name = `frame-${frames.length}.jpg`;
      const acknowledgement = session.send("Page.screencastFrameAck", {
        sessionId,
      });
      void acknowledgement.catch(failFrame);
      acknowledgements.push(acknowledgement);
      writeFileSync(join(directory, name), data, "base64");
      frames.push({ name, time: metadata.timestamp });
    } catch (error) {
      failFrame(error);
    }
  }

  async function record(): Promise<
    RecordedActions & { start: RecordingTime; end: RecordingTime }
  > {
    await session.send("Page.startScreencast", {
      format: "jpeg",
      quality: 86,
      maxWidth: movieSize.width,
      maxHeight: movieSize.height,
    });
    await page.waitForTimeout(350);
    const start = await readRecordingTime(page);
    const actions = await demo.act(rehearsal);
    const end = await readRecordingTime(page);
    await session.send("Page.stopScreencast");
    return { start, end, ...actions };
  }

  page.on("request", countSynthesis);
  session.on("Page.screencastFrame", saveFrame);
  try {
    const recording = await Promise.race([frameFailure, record()]).finally(
      () => {
        session.off("Page.screencastFrame", saveFrame);
        page.off("request", countSynthesis);
      },
    );
    await Promise.all(acknowledgements);
    if (cacheMisses !== 0) {
      throw new Error(`本番中に ${cacheMisses} 回の音声合成が発生しました`);
    }

    const { start, end, cursorMoves, playbacks } = recording;
    const timeline = screenTimeline(frames, cursorMoves, start, end);
    console.log(
      `本番の収録が完了しました。再合成 0 回、受信 ${frames.length} 枚、映像 ${timeline.frames.length} フレーム`,
    );
    return { ...timeline, playbacks };
  } finally {
    await session.detach();
  }
}

async function readRecordingTime(page: Page): Promise<RecordingTime> {
  // Chromium の描画時刻と収録区間を同じ壁時計で測る。
  return page.evaluate(() => ({
    wallTime: Date.now() / 1000,
    elapsed: performance.now() / 1000,
  }));
}

function screenTimeline(
  frames: RecordedFrame[],
  cursorMoves: CursorMove[],
  start: RecordingTime,
  end: RecordingTime,
): Pick<ScreenCapture, "frames" | "cursorMoves"> {
  if (frames.length === 0) {
    throw new RecordingTimingError("録画フレームがありません");
  }

  const duration = end.wallTime - start.wallTime;
  const clockDifference = duration - (end.elapsed - start.elapsed);
  if (Math.abs(clockDifference) > 0.1) {
    throw new RecordingTimingError(
      `録画中に時計が ${clockDifference.toFixed(3)} 秒ずれました`,
    );
  }
  if (
    frames.some(({ time }, index) => index > 0 && time < frames[index - 1].time)
  ) {
    throw new RecordingTimingError("録画フレームの時刻が逆行しました");
  }

  const frameAt = (time: number): number =>
    Math.round((time - start.wallTime) * fps);
  const count = frameAt(end.wallTime);
  const timeline: string[] = [];
  let latest = 0;
  for (let index = 0; index < count; index++) {
    // fps フィルターと同じ丸め方で、次の描画までは直前の画面を保持する。
    while (
      latest + 1 < frames.length &&
      frameAt(frames[latest + 1].time) <= index
    ) {
      latest++;
    }
    timeline.push(frames[latest].name);
  }

  const relativePoint = ({ x, y }: Point): Point => ({
    x: x / viewport.width,
    y: y / viewport.height,
  });
  return {
    frames: timeline,
    cursorMoves: cursorMoves.map(({ from, to, startedAt, arrivedAt }) => ({
      from: relativePoint(from),
      to: relativePoint(to),
      firstFrame: frameAt(startedAt),
      lastFrame: frameAt(arrivedAt) + 1,
    })),
  };
}
