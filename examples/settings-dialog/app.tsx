import { folio, html, css } from "poetic";
import { settingsChannel } from "./settings.channel.ts";
import { appearanceActions, appearanceInitial } from "./settings.model.ts";
import { Settings } from "./settings.tsx";

export const App = folio(({ useState }) => {
  const [appearance, actions] = useState(appearanceInitial, appearanceActions);

  return {
    view: html(
      <body>
        <header class="sample-header">
          <h1>設定ダイアログ</h1>
          <p>選んだタブのパネルだけを表示します。<a href="/index.html">一覧へ</a></p>
        </header>
        <main>
          <Settings mode={appearance.bind.mode} fontSize={appearance.bind.fontSize} setMode={actions.setMode} setFontSize={actions.setFontSize} />
          <article class="preview">
            <h2>本文</h2>
            <p>設定の「見た目」で変えた配色と文字の大きさが、この本文にも反映されます。</p>
          </article>
        </main>
      </body>
    ),
    style: css`
      main { max-width: 720px; padding: 12px 16px; }
      .preview { margin-top: 16px; padding: 12px 16px; border: 1px solid var(--border); border-radius: 8px; font-size: ${settingsChannel.var("fontSize")}; }
      ${settingsChannel.is("mode", "dark")} .preview { background: #1d1d1d; color: #eee; }
    `,
    channels: [settingsChannel.from(appearance, st => ({ mode: st.mode, fontSize: st.fontSize }))],
  };
});
