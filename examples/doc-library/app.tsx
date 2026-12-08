import { folio, html, css } from "poetic";
import * as model from "./library.model.ts";
import { libraryStore } from "./library.store.ts";
import { Detail, DocList, Header } from "./library.tsx";

export const App = folio(({ useState }) => {
  const [state, actions] = useState(model.initial, model.actions);

  return {
    view: html(
      <body>
        <header class="sample-header">
          <h1>文書の一覧:ストア、項目ごとの props、差分の描き直し</h1>
          <p>状態はフォリオが持ち、ストアとして提供する。件数・一覧・詳細は useStore で読み、間では何も中継しない。行は一覧から props を受け取る。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Header />
          <div class="cols">
            <DocList />
            <Detail />
          </div>
        </main>
      </body>
    ),
    style: css`
      main { max-width: 960px; padding: 12px 16px; }
      .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; }
    `,
    stores: [libraryStore.from(state, actions)],
  };
});
