import { stanza, html, css, type Props } from "poetic";
import { AppearancePanel, FontPreview, GeneralPanel, ShortcutsPanel } from "./panels.tsx";
import * as model from "./settings.model.ts";

/**
 * 開いているタブのパネルだけを置き、再表示するときに使う状態は設定側が持つ。
 * 配色と文字の大きさはページから受け取る。
 */
export const Settings = stanza(({ useState, useRef, useDerive }, props: Props<model.Appearance & {
  setMode: (mode: model.Mode) => void;
  setFontSize: (size: number) => void;
}>) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.view);
  const dialog = useRef("dialog");

  return {
    view: html(
      <div class="settings">
        <button type="button" onClick={actions.open}>設定を開く</button>
        <dialog aria-label="設定" ref={dialog}>
          <nav class="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={view.bind.isGeneral} onClick={actions.showGeneral}>一般</button>
            <button type="button" role="tab" aria-selected={view.bind.isAppearance} onClick={actions.showAppearance}>見た目</button>
            <button type="button" role="tab" aria-selected={view.bind.isShortcuts} onClick={actions.showShortcuts}>ショートカット</button>
          </nav>
          <GeneralPanel present={view.bind.generalOpen} visits={state.bind.generalVisits} visit={actions.visitGeneral} />
          <AppearancePanel present={view.bind.appearanceOpen} mode={props.bind.mode} fontSize={props.bind.fontSize} setMode={props.setMode} setFontSize={props.setFontSize} />
          <FontPreview present={view.bind.appearanceOpen} />
          <ShortcutsPanel present={view.bind.shortcutsOpen} shortcuts={state.bind.shortcuts} setCombo={actions.setCombo} />
          <footer><button type="button" onClick={actions.close}>閉じる</button></footer>
        </dialog>
      </div>
    ),
    style: css`
      dialog { width: min(520px, 90vw); border: 1px solid var(--border); border-radius: 10px; padding: 16px; background: var(--paper); color: var(--text); }
      .tabs { display: flex; gap: 4px; margin-bottom: 12px; border-bottom: 1px solid var(--border); }
      .tabs button { border: 0; border-radius: 6px 6px 0 0; background: none; }
      .tabs button[aria-selected="true"] { background: var(--accent-soft); color: var(--accent); }
      footer { display: flex; justify-content: flex-end; margin-top: 16px; }
    `,
    connect: ({ use, signal }) => {
      const box = use(dialog);
      const current = use(state);
      const live = use(actions);
      // 開閉はブラウザの <dialog> に任せ、状態と揃える。Esc で閉じたときも状態に戻す
      current.subscribe(st => {
        if (st.open && !box.open) box.showModal();
        if (!st.open && box.open) box.close();
      }, { signal });
      box.addEventListener("close", () => live.close(), { signal });
    },
  };
});
