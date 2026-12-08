// Poetic の Vite プラグイン。構文の書き換えも、ビルド時の評価もしない。
// 静的な index.html は Vite がそのまま扱い、スタンザはブラウザで定義ごとに 1 回だけ描かれる(runtime.ts)。
// ここでするのは、"poetic" の import の解決と、JSX の設定(jsxImportSource: "poetic")だけ。
// 利用側の vite.config から `import { stanza } from "poetic/vite"` で読むので、型を外さずに Node が読める JS で書く
// (Node は node_modules の中の .ts を読まない)。型は vite.d.ts。

import path from "node:path";
import { fileURLToPath } from "node:url";
import { version } from "vite";

const SRC = path.dirname(fileURLToPath(import.meta.url));

/** 支える Vite の下限。Vite 7 以前は JSX を esbuild で変換するので、下の oxc の設定が効かない */
const MIN_MAJOR = 8;

/** @returns {import("vite").Plugin} */
export function stanza() {
  return {
    name: "poetic",
    enforce: "pre",
    config() {
      // 効かないまま進むと、ビルドは通り、ブラウザで React is not defined になって画面が真っ白になる。先に止める
      const major = Number(version.split(".")[0]);
      if (!(major >= MIN_MAJOR)) {
        throw new Error(`Poetic の Vite プラグインは Vite ${MIN_MAJOR} 以上が必要です(いまは ${version})。Vite 7 以前は JSX を esbuild で変換するので、Poetic の JSX の設定が効きません`);
      }
      return {
        resolve: {
          alias: [
            { find: /^poetic\/jsx-runtime$/, replacement: path.join(SRC, "jsx-runtime.ts") },
            { find: /^poetic\/jsx-dev-runtime$/, replacement: path.join(SRC, "jsx-dev-runtime.ts") },
            { find: /^poetic$/, replacement: path.join(SRC, "index.ts") },
          ],
        },
        oxc: { jsx: { runtime: "automatic", importSource: "poetic" } },
      };
    },
  };
}
