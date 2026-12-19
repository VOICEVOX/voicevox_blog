import {
  type SpeechClip,
  mixSpeech,
  movieSampleRate,
  speechSampleRate,
  speechTiming,
  verifyAudio,
} from "./audio";
import {
  type PhraseBounds,
  RecordingTimingError,
  type ScreenCapture,
  fps,
  movieSize,
} from "./demo";
import { assertNonNullable } from "@/helper";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import z from "zod";

const analysisWidth = 320;
const analysisHeight = 200;
const highlightRow = 144;
const chartWidth = 141;
const chartHeight = 49;

type ScreenFrame = {
  name: string;
  blue: Uint8Array;
  highlight: number;
  controlDarkness: number;
  chart: Float32Array;
  playCursor: Uint8Array;
  cursorProgress: number | undefined;
};

type FrameMarks = {
  phrases: number[];
  end: number;
  tab?: { frame: number; time: number };
};

type Playback = ScreenCapture["playbacks"][number];
type MarkedPlayback = { playback: Playback; marks: FrameMarks };
type PlaybackTiming = MarkedPlayback & { speechEnd: number };
type AlignedSpeech = SpeechClip & { start: number };
type CursorMove = ScreenCapture["cursorMoves"][number];

function frameList(frames: string[]): string {
  const timing = `option framerate ${fps}\nduration ${(1 / fps).toFixed(8)}\n`;
  return frames.map((name) => `file '${name}'\n${timing}`).join("");
}

/** 音声と画面の表示をそろえ、検証済みの MP4 を書き出す。 */
export async function writeMovie(
  directory: string,
  name: string,
  poster: string,
  capture: ScreenCapture,
): Promise<void> {
  const firstFrame = capture.frames[0];
  assertNonNullable(firstFrame);
  const { width, height } = await sharp(join(directory, firstFrame)).metadata();
  if (width !== movieSize.width || height !== movieSize.height) {
    throw new Error(
      `Chromium の収録解像度が ${movieSize.width}×${movieSize.height} ではありません。${width}×${height}`,
    );
  }

  const source = await readScreen(
    directory,
    capture.frames,
    capture.cursorMoves,
  );
  verifyCursorMoves(source, capture.cursorMoves);
  const timings = screenMarks(source, capture.playbacks).map((marked, index) =>
    measurePlaybackTiming(marked, index + 1),
  );
  const { frames, clips } = adjustPauses(source, timings);
  const pcm = mixSpeech(clips, frames.length / fps);
  const alignedList = "aligned.ffconcat";
  writeFileSync(join(directory, alignedList), frameList(frames));

  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      alignedList,
      "-f",
      "s16le",
      "-ar",
      String(speechSampleRate),
      "-ac",
      "2",
      "-i",
      "pipe:0",
      "-vf",
      "format=yuv420p",
      "-r",
      String(fps),
      "-c:v",
      "libx264",
      "-threads",
      "3",
      "-crf",
      "17",
      "-c:a",
      "aac",
      "-ar",
      String(movieSampleRate),
      "-b:a",
      "160k",
      "-movflags",
      "+faststart",
      name,
    ],
    { cwd: directory, input: pcm, stdio: ["pipe", "inherit", "inherit"] },
  );

  const frameCount = readFrameCount(directory, name);
  if (frameCount !== frames.length) {
    throw new Error(
      `MP4 のフレーム数が一致しません。${frames.length} 枚、書き出し ${frameCount} 枚`,
    );
  }
  for (const [index, { start }] of clips.entries()) {
    console.log(`${index + 1} 回目 ${start.toFixed(3)} 秒`);
  }
  verifyAudio(
    join(directory, name),
    clips.map(({ start }) => start),
  );
  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-sseof",
      "-0.6",
      "-i",
      name,
      "-frames:v",
      "1",
      "-update",
      "1",
      poster,
    ],
    { cwd: directory, stdio: "inherit" },
  );
}

function readFrameCount(directory: string, name: string): number {
  const output = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=nb_frames",
      "-of",
      "csv=p=0",
      name,
    ],
    { cwd: directory, encoding: "utf8" },
  );
  return z.coerce.number().int().positive().parse(output.trim());
}

