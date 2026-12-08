import { folio, html, css } from "poetic";
import { sidebarChannel } from "./sidebar.channel.ts";
import { persisted } from "../support.ts";
import { DomView } from "./dom-view.tsx";
import * as model from "./sidebar.model.ts";
import { Sidebar, Toolbar } from "./sidebar.tsx";

export const App = folio(({ useState, useDerive }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const layout = useDerive(state, st => st.layout);

  return {
    view: html(
      <body>
        <header class="sample-header">
          <h1>サイドバー</h1>
          <p>ページが開閉と幅を持ち、チャネルを通して CSS に渡します。<a href="/index.html">一覧へ</a></p>
        </header>
        <Sidebar
          startResize={actions.startResize}
          previewResize={actions.previewResize}
          finishResize={actions.finishResize}
          resetWidth={actions.resetWidth}
          nudge={actions.nudge}
        />
        <main>
          <h2 class="main-title">本文</h2>
          <Toolbar open={layout.bind.open} toggle={actions.toggle} reset={actions.reset} />
          <p>境界をドラッグすると幅が変わり、離すとその幅が保存されます。</p>
          <p>再読み込みしても、開閉と幅は localStorage から復元されます。下の欄に、いま &lt;html&gt; に書かれている内容が出ます。</p>
        </main>
        <DomView />
      </body>
    ),
    style: css`
      :scope {
        --left-size: ${sidebarChannel.var("width")};
        display: grid;
        grid-template-columns: var(--left-size) 1fr;
        grid-template-rows: auto 1fr auto;
        height: 100vh;
      }
      ${sidebarChannel.is("open", false)} { --left-size: 0px; }
      ${sidebarChannel.is("resizing", true)} { cursor: col-resize; user-select: none; }
      ${sidebarChannel.is("open", false)} .main-title::before { content: "(サイドバーは閉じています) "; color: var(--muted); }
      .sample-header { grid-column: 1 / -1; }
      main { padding: 12px 16px; overflow: auto; }
      .main-title { font-size: 15px; margin: 0 0 8px; }
    `,
    connect: ({ use, signal }) => {
      const live = use(actions);
      const saved = persisted<unknown>(localStorage, "poetic-stanza-01-sidebar", null);
      live.restore(saved.read());
      use(layout).subscribe(saved.write, { signal });

      window.addEventListener("keydown", event => {
        if (event.isComposing || document.querySelector("dialog[open]")) return;
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
          event.preventDefault();
          live.toggle();
        }
      }, { signal });
    },
    channels: [sidebarChannel.from(state, st => ({
      open: st.layout.open,
      width: st.drag?.width ?? st.layout.width,
      resizing: st.drag !== null,
    }))],
  };
});
