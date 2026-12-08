import { stanza, html, Slot, css, type Props } from "poetic";
import * as model from "./board.model.ts";

/**
 * 開閉する枠。中身(children)を知らない。開閉の状態だけを持ち、差し込み口の要素(.body)を CSS で隠す。
 * 枠の CSS は差し込み口の要素までしか届かず、中身には届かない。
 */
export const Collapsible = stanza(({ useState }, props: Props<{ title: string }>) => {
  const [state, actions] = useState({ open: true }, { toggle: st => ({ open: !st.open }) });

  return {
    view: html(
      <section class="collapsible" data-open={state.bind.open}>
        <button type="button" aria-expanded={state.bind.open} onClick={actions.toggle}>{props.bind.title}</button>
        <Slot class="body" />
      </section>
    ),
    style: css`
      :scope { border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
      button { display: block; width: 100%; text-align: left; padding: 8px 12px; border: 0; background: var(--surface); font-weight: 600; }
      button::before { content: "▾ "; }
      :scope[data-open="false"] button::before { content: "▸ "; }
      .body { display: grid; gap: 8px; justify-items: start; padding: 10px 12px; }
      :scope[data-open="false"] .body { display: none; }
    `,
  };
});

/** 見出しのある枠。状態を持たない */
export const Card = stanza((_, props: Props<{ heading: string }>) => {
  return {
    view: html(
      <aside class="card">
        <h3>{props.bind.heading}</h3>
        <Slot />
      </aside>
    ),
    style: css`
      :scope { padding: 10px 12px; border-left: 4px solid var(--accent, #2563eb); background: var(--surface); border-radius: 4px; }
      h3 { margin: 0 0 6px; font-size: 14px; }
    `,
  };
});

/** 中身に置く小さなスタンザ。置いたのは Board なので、依存も Board から受け取る */
export const Counter = stanza((_, props: Props<{ value: number; reset: () => void }>) => {
  return {
    view: html(
      <div class="counter">
        <output>{props.bind.value}</output>
        <button type="button" onClick={props.reset}>0 に戻す</button>
      </div>
    ),
    style: css`
      :scope { display: flex; gap: 8px; align-items: center; }
      output { min-width: 3ch; font-variant-numeric: tabular-nums; font-size: 20px; }
    `,
  };
});

/**
 * 中身の持ち主。枠に children を渡す。中身の束縛・イベント・一覧・置いたスタンザは、すべて Board のもの。
 * Board の CSS は、枠の中にある中身にも効く(枠の要素には効かない)。
 */
export const Board = stanza(({ useState, useEach }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const notes = useEach(state, st => st.notes, note => note.id);

  return {
    view: html(
      <div class="board">
        <Collapsible title="カウンター">
          <p class="line">押した回数:<b>{state.bind.count}</b></p>
          <button type="button" class="inc" onClick={actions.inc}>+1</button>
          <Counter value={state.bind.count} reset={actions.reset} />
        </Collapsible>

        <Collapsible title="メモ">
          <ul class="notes">
            {notes.map(row => (
              <li data-done={row.bind.done}>
                <button type="button" onClick={actions.toggleNote.with(row.bind.id)}>{row.bind.text}</button>
              </li>
            ))}
          </ul>
          <button type="button" class="add" onClick={actions.add}>メモを追加</button>
        </Collapsible>

        <Collapsible title="入れ子の枠">
          <p>外の枠の中身に、もう 1 つ枠を置いています。</p>
          <Collapsible title="内側">
            <p class="line">内側からも同じ状態を読めます:<b>{state.bind.count}</b></p>
          </Collapsible>
        </Collapsible>

        <label class="tips"><input type="checkbox" checked={state.bind.showTips} onChange={actions.toggleTips} /> ヒントを出す(枠ごと出し入れする)</label>
        <Card present={state.bind.showTips} heading="ヒント">
          <p class="line">いまの回数は <b>{state.bind.count}</b>。閉じても状態は Board にあるので、開き直しても同じ値です。</p>
          <Counter value={state.bind.count} reset={actions.reset} />
        </Card>
      </div>
    ),
    style: css`
      :scope { display: grid; gap: 16px; }
      .line b { color: var(--accent, #2563eb); margin: 0 2px; }
      .notes { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
      .notes button { border: 0; background: none; padding: 2px 0; text-align: left; }
      .notes li[data-done="true"] button { text-decoration: line-through; color: var(--muted); }
      .tips { color: var(--muted); }
    `,
  };
});
