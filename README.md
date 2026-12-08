# Poetic

コーディングエージェントのために設計された、可読性とパフォーマンスの高い、Web標準フロントエンド。

UI の単位 **stanza** は、HTML・CSS・振る舞いを 1 つの TSX にまとめる。テンプレートはブラウザで定義ごとに 1 回だけ作り、インスタンスはそれを複製して、状態を `data-*` 属性と CSS 変数に書き込む。

入口はフォリオ(folio。文書に 1 つのルートスタンザ)だけで、部分導入も全体導入も同じ手順で入れる。`folio(…)` で定義し、`createRoot` で起動し、戻り値の `mount()` で置き場所ごとにスタンザを置く。全体導入では `view` で `<body>` を引き継ぎ(`createRoot(App, document.body)`)、根の直下と `<Attach to>` にも足せる。部分導入では `view` を書かず(`createRoot(App)`)、既存のコードが持つ状態を `store.from(LiveValue, …)` でストアにする。文書は静的な `index.html` のままで、それ以外の DOM は管理しないので、全体を書き直さずに導入できる。[フォリオ](RULES.md#9-フォリオ)

スタンザは `.stanza.tsx` で `export const X = stanza(({ useState }) => ({ view: html(<div>…</div>), style, connect }))` と定義する。道具は定義関数の引数で受け取り、マークアップ・CSS・振る舞いは返す欄に書く。親から値や操作を受け取る場合は第 2 引数に `Props<…>` を指定し、親の JSX で `<Child … />` として配置する。Vite のプラグインは構文を書き換えない。[スタンザの書き方](RULES.md#3-スタンザの形)

## 構成

| 場所 | 中身 |
|---|---|
| [RULES.md](RULES.md) | スタンザを書く人のための規則 |
| `src/` | ランタイム(`import … from "poetic"`)と Vite のプラグイン(`import { stanza } from "poetic/vite"`) |
| `examples/` | 例(サイドバー、キー付きの一覧、分割ペイン、設定ダイアログ、ファイルツリー、種類の混ざったタブ、分割エディタ、文書の一覧、リッチテキストの欄、枠と中身、アニメーションの名前、非同期の操作、既存のコードに足す) |
| `notes/` | 設計のノート。未決は [notes/stanza/open-questions.md](notes/stanza/open-questions.md)、経緯は [notes/stanza/log.md](notes/stanza/log.md)([notes/README.md](notes/README.md)) |

## 使い方

```bash
npm run serve
```

http://127.0.0.1:4310/ で例の一覧が開く。

```bash
npm run build
```

`dist/` に静的な HTML・CSS・JS を出力する。型検査は `npm run typecheck`、テストは `npm test`。

## 別のプロジェクトで使う

npm には公開していないので、GitHub から入れる。コミットを固定して入れる。

```bash
npm install github:keroxp/poetic#<コミットの SHA>
```

パッケージは TypeScript のソースのまま(`exports` は `src/*.ts` を指す)なので、Vite のように .ts を変換するバンドラで使う。**Vite 8 以上が必要**(Vitest は Vite 8 の上で動くもの)。Vite 7 以前は JSX を esbuild で変換し、プラグインの JSX の設定が効かないので、プラグインが起動時に例外にする。

```ts
// vite.config.ts
import { defineConfig } from "vite";
import { stanza } from "poetic/vite";

export default defineConfig({ plugins: [stanza()] });
```

```jsonc
// tsconfig.json の compilerOptions
"moduleResolution": "bundler",
"allowImportingTsExtensions": true,
"jsx": "react-jsx",
"jsxImportSource": "poetic"
```

- 型検査では Poetic のソースも利用側の設定で検査される。`strict` を前提に書いてある。
- `.stanza.tsx` は Node の `--test` では読めない(JSX を変換しない)。Node で動かすテストが import するファイルと、スタンザのファイルを分ける。
- DOM の要るテスト(`mount` / `createRoot`)は、[src/testing/dom.ts](src/testing/dom.ts)(happy-dom。配布物には入らない)を**最初に import** して書く。これが DOM と開発時の見張り(`DEV`、[src/env.ts](src/env.ts))を用意する。順序の約束と手本は [src/runtime.test.ts](src/runtime.test.ts)。
- フォリオを書かずにスタンザを置くテストは、[src/testing/mount.ts](src/testing/mount.ts) の `mount` / `provide` を使う(テストごとに `view` のないフォリオを起動する)。
- テストで作った `mount` / `createRoot` / `provide` の戻り値は `track(…)` に渡す。`afterEach` で止めて、`<body>` を空にする(`createRoot` は文書に 1 つなので、止め忘れると次のテストが落ちる)。
- 小道具は `host()`、`click` / `fire` / `input`、`flush()`、`deferred()`、`live()`、`captureErrors()`、`assertDev()`。使い方は dom.ts の冒頭に書いてある。
- 定義の登録はファイル内で残る。`useStore` するスタンザを mount したファイルの後では、`createRoot` のフォリオも同じストアを提供する必要がある(ストアのテストと `createRoot` のテストはファイルを分ける)。`createRoot` が途中で例外になるテストはファイルの最後に置く。
