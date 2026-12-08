import { folio, html, css } from "poetic";
import { Reader } from "./reader.tsx";

export const App = folio(() => {
  return {
    view: html(
      <body>
        <header class="sample-header">
          <h1>非同期の操作と名前付きの引数:useTask と .with({"{ … }"})</h1>
          <p>アクションは純粋なまま、非同期の処理は useTask で宣言し、結果を done のアクションで状態に入れる。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Reader />
          <p class="log">
            文書をクリックでプレビュー、ダブルクリックで固定して開きます(.with({"{ id, pin }"}))。素早く別の文書を開くと、前の読み込みは取り消されます(replace)。<br />
            保存を続けて押すと順に行い(queue)、送信の二度押しは捨てます(drop)。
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
