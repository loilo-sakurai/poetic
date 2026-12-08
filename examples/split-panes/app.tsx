import { folio, html, css } from "poetic";
import { SplitPanes } from "./split-panes.tsx";

export const App = folio(() => {
  return {
    view: html(
      <body>
        <header class="sample-header">
          <h1>分割ペイン:分割の木を平らな一覧で描く</h1>
          <p>分割の木から、ペインと境界線を平らな一覧として描き、位置は data-* から CSS が決める。箱を作らないので、ペインの要素は動かない。<a href="/index.html">一覧へ</a></p>
        </header>
        <SplitPanes />
      </body>
    ),
    style: css`
      :scope { display: grid; grid-template-rows: auto 1fr; height: 100vh; }
    `,
  };
});
