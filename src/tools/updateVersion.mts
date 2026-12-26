/**
 * このブログからダウンロードするVOICEVOXのバージョンを更新するスクリプト。
 * 複数箇所に書かれているバージョンを書き換える必要があり、それを一括で行える。
 */
import fs from "fs";
import { parseArgs } from "node:util";

const argv = parseArgs({
  options: {
    editor_version: { type: "string" },
    engine_version: { type: "string" },
    resource_version: { type: "string" },
    nemo_version: { type: "string" },
  },
}).values;
const {
  editor_version: editorVersion,
  engine_version: engineVersion,
  resource_version: resourceVersion,
  nemo_version: nemoVersion,
} = argv;

function updateFile(path: string, before: RegExp, after: string) {
  if (!fs.existsSync(path)) {
    throw new Error(`ファイルが存在しません: パス "${path}"`);
  }

  const file = fs.readFileSync(path, "utf-8");
  if (!before.test(file)) {
    throw new Error(
      `置き換え対象が存在しません: パス "${path}": 正規表現 "${before}"`,
    );
  }

  const updated = file.replace(before, after);
  fs.writeFileSync(path, updated);
}

console.log(`editor_version: ${editorVersion}`);
console.log(`engine_version: ${engineVersion}`);
console.log(`resource_version: ${resourceVersion}`);
console.log(`nemo_version: ${nemoVersion}`);

// README.md
if (editorVersion != undefined) {
  updateFile(
    "./README.md",
    /EDITOR_VERSION=".*?"/,
    `EDITOR_VERSION="${editorVersion}"`,
  );
  updateFile(
    "./README.md",
    /editor_tag=".*?"/,
    `editor_tag="${editorVersion}"`,
  );
}
if (engineVersion != undefined) {
  updateFile(
    "./README.md",
    /ENGINE_VERSION=".*?"/,
    `ENGINE_VERSION="${engineVersion}"`,
  );
  updateFile(
    "./README.md",
    /engine_tag=".*?"/,
    `engine_tag="${engineVersion}"`,
  );
}
if (resourceVersion != undefined) {
  updateFile(
    "./README.md",
    /RESOURCE_VERSION=".*?"/,
    `RESOURCE_VERSION="${resourceVersion}"`,
  );
  updateFile(
    "./README.md",
    /resource_tag=".*?"/,
    `resource_tag="${resourceVersion}"`,
  );
}
if (nemoVersion != undefined) {
  updateFile(
    "./README.md",
    /NEMO_VERSION=".*?"/,
    `NEMO_VERSION="${nemoVersion}"`,
  );
}

// src/constants/index.ts
if (editorVersion != undefined) {
  updateFile(
    "./src/constants/index.ts",
    /export const APP_VERSION = ".*?"/,
    `export const APP_VERSION = "${editorVersion}"`,
  );
}
if (engineVersion != undefined) {
  updateFile(
    "./src/constants/index.ts",
    /export const ENGINE_VERSION = ".*?"/,
    `export const ENGINE_VERSION = "${engineVersion}"`,
  );
}
if (nemoVersion != undefined) {
  updateFile(
    "./src/constants/index.ts",
    /export const NEMO_VERSION = ".*?"/,
    `export const NEMO_VERSION = "${nemoVersion}"`,
  );
}
