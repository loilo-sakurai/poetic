import { folio, html, css } from "poetic";
import { Note } from "./rich-text.tsx";

export const App = folio(() => {
  return {
    view: html(
      <body>
        <header class="sample-header">
          <h1>リッチテキストの欄:島(Island)</h1>
          <p>本文は contenteditable の島に置き、構造はブラウザが作る。ランタイムは島の中を描かず、見張りもしない。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Note />
          <p class="log">
            操作: 書式のボタンか Ctrl/⌘+B・I で書式、保存ボタンか Ctrl/⌘+S で保存、「戻す」で保存した内容に戻す。<br />
            保存した本文だけが状態に入り、localStorage に書かれます。編集欄を閉じると未保存の変更は捨てられ、開き直すと保存した本文から始まります。
          </p>
        </main>
      </body>
    ),
    style: css`
      main { max-width: 720px; padding: 12px 16px; }
      .log { margin-top: 12px; color: var(--muted); font-size: 13px; }
    `,
  };
});
