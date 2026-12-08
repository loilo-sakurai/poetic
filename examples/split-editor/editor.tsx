import { stanza, html, css } from "poetic";
import * as model from "./editor.model.ts";

/** 2 つの下書きと入れ替え操作を、同じスタンザに置く。 */
const DraftPair = stanza(({ useRef }) => {
  const draftA = useRef("textarea");
  const draftB = useRef("textarea");
  const swap = useRef("button");

  return {
    view: html(
      <div class="drafts">
        <label class="note">
          <span>下書き A</span>
          <textarea ref={draftA}></textarea>
        </label>
        <label class="note">
          <span>下書き B</span>
          <textarea ref={draftB}></textarea>
        </label>
        <div>
          <button type="button" ref={swap}>A と B を入れ替え</button>
        </div>
      </div>
    ),
    style: css`
      :scope { display: flex; gap: 8px; align-items: end; margin-top: 12px; }
      .note { display: flex; flex-direction: column; gap: 4px; flex: 1; font-size: 13px; color: var(--muted); }
      textarea { min-height: 60px; font: inherit; color: var(--text); background: var(--paper); border: 1px solid var(--border); border-radius: 6px; padding: 6px; }
    `,
    connect: ({ use, signal }) => {
      const a = use(draftA);
      const b = use(draftB);
      use(swap).addEventListener("click", () => {
        const text = a.value;
        a.value = b.value;
        b.value = text;
      }, { signal });
    },
  };
});

export const Workspace = stanza(({ useState, useRef, useEach, useDerive }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.view);
  const panes = useEach(state, model.panes, pane => pane.id);
  const area = useRef("textarea");
  const upper = useRef("button");
  const count = useRef("button");

  return {
    view: html(
      <div class="workspace">
        <div class="toolbar">
          <button type="button" onClick={actions.split}>分割</button>
          <button type="button" onClick={actions.closeFocused} disabled={view.bind.cannotClose}>閉じる</button>
          <button type="button" onClick={actions.moveLeft} disabled={view.bind.cannotMoveLeft}>← 移動</button>
          <button type="button" ref={upper}>大文字に</button>
          <button type="button" ref={count}>文字数</button>
          <span class="status">{state.bind.status}</span>
        </div>
        <div class="panes">
          {panes.map(row => (
            <section class="pane" data-focused={row.bind.focused} data-wrap={row.bind.wrap}>
              <header>
                <span class="title">{row.bind.title}</span>
                <span class="position">#<span>{row.bind.position}</span></span>
                <button type="button" onClick={actions.toggleWrap.with(row.bind.id)}>折り返し</button>
              </header>
              <textarea ref={area} aria-label="本文" onFocus={actions.focus.with(row.bind.id)}></textarea>
            </section>
          ))}
        </div>
        <DraftPair />
      </div>
    ),
    style: css`
      .toolbar { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
      .status { color: var(--muted); font-size: 13px; margin-left: auto; }
      .panes { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
      .pane { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--border); border-radius: 6px; }
      .pane[data-focused="true"] { border-color: var(--accent); }
      .pane header { display: flex; gap: 8px; align-items: center; padding: 4px 8px; background: var(--surface); font-size: 13px; }
      .position { color: var(--muted); margin-right: auto; }
      .pane textarea { flex: 1; min-height: 160px; border: 0; padding: 8px; font: inherit; background: var(--paper); color: inherit; resize: none; white-space: pre; }
      .pane[data-wrap="true"] textarea { white-space: pre-wrap; }
    `,
    connect: ({ use, signal }) => {
      const live = use(actions);
      const current = use(state);
      const rows = use(panes);
      const focusedField = () => rows.ref(current.get().focused, area);
      use(upper).addEventListener("click", () => {
        const field = focusedField();
        if (!field) return;
        const { value } = field;
        const start = field.selectionStart ?? 0;
        const end = field.selectionEnd ?? 0;
        const [from, to] = start === end ? [0, value.length] : [start, end];
        field.value = value.slice(0, from) + value.slice(from, to).toUpperCase() + value.slice(to);
        field.setSelectionRange(from, to);
        field.focus();
      }, { signal });
      use(count).addEventListener("click", () => {
        const field = focusedField();
        if (!field) return live.report("ペインがありません");
        const text = field.value;
        const lines = text === "" ? 0 : text.split("\n").length;
        live.report(`${[...text].length} 文字 / ${lines} 行`);
      }, { signal });
    },
  };
});
