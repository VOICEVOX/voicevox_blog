import { runCommand, withServerProcess } from "./process";
import { APP_VERSION, ENGINE_VERSION } from "@/constants";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import z from "zod";

export const editorUrl = "http://127.0.0.1:5173";
export const engineUrl = "http://127.0.0.1:50021";
// ブログの pnpm が版を切り替えて起動された場合も、エディター自身の指定を使う。
const editorEnv = { ...process.env, PNPM_CONFIG_PM_ON_FAIL: "download" };
const engineTarget = "linux-cpu-x64";

/** 公式の指定版のエンジンとブラウザー版エディターを録画中だけ起動し、停止後に録画結果の一時ディレクトリを返す。 */
export async function withRecordingServers(
  work: string,
  record: (signal: AbortSignal) => Promise<string>,
): Promise<string> {
  const controller = new AbortController();
  const { signal } = controller;
  const interrupt = (name: NodeJS.Signals): void =>
    controller.abort(new Error(`${name} を受け取り録画を中断しました`));
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);

  try {
    const engine = await prepareDependency("engine", ENGINE_VERSION, (dir) =>
      installEngine(dir, signal),
    );
    const editor = await prepareDependency("editor", APP_VERSION, (dir) =>
      installEditor(dir, signal),
    );
    const engineDir = join(engine, engineTarget);

    const take = await withServerProcess(
      {
        program: join(engineDir, "run"),
        args: ["--host=127.0.0.1", "--port=50021", "--no-use_gpu"],
        cwd: engineDir,
        env: { ...process.env, XDG_DATA_HOME: work },
      },
      `${engineUrl}/version`,
      controller,
      () =>
        withServerProcess(
          {
            program: "pnpm",
            args: [
              "run",
              "browser:serve",
              // 開発モードでは音声チャンクごとにストア全体を検査し、再生中の描画が滞る。
              "--mode=production",
              "--host=127.0.0.1",
              "--port=5173",
              "--strictPort",
            ],
            cwd: editor,
            env: {
              ...editorEnv,
              VITE_LATEST_UPDATE_INFOS_URL: `${editorUrl}/updateInfos.json`,
            },
          },
          editorUrl,
          controller,
          () => record(signal),
        ),
    );
    signal.throwIfAborted();
    return take;
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}

/** ローカルの再録画用に、インストールを終えたエンジンとエディターを版ごとに保存する。 */
async function prepareDependency(
  name: "engine" | "editor",
  version: string,
  install: (directory: string) => Promise<void>,
): Promise<string> {
  const cacheHome = process.env.XDG_CACHE_HOME;
  const cache = join(
    cacheHome != null && isAbsolute(cacheHome)
      ? cacheHome
      : join(homedir(), ".cache"),
    "voicevox-blog",
    "record-landing-movie",
  );
  const directory = join(cache, `${name}-${version}`);
  if (existsSync(directory)) {
    console.log(`${name} ${version} のキャッシュを使います`);
    return directory;
  }

  mkdirSync(cache, { recursive: true });
  using staging = mkdtempDisposableSync(join(cache, `${name}-${version}-`));
  console.log(`${name} ${version} を取得します`);
  await install(staging.path);
  renameSync(staging.path, directory);
  return directory;
}

async function installEngine(
  directory: string,
  signal: AbortSignal,
): Promise<void> {
  const base = `https://github.com/VOICEVOX/voicevox_engine/releases/download/${encodeURIComponent(ENGINE_VERSION)}`;
  const prefix = `voicevox_engine-${engineTarget}-${ENGINE_VERSION}.7z.`;
  const list = `${prefix}txt`;
  await download(directory, list, `${base}/${list}`, signal);
  const partName = z
    .string()
    .refine(
      (name) =>
        name.startsWith(prefix) && /^\d{3,}$/.test(name.slice(prefix.length)),
    );
  const parts = z
    .array(partName)
    .nonempty()
    .parse(readFileSync(join(directory, list), "utf8").trim().split(/\r?\n/));
  for (const part of parts) {
    await download(directory, part, `${base}/${part}`, signal);
  }

  await runCommand(
    { program: "7z", args: ["x", parts[0]], cwd: directory },
    signal,
  );
  for (const archive of [list, ...parts]) {
    rmSync(join(directory, archive));
  }
}

async function installEditor(
  directory: string,
  signal: AbortSignal,
): Promise<void> {
  const archive = "voicevox.tar.gz";
  const url = `https://codeload.github.com/VOICEVOX/voicevox/tar.gz/refs/tags/${encodeURIComponent(APP_VERSION)}`;
  await download(directory, archive, url, signal);
  await runCommand(
    {
      program: "tar",
      args: ["-xzf", archive, "--strip-components=1"],
      cwd: directory,
    },
    signal,
  );
  rmSync(join(directory, archive));
  copyFileSync(join(directory, ".env.example"), join(directory, ".env"));

  // Electron 向けの postinstall はブラウザー版の起動に不要。
  await runCommand(
    {
      program: "pnpm",
      args: ["install", "--frozen-lockfile", "--ignore-scripts"],
      cwd: directory,
      env: editorEnv,
    },
    signal,
  );
}

function download(
  directory: string,
  name: string,
  url: string,
  signal: AbortSignal,
): Promise<void> {
  const args = ["--disable", "-fsSL", "--retry", "2", "-o", name, url];
  return runCommand({ program: "curl", args, cwd: directory }, signal);
}
