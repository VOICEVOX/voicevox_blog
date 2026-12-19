import { execFileSync } from "node:child_process";
import z from "zod";

const mora = z.object({
  text: z.string(),
  consonant_length: z.number().nonnegative().nullish(),
  vowel_length: z.number().nonnegative(),
});

const audioQuery = z.object({
  accent_phrases: z
    .array(
      z.object({
        moras: z.array(mora).min(1),
        pause_mora: z
          .object({ vowel_length: z.number().nonnegative() })
          .nullish(),
      }),
    )
    .min(1),
  prePhonemeLength: z.number().nonnegative(),
  speedScale: z.number().positive(),
  pauseLengthScale: z.number().positive(),
});

export type SpeechClip = { pcm: Buffer; begin: number; end: number };
export const speechSampleRate = 24_000;
export const movieSampleRate = 48_000;
const speechDelay = 0.08;
const lead = Math.round(speechDelay * speechSampleRate);
const speechThreshold = 150;
const bytesPerSample = 4;

const pcmPacket = z.object({
  rate: z.literal(speechSampleRate),
  data: z.instanceof(Uint8Array),
});

/** 句の開始時刻と「ダウンロード」の「ロー」の開始時刻を音声クエリから求める。 */
export function phraseTimes(input: unknown): {
  offsets: number[];
  downloadRo: number | undefined;
} {
  const query = audioQuery.parse(input);
  let time = query.prePhonemeLength;
  let downloadRo: number | undefined;
  let reading = "";
  const offsets = query.accent_phrases.map((phrase, index) => {
    const start = index === 0 ? 0 : time / query.speedScale;
    for (const item of phrase.moras) {
      const consonant = item.consonant_length ?? 0;
      reading = (reading + item.text).slice(-4);
      if (reading === "ダウンロ") {
        downloadRo = (time + consonant) / query.speedScale;
      }
      time += consonant + item.vowel_length;
    }

    if (phrase.pause_mora != null) {
      time += phrase.pause_mora.vowel_length * query.pauseLengthScale;
      reading = "";
    }
    return start;
  });
  return { offsets, downloadRo };
}

/** ブラウザーで再生した PCM の発声範囲を特定する。 */
export function prepareSpeech(packet: unknown): SpeechClip {
  const { data } = pcmPacket.parse(packet);
  const pcm = Buffer.from(data);
  return { pcm, ...speechBounds(pcm) };
}

function isVoicedSample(pcm: Buffer, offset: number): boolean {
  return (
    Math.abs(pcm.readInt16LE(offset)) > speechThreshold ||
    Math.abs(pcm.readInt16LE(offset + 2)) > speechThreshold
  );
}

function skipSilence(pcm: Buffer, offset: number, end: number): number {
  while (offset < end && !isVoicedSample(pcm, offset)) {
    offset += bytesPerSample;
  }
  return offset;
}

function speechBounds(pcm: Buffer): { begin: number; end: number } {
  const begin = skipSilence(pcm, 0, pcm.length);
  if (begin === pcm.length) {
    throw new Error("再生した音声が無音です");
  }

  let end = pcm.length;
  while (!isVoicedSample(pcm, end - bytesPerSample)) {
    end -= bytesPerSample;
  }
  return { begin: begin / bytesPerSample, end: end / bytesPerSample };
}

function speechOrigin(start: number, begin: number): number {
  return Math.round(start * speechSampleRate) + lead - begin;
}

/** 映像の再生開始時刻から音声の配置を秒単位で求める。 */
export function speechTiming(
  { pcm, begin, end }: SpeechClip,
  start: number,
): { origin: number; duration: number; speechEnd: number } {
  const origin = speechOrigin(start, begin);
  return {
    origin: origin / speechSampleRate,
    duration: pcm.length / bytesPerSample / speechSampleRate,
    speechEnd: (origin + end) / speechSampleRate,
  };
}

/** 映像の再生開始から 80 ミリ秒後に発声するように音声を並べる。 */
export function mixSpeech(
  clips: (SpeechClip & { start: number })[],
  duration: number,
): Buffer {
  const tail = Math.round(0.12 * speechSampleRate);
  const mix = Buffer.alloc(
    Math.round(duration * speechSampleRate) * bytesPerSample,
  );
  let lastEnd = 0;

  for (const { pcm, begin, end, start } of clips) {
    const origin = speechOrigin(start, begin);
    const first = Math.max(0, begin - lead);
    const last = Math.min(pcm.length / bytesPerSample, end + tail);
    const position = origin + first;
    const nextEnd = origin + last;
    if (position < lastEnd || nextEnd * bytesPerSample > mix.length) {
      throw new Error("音声の配置が映像の再生区間に収まりません");
    }
    pcm.copy(
      mix,
      position * bytesPerSample,
      first * bytesPerSample,
      last * bytesPerSample,
    );
    lastEnd = nextEnd;
  }
  return mix;
}

/** AAC の発声回数と再生開始からの間隔を検証する。 */
export function verifyAudio(movie: string, starts: number[]): void {
  const pcm = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      movie,
      "-ac",
      "2",
      "-ar",
      String(movieSampleRate),
      "-f",
      "s16le",
      "pipe:1",
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const spoken = speechStarts(pcm);
  if (spoken.length !== starts.length) {
    throw new Error(
      `音声で ${starts.length} 回の発声を特定できませんでした。検出回数 ${spoken.length}`,
    );
  }
  const delays = spoken.map((start, index) => start - starts[index]);
  const intervals = delays.map((delay) => delay.toFixed(3)).join(", ");
  if (delays.some((delay) => Math.abs(delay - speechDelay) > 0.035)) {
    throw new Error(
      `発声が映像の再生開始と同期していません。差 ${intervals} 秒`,
    );
  }

  console.log(`発声までの間隔 ${intervals} 秒`);
}

function speechStarts(pcm: Buffer): number[] {
  const blocksPerSecond = 100;
  const block = (movieSampleRate / blocksPerSecond) * bytesPerSample;
  const starts: number[] = [];
  let span: { begin: number; last: number; count: number } | undefined;

  for (let offset = 0; offset + block <= pcm.length; offset += block) {
    const end = offset + block;
    if (skipSilence(pcm, offset, end) === end) {
      continue;
    }

    if (span == null || offset - span.last > 65 * block) {
      span = { begin: offset, last: offset, count: 0 };
    }
    span.last = offset;
    span.count++;
    if (span.count === 8) {
      starts.push(span.begin / block / blocksPerSecond);
    }
  }
  return starts;
}
