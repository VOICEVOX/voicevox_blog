import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

type Command = {
  program: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
};
type ExitStatus = { code: number | null; signal: NodeJS.Signals | null };

/** コマンドを実行し、正常終了を待つ。 */
export async function runCommand(
  command: Command,
  signal: AbortSignal,
): Promise<void> {
  await withProcess(command, signal, async (exited) => {
    const status = await exited;
    signal.throwIfAborted();
    if (status.code !== 0) {
      throw exitError(command, status);
    }
  });
}

/** サーバーの HTTP 応答を待ち、処理が終わるまで稼働を監視する。 */
export async function withServerProcess<T>(
  command: Command,
  url: string,
  controller: AbortController,
  run: () => Promise<T>,
): Promise<T> {
  const { signal } = controller;
  signal.throwIfAborted();
  const { port, hostname } = new URL(url);
  const listener = createServer().listen(Number(port), hostname);
  await once(listener, "listening");
  await listener[Symbol.asyncDispose]();

  console.log(`${url} でサーバーを起動します`);
  return withProcess(command, signal, async (exited) => {
    let running = true;
    const abort = (error: unknown): void => {
      if (running) {
        controller.abort(error);
      }
    };
    void exited.then((status) => abort(exitError(command, status)), abort);

    try {
      await waitForResponse(url, signal);
      signal.throwIfAborted();
      return await run();
    } finally {
      running = false;
    }
  });
}

async function withProcess<T>(
  { program, args, cwd, env }: Command,
  signal: AbortSignal,
  run: (exited: Promise<ExitStatus>) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  const child = spawn(program, args, {
    cwd,
    env,
    stdio: "inherit",
    detached: true,
  });
  const exited = new Promise<ExitStatus>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });

  const signalGroup = (name: NodeJS.Signals): void => {
    if (child.pid == null) {
      return;
    }
    try {
      process.kill(-child.pid, name);
    } catch (error) {
      if (
        !(error instanceof Error && "code" in error && error.code === "ESRCH")
      ) {
        throw error;
      }
    }
  };

  const kill = (): void => signalGroup("SIGKILL");
  signal.addEventListener("abort", kill, { once: true });
  // Playwright が SIGINT で process.exit を呼ぶと finally を通らない。
  process.on("exit", kill);
  try {
    return await run(exited);
  } finally {
    signal.removeEventListener("abort", kill);
    const killTimer = setTimeout(kill, 3000).unref();
    try {
      signalGroup("SIGTERM");
      await exited;
    } finally {
      clearTimeout(killTimer);
      process.off("exit", kill);
      kill();
    }
  }
}

function exitError(command: Command, { code, signal }: ExitStatus): Error {
  return new Error(
    `${command.program} が終了しました。終了コード ${code}、シグナル ${signal}`,
  );
}

async function waitForResponse(
  url: string,
  signal: AbortSignal,
): Promise<void> {
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
      });
      await response.body?.cancel();
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} が返りました`);
      }
      console.log(`${url} の応答を確認しました`);
      return;
    } catch (error) {
      signal.throwIfAborted();
      if (Date.now() >= deadline) {
        throw new Error(`${url} の応答を確認できませんでした`, {
          cause: error,
        });
      }
    }
    await delay(500, undefined, { signal });
  }
}