function measurePlaybackTiming(
  { marks, playback }: MarkedPlayback,
  number: number,
): PlaybackTiming {
  const { origin, duration, speechEnd } = speechTiming(
    playback.clip,
    marks.phrases[0] / fps,
  );
  const frameAt = (time: number): number => Math.round((origin + time) * fps);
  const phrases = marks.phrases.map((frame, index) =>
    index === 0 ? 0 : frame - frameAt(playback.offsets[index]),
  );
  const end = marks.end - frameAt(duration);
  const errors = [...phrases, end];
  let detail = `句 ${phrases.join(" / ")}、終了 ${end}`;
  if (marks.tab != null) {
    const tab = marks.tab.frame - frameAt(marks.tab.time);
    errors.push(tab);
    detail += `、タブ切り替え ${tab}`;
  }
  const maxError = Math.max(...errors.map(Math.abs));
  if (!Number.isFinite(maxError) || maxError > 3) {
    throw new RecordingTimingError(
      `${number} 回目の表示が音声とずれています。${detail} フレーム`,
    );
  }
  return { marks, playback, speechEnd };
}

async function readScreen(
  directory: string,
  frames: string[],
  moves: CursorMove[],
): Promise<ScreenFrame[]> {
  const screen: ScreenFrame[] = [];
  let previous: { name: string; pixels: Buffer } | undefined;

  for (const [index, name] of frames.entries()) {
    if (previous == null || previous.name !== name) {
      const pixels = await sharp(join(directory, name))
        .resize(analysisWidth, analysisHeight, {
          fit: "fill",
          // 読み込み時に強く縮小すると、カーソルの小さな移動を見落とす。
          fastShrinkOnLoad: false,
        })
        .toColourspace("srgb")
        .raw()
        .toBuffer();
      previous = { name, pixels };
    }

    const move = moves.find(
      ({ firstFrame, lastFrame }) => firstFrame <= index && index <= lastFrame,
    );
    screen.push(readFrame(name, previous.pixels, move));
  }
  return screen;
}

function isBlue(frame: Buffer, offset: number, tolerance: number): boolean {
  return (
    Math.abs(frame[offset] - 223) < tolerance &&
    Math.abs(frame[offset + 1] - 234) < tolerance &&
    Math.abs(frame[offset + 2] - 255) < tolerance
  );
}

function readFrame(
  name: string,
  frame: Buffer,
  move: CursorMove | undefined,
): ScreenFrame {
  const blue = new Uint8Array(analysisWidth);
  let highlight = 0;
  let controlDarkness = 0;
  for (let x = 0; x < analysisWidth; x++) {
    const index = (highlightRow * analysisWidth + x) * 3;
    blue[x] = Number(isBlue(frame, index, 12));
    if (x >= 26) {
      highlight += Number(isBlue(frame, index, 10));
      highlight += Number(isBlue(frame, index + analysisWidth * 3, 10));
    }
  }
  for (let y = 30; y < 120; y++) {
    for (let x = 259; x < 315; x++) {
      const index = (y * analysisWidth + x) * 3;
      if (Math.min(frame[index], frame[index + 1], frame[index + 2]) < 180) {
        controlDarkness++;
      }
    }
  }
  return {
    name,
    blue,
    highlight,
    controlDarkness,
    chart: readChart(frame),
    playCursor: readPlayCursor(frame),
    cursorProgress: move == null ? undefined : cursorProgress(frame, move),
  };
}

function readPlayCursor(frame: Buffer): Uint8Array {
  // 停止時に再生ボタンのアイコンが切り替わるため、その下に重なるカーソルの輪郭だけを読む。
  const cursor = new Uint8Array(9 * 9);
  let pixel = 0;
  for (let y = 190; y < 199; y++) {
    for (let x = 11; x < 20; x++) {
      cursor[pixel++] = Number(frame[(y * analysisWidth + x) * 3] < 95);
    }
  }
  return cursor;
}

// カーソルの暗い内側と白い縁を使い、画面の文字やグラフと区別する。
const cursorFill = [
  [1, 2],
  [1, 3],
  [1, 4],
  [2, 3],
  [1, 5],
].map(([x, y]) => (y * analysisWidth + x) * 3);
const cursorOutline = [
  [-1, 3],
  [3, 1],
  [4, 2],
  [2, 6],
  [2, 7],
  [5, 5],
  [5, 8],
].map(([x, y]) => (y * analysisWidth + x) * 3);

