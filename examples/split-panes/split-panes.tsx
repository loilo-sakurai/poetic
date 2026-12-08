import { stanza, html, css } from "poetic";
import * as model from "./panes.model.ts";

/**
 * 分割ペイン。分割の木から、ペインと境界線を「平らな一覧」として作り、位置は data-* から CSS が決める。
 * 分割の箱を作らないので、木を変えてもペインの要素は DOM の中で動かない(入力中の文字・カーソル・スクロールが残る)。
 */
export const SplitPanes = stanza(({ useState, useRef, useEach, useDerive }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, st => ({ tree: model.describe(st) }));
  // 学習用の表示:ペインの要素を作った回数と、既存の要素を DOM から外して付け直した回数
  const [stats, count] = useState(
    { created: model.panes(model.initial).length, detached: 0 },
    { add: (st, created: number, detached: number) => ({ created: st.created + created, detached: st.detached + detached }) },
  );
  const area = useRef("div");
  const paneLayer = useRef("div");
  const dividerLayer = useRef("div");
  const panes = useEach(state, model.panes, pane => pane.id);
  const dividers = useEach(state, model.dividers, divider => divider.id);

  return {
    view: html(
      <div class="split-panes">
        <div class="toolbar">
          <button type="button" onClick={actions.splitRow}>右に分割</button>
          <button type="button" onClick={actions.splitColumn}>下に分割</button>
          <button type="button" onClick={actions.close}>操作対象を閉じる</button>
          <output>ペイン要素を作った回数: <span>{stats.bind.created}</span> / 既存のペインを外して付け直した回数: <span>{stats.bind.detached}</span></output>
        </div>
        <div class="area" ref={area}>
          <div class="panes" ref={paneLayer}>
            {panes.map(pane => (
              <section
                class="pane"
                data-x={pane.bind.x} data-y={pane.bind.y} data-w={pane.bind.w} data-h={pane.bind.h}
                data-active={pane.bind.active}
                onFocusIn={actions.setActive.with(pane.bind.id)}
                onPointerDown={actions.setActive.with(pane.bind.id)}
              >
                <div class="pane-header"><span>{pane.bind.label}</span></div>
                <textarea aria-label={pane.bind.label} focus={pane.bind.active}>{pane.bind.text}</textarea>
              </section>
            ))}
          </div>
          <div class="dividers" ref={dividerLayer}>
            {dividers.map(divider => (
              <div
                class="divider"
                role="separator"
                aria-label="ペインの境界"
                tabindex={0}
                aria-orientation={divider.bind.orientation}
                data-direction={divider.bind.direction}
                data-dragging={divider.bind.dragging}
                data-x={divider.bind.x} data-y={divider.bind.y} data-w={divider.bind.w} data-h={divider.bind.h}
                onDblClick={actions.resetRatio.with(divider.bind.id)}
              />
            ))}
          </div>
        </div>
        <pre class="dom-view">{view.bind.tree}</pre>
      </div>
    ),
    // 位置は data-* の数値を attr() で読む(型付きの attr() は Chrome 133 以降)
    style: css`
      :scope { display: grid; grid-template-rows: auto 1fr auto; min-height: 0; }
      .toolbar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; padding: 8px 16px; border-bottom: 1px solid var(--border); }
      output { color: var(--muted); font-size: 13px; }
      .area { position: relative; min-height: 0; }
      .panes, .dividers { position: absolute; inset: 0; }
      .dividers { pointer-events: none; }
      .pane, .divider {
        position: absolute;
        --x: attr(data-x type(<number>), 0);
        --y: attr(data-y type(<number>), 0);
        --w: attr(data-w type(<number>), 1);
        --h: attr(data-h type(<number>), 1);
      }
      .pane {
        left: calc(var(--x) * 100% + 3px); top: calc(var(--y) * 100% + 3px);
        width: calc(var(--w) * 100% - 6px); height: calc(var(--h) * 100% - 6px);
        display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: 4px; overflow: hidden;
      }
      .pane-header { display: flex; gap: 6px; align-items: center; padding: 4px 8px; border-bottom: 1px solid var(--border); font-size: 12px; color: var(--muted); }
      .pane[data-active="true"] .pane-header { color: var(--accent); background: var(--accent-soft); }
      textarea { flex: 1; resize: none; border: 0; padding: 8px; font: inherit; color: inherit; background: transparent; }
      textarea:focus { outline: none; }
      .divider { pointer-events: auto; }
      .divider[data-direction="row"] {
        left: calc(var(--x) * 100% - 3px); top: calc(var(--y) * 100%);
        width: 6px; height: calc(var(--h) * 100%); cursor: col-resize;
      }
      .divider[data-direction="column"] {
        left: calc(var(--x) * 100%); top: calc(var(--y) * 100% - 3px);
        width: calc(var(--w) * 100%); height: 6px; cursor: row-resize;
      }
      .divider:hover, .divider[data-dragging="true"] { background: var(--accent); }
    `,
    // 分割や閉じるで操作対象が変わったら、そのペインの入力欄にフォーカスが移る(textarea の focus の束縛)
    connect: ({ use, signal, unsafeElement }) => {
      const areaBox = use(area);
      const layer = use(dividerLayer);
      const live = use(actions);
      const current = use(state);
      const lines = use(dividers);

      // 境界線のドラッグ:ポインタの位置を、分割した領域に対する比率にする
      let drag: { id: string; pointer: number } | null = null;
      layer.addEventListener("pointerdown", event => {
        const id = lines.keyOf(event);
        if (!id) return;
        event.preventDefault();
        lines.element(id)!.setPointerCapture(event.pointerId);
        drag = { id, pointer: event.pointerId };
        live.startDrag(id);
      }, { signal });
      layer.addEventListener("pointermove", event => {
        if (!drag || event.pointerId !== drag.pointer) return;
        const rect = model.splitRect(current.get(), drag.id);
        if (!rect) return;
        const box = areaBox.getBoundingClientRect();   // レイアウトはブラウザが持つ状態なので読んでよい
        const ratio = rect.direction === "row"
          ? (event.clientX - box.left - rect.x * box.width) / (rect.w * box.width)
          : (event.clientY - box.top - rect.y * box.height) / (rect.h * box.height);
        live.setRatio(drag.id, ratio);
      }, { signal });
      const release = () => {
        if (!drag) return;
        drag = null;
        live.endDrag();
      };
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) layer.addEventListener(type, release, { signal });

      // 学習用の表示:DOM の変化を観察して数え、数は状態に入れる(観察は読むだけなので生の要素を使う)
      const counter = use(count);
      const container = unsafeElement(use(paneLayer));
      const seen = new WeakSet<Node>(container.children);
      const observer = new MutationObserver(records => {
        let created = 0;
        let detached = 0;
        for (const record of records) {
          for (const node of record.removedNodes) if (node instanceof Element && node.isConnected) detached++;
          for (const node of record.addedNodes) if (node instanceof Element && node.hasAttribute("data-key") && !seen.has(node)) { seen.add(node); created++; }
        }
        if (created || detached) counter.add(created, detached);
      });
      observer.observe(container, { childList: true });
      signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    },
  };
});
