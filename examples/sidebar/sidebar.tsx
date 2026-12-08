import { stanza, html, css, type Props } from "poetic";
import { sidebarChannel } from "./sidebar.channel.ts";

interface SidebarProps {
  startResize: () => void;
  previewResize: (width: number) => void;
  finishResize: () => void;
  resetWidth: () => void;
  nudge: (delta: number) => void;
}

/** サイドバー本体と、幅を変えるつまみ。 */
export const Sidebar = stanza(({ useRef }, props: Props<SidebarProps>) => {
  const sidebar = useRef("aside");
  const resizer = useRef("div");

  return {
    view: html(
      <aside class="sidebar" aria-label="サイドバー" ref={sidebar}>
        <div class="sidebar-body">
          <ul>
            <li>メモ 1</li>
            <li>メモ 2</li>
            <li>メモ 3</li>
          </ul>
        </div>
        <div
          class="resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="サイドバーの幅"
          tabindex={0}
          title="ドラッグで幅を変更(ダブルクリックで元に戻す、←→キーでも変更)"
          ref={resizer}
          onDblClick={props.resetWidth}
        />
      </aside>
    ),
    style: css`
      :scope { position: relative; border-right: 1px solid var(--border); min-height: 0; }
      ${sidebarChannel.is("open", false)} { display: none; }
      .sidebar-body { height: 100%; overflow: auto; padding: 12px; }
      ul { margin: 0; padding-left: 18px; }
      .resizer { position: absolute; z-index: 1; top: 0; right: -4px; width: 7px; height: 100%; cursor: col-resize; }
      .resizer:hover, ${sidebarChannel.is("resizing", true)} .resizer { background: var(--accent-soft); }
    `,
    connect: ({ use, signal }) => {
      const aside = use(sidebar);
      const handle = use(resizer);
      const live = use(props);

      let dragPointer: number | null = null;
      handle.addEventListener("pointerdown", event => {
        event.preventDefault();
        if (dragPointer !== null && handle.hasPointerCapture(dragPointer)) return;
        live.finishResize();
        handle.setPointerCapture(event.pointerId);
        dragPointer = event.pointerId;
        live.startResize();
      }, { signal });
      handle.addEventListener("pointermove", event => {
        if (event.pointerId !== dragPointer || !handle.hasPointerCapture(event.pointerId)) return;
        live.previewResize(event.clientX - aside.getBoundingClientRect().left);
      }, { signal });
      const finishResize = (event: PointerEvent) => {
        if (event.pointerId !== dragPointer) return;
        dragPointer = null;
        live.finishResize();
      };
      handle.addEventListener("pointerup", finishResize, { signal });
      handle.addEventListener("pointercancel", finishResize, { signal });
      handle.addEventListener("lostpointercapture", finishResize, { signal });

      handle.addEventListener("keydown", event => {
        const step = ({ ArrowLeft: -16, ArrowRight: 16 } as Record<string, number>)[event.key];
        if (!step) return;
        event.preventDefault();
        live.nudge(step);
      }, { signal });

    },
  };
});

/** 本文の上の操作ボタン。 */
export const Toolbar = stanza((_, props: Props<{
  open: boolean;
  toggle: () => void;
  reset: () => void;
}>) => {
  return {
    view: html(
      <div class="actions">
        <button type="button" aria-pressed={props.bind.open} title="サイドバーを開閉(⌘B / Ctrl+B)" onClick={props.toggle}>サイドバー</button>
        <button type="button" onClick={props.reset}>保存した状態を消す</button>
      </div>
    ),
    style: css`:scope { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }`,
  };
});