function cursorProgress(
  frame: Buffer,
  { from, to }: CursorMove,
): number | undefined {
  const fromX = from.x * analysisWidth;
  const fromY = from.y * analysisHeight;
  const dx = (to.x - from.x) * analysisWidth;
  const dy = (to.y - from.y) * analysisHeight;
  const distance = Math.hypot(dx, dy);
  if (distance < 16) {
    return undefined;
  }

  const steps = Math.ceil(distance);
  let contrast = 150;
  let progress: number | undefined;
  for (let step = 0; step <= steps; step++) {
    const nearX = Math.round(fromX + (step * dx) / steps);
    const nearY = Math.round(fromY + (step * dy) / steps);
    for (
      let y = Math.max(0, nearY - 2);
      y <= Math.min(analysisHeight - 9, nearY + 2);
      y++
    ) {
      for (
        let x = Math.max(1, nearX - 2);
        x <= Math.min(analysisWidth - 6, nearX + 2);
        x++
      ) {
        const green = (y * analysisWidth + x) * 3 + 1;
        const fill = cursorFill.reduce(
          (sum, offset) => sum + frame[green + offset],
          0,
        );
        const outline = cursorOutline.reduce(
          (sum, offset) => sum + frame[green + offset],
          0,
        );
        const score = outline / cursorOutline.length - fill / cursorFill.length;
        if (score > contrast) {
          contrast = score;
          progress = ((x - fromX) * dx + (y - fromY) * dy) / distance ** 2;
        }
      }
    }
  }
  return progress;
}

function verifyCursorMoves(frames: ScreenFrame[], moves: CursorMove[]): void {
  const stalledFrames = 3;
  for (const { firstFrame, lastFrame } of moves) {
    for (let index = firstFrame + stalledFrames; index <= lastFrame; index++) {
      const from = frames[index - 1].cursorProgress;
      const to = frames[index].cursorProgress;
      if (from == null || to == null || from > 0.85 || to - from < 0.25) {
        continue;
      }
      const start = index - stalledFrames;
      const stalled = frames
        .slice(start, index - 1)
        .every(
          ({ cursorProgress }) =>
            cursorProgress != null && Math.abs(cursorProgress - from) <= 0.04,
        );
      if (stalled) {
        throw new RecordingTimingError(
          `カーソルがフレーム ${start} から ${stalledFrames} 枚続けてほぼ同じ位置にあり、経路の ${Math.round((to - from) * 100)}% を一度に移動しました`,
        );
      }
    }
  }
}

function readChart(frame: Buffer): Float32Array {
  const chart = new Float32Array(chartWidth * chartHeight);
  for (let column = 0; column < chartWidth; column++) {
    for (let row = 0; row < chartHeight; row++) {
      const offset = ((147 + row) * analysisWidth + 26 + column * 2) * 3;
      chart[row * chartWidth + column] =
        (frame[offset] + frame[offset + 1] + frame[offset + 2]) / 3;
    }
    const background =
      (chart[column] +
        chart[column + chartWidth] +
        chart[column + chartWidth * 2]) /
      3;
    for (let offset = column; offset < chart.length; offset += chartWidth) {
      chart[offset] -= background;
    }
  }
  return chart;
}

function playbackStarts(frames: ScreenFrame[]): number[] {
  const starts: number[] = [];
  let group: { start: number; last: number; count: number } | undefined;
  for (const [index, { highlight }] of frames.entries()) {
    if (highlight <= 10) {
      continue;
    }
    if (group == null || index - group.last > 6) {
      group = { start: index, last: index, count: 0 };
    }
    group.last = index;
    group.count++;
    if (group.count === 9) {
      starts.push(group.start);
    }
  }
  return starts;
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  return (
    (values[Math.floor((values.length - 1) / 2)] +
      values[Math.floor(values.length / 2)]) /
    2
  );
}

function screenMarks(
  frames: ScreenFrame[],
  playbacks: Playback[],
): MarkedPlayback[] {
  const starts = playbackStarts(frames);
  if (starts.length !== playbacks.length) {
    throw new RecordingTimingError(
      `映像で ${playbacks.length} 回の再生開始を特定できませんでした。検出したフレーム ${starts.join(", ")}`,
    );
  }

  return starts.map((start, index) => {
    const limit = starts[index + 1] ?? frames.length;
    const idle = median(
      frames
        .slice(Math.max(0, start - 15), start - 4)
        .map((frame) => frame.controlDarkness),
    );
    const playing = median(
      frames.slice(start + 2, start + 10).map((frame) => frame.controlDarkness),
    );
    const threshold = (idle + playing) / 2;
    let end = start + 8;
    while (end < limit && frames[end].controlDarkness <= threshold) {
      end++;
    }
    const label = `${index + 1} 回目`;
    if (end >= limit || !(idle > playing)) {
      throw new RecordingTimingError(
        `${label}の再生終了を特定できませんでした。右側の操作欄の画素数 ${idle} / ${playing}`,
      );
    }

    const playback = playbacks[index];
    const phrases = phraseFrames(frames, playback.phrases, start, end, label);
    const marks: FrameMarks = { phrases, end };
    if ("switchToAccentAt" in playback.ending) {
      marks.tab = {
        frame: tabSwitchFrame(frames, start, end),
        time: playback.ending.switchToAccentAt,
      };
    }
    return { playback, marks };
  });
}

function tabSwitchFrame(
  frames: ScreenFrame[],
  start: number,
  end: number,
): number {
  const pitch = frames[start + 3].chart;
  const accent = frames[end - 3].chart;
  let consecutive = 0;
  for (let frame = start; frame < end; frame++) {
    const { chart } = frames[frame];
    let difference = 0;
    for (let index = 0; index < chart.length; index++) {
      difference +=
        Math.abs(chart[index] - pitch[index]) -
        Math.abs(chart[index] - accent[index]);
    }
    consecutive = difference > 0 ? consecutive + 1 : 0;
    if (consecutive === 3) {
      return frame - 2;
    }
  }
  throw new RecordingTimingError(
    "最後のタブ切り替えを映像から特定できませんでした",
  );
}

function phraseFrames(
  frames: ScreenFrame[],
  bounds: PhraseBounds[],
  start: number,
  end: number,
  label: string,
): number[] {
  const phrases = [start];
  let lastVisibleEnd: number | undefined;
  for (const [index, box] of bounds.entries()) {
    const left = Math.max(0, Math.round(box.left * analysisWidth) + 1);
    const right = Math.min(
      analysisWidth,
      Math.round(box.right * analysisWidth) - 1,
    );
    if (right - left < 4) {
      if (lastVisibleEnd != null && lastVisibleEnd < end) {
        phrases.push(lastVisibleEnd);
      }
      break;
    }

    let longestStart = start;
    let longestLength = 0;
    let length = 0;
    for (let frame = start; frame < end; frame++) {
      let count = 0;
      for (let x = left; x < right; x++) {
        count += frames[frame].blue[x];
      }
      if (count / (right - left) <= 0.18) {
        length = 0;
        continue;
      }
      length++;
      if (length > longestLength) {
        longestStart = frame - length + 1;
        longestLength = length;
      }
    }
    if (longestLength < 2) {
      throw new RecordingTimingError(
        `${label}の第 ${index + 1} アクセント句の表示を特定できませんでした`,
      );
    }
    if (index > 0) {
      phrases.push(longestStart);
    }
    lastVisibleEnd = longestStart + longestLength;
  }
  return phrases;
}

function adjustPauses(
  source: ScreenFrame[],
  playbackTimings: PlaybackTiming[],
): { frames: string[]; clips: AlignedSpeech[] } {
  const frames: ScreenFrame[] = [];
  const clips: AlignedSpeech[] = [];
  let from = 0;
  let offset = 0;
  for (const [
    index,
    { playback, marks, speechEnd },
  ] of playbackTimings.entries()) {
    clips.push({
      ...playback.clip,
      start: (marks.phrases[0] + offset) / fps,
    });
    if (!("pauseAfter" in playback.ending)) {
      continue;
    }

    const first = marks.end + 1;
    const next = playbackTimings[index + 1].marks;
    const reference = source[marks.end].playCursor;
    const differences = source
      .slice(first, next.phrases[0])
      .map(({ playCursor }) =>
        playCursor.reduce(
          (count, dark, pixel) => count + Number(dark !== reference[pixel]),
          0,
        ),
      );
    const moving = differences.findIndex((count) => count >= 10);
    if (moving < 0) {
      throw new RecordingTimingError(
        `${index + 1} 回目の再生後にカーソルの移動を特定できませんでした`,
      );
    }
    const stationary = differences.findIndex((count) => count > 0);
    const movement = first + moving;
    const wanted = Math.round((speechEnd + playback.ending.pauseAfter) * fps);
    const change = Math.max(wanted - movement, -stationary);
    frames.push(...source.slice(from, first));
    frames.push(
      ...Array<ScreenFrame>(Math.max(0, change)).fill(source[marks.end]),
    );
    from = first + Math.max(0, -change);
    offset += change;

    const pause = (movement + change) / fps - speechEnd;
    console.log(
      `${index + 1} 回目の発声終了からカーソル移動まで ${pause.toFixed(3)} 秒、静止フレームの増減 ${change} 枚`,
    );
  }
  frames.push(...source.slice(from));
  return { frames: frames.map(({ name }) => name), clips };
}
