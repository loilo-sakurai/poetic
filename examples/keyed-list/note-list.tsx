import { stanza, html, css } from "poetic";
import * as model from "./notes.model.ts";

/** メモの一覧。行はキー(ID)で使い回されるので、並べ替えても選択・フォーカス・入力中の値が残る。 */
export const NoteList = stanza(({ useState, useRef, useEach }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const add = useRef("button");
  const shuffle = useRef("button");
  const sort = useRef("select");
  const list = useRef("ul");
  const main = useRef("button");     // 行の中
  const rename = useRef("input");    // 行の中
  const rows = useEach(state, model.rows, row => row.id);

  return {
    view: html(
      <div class="note-list">
        <div class="toolbar">
          <button type="button" ref={add}>追加</button>
          <button type="button" ref={shuffle}>ランダムに更新日を変える</button>
          <label for="sort">並び順</label>
          <select id="sort" ref={sort}>
            <option value="updated">更新日の新しい順</option>
            <option value="title">タイトル順</option>
            <option value="starred">星付きを先に</option>
          </select>
        </div>
        <ul class="list" aria-label="メモ" ref={list}>
          {rows.map(row => (
            <li class="row" data-selected={row.bind.selected} data-editing={row.bind.editing}>
              <button
                type="button"
                class="row-main"
                ref={main}
                onClick={actions.select.with(row.bind.id)}
                onDblClick={actions.startRename.with(row.bind.id)}
              >
                <span class="row-title">{row.bind.title}</span>
                <span class="row-meta">{row.bind.meta}</span>
              </button>
              <input class="rename" aria-label="新しい名前" ref={rename} />
              <button type="button" class="star" aria-label="星を付ける" aria-pressed={row.bind.starred} onClick={actions.toggleStar.with(row.bind.id)}>★</button>
            </li>
          ))}
        </ul>
        <p class="empty">メモがありません</p>
      </div>
    ),
    // 選択・星・名前の変更中は、すべて属性で表して CSS が見た目を決める
    style: css`
      .toolbar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
      label { color: var(--muted); font-size: 13px; }
      select { font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: 3px 6px; }
      .list { list-style: none; margin: 0; padding: 0; border: 1px solid var(--border); border-radius: 8px; }
      .list li + li { border-top: 1px solid var(--border); }
      .list:has(> li) + .empty { display: none; }
      .row { display: flex; align-items: center; gap: 8px; padding: 4px 8px; }
      .row-main {
        flex: 1; display: flex; align-items: baseline; gap: 8px; min-width: 0;
        text-align: start; background: none; border: 0; padding: 4px 6px; border-radius: 6px;
      }
      .row-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .row-meta { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
      .row[data-selected="true"] { background: var(--accent-soft); }
      .row[data-editing="true"] .row-main, .row:not([data-editing="true"]) .rename { display: none; }
      .star { border: 0; background: none; padding: 2px 6px; color: var(--muted); }
      .star[aria-pressed="true"] { color: #d99a00; background: none; }
      .rename { flex: 1; font: inherit; color: inherit; background: var(--paper); border: 1px solid var(--accent); border-radius: 4px; padding: 2px 6px; }
      .empty { padding: 12px; color: var(--muted); }
    `,
    connect: ({ use, signal }) => {
      const live = use(actions);
      const current = use(state);
      const lines = use(rows);

      // 行の中の要素は一覧から引く。アクションから戻った時点で、DOM は描き直し済み
      const focusRow = (id: string | null) => { if (id) lines.ref(id, main)?.focus(); };

      use(add).addEventListener("click", () => {
        const id = String(current.get().nextId);
        live.add(Date.now());
        focusRow(id);
      }, { signal });

      // 乱数と現在時刻は遷移の外で決めて渡す
      use(shuffle).addEventListener("click", () => {
        const times: Record<string, number> = {};
        for (const note of current.get().notes) times[note.id] = Date.now() - Math.floor(Math.random() * 7 * 24 * 3600 * 1000);
        live.touch(times);
      }, { signal });

      // フォームの値はブラウザが持つ状態なので、読んでよい
      const sortSelect = use(sort);
      sortSelect.addEventListener("change", () => live.setSort(sortSelect.value as model.Sort), { signal });

      // 名前の変更が始まったら、入力欄に今の名前を入れて選択する
      let editing: string | null = null;
      current.subscribe(st => {
        if (st.editing === editing) return;
        editing = st.editing;
        if (!editing) return;
        const input = lines.ref(editing, rename);
        if (!input) return;
        input.value = st.notes.find(note => note.id === editing)?.title ?? "";
        input.focus();
        input.select();
      }, { signal });

      const finish = (value: string | null) => {
        const id = current.get().editing;
        if (id === null) return;
        live.finishRename(value, Date.now());
        focusRow(id);
      };

      const box = use(list);
      box.addEventListener("keydown", event => {
        if (event.isComposing) return;   // IME 変換の確定 Enter では確定しない
        const renaming = lines.keyOf(event, rename);
        if (renaming) {
          if (event.key === "Enter") finish(lines.ref(renaming, rename)!.value);
          if (event.key === "Escape") finish(null);
          return;
        }
        const id = lines.keyOf(event, main);
        if (!id) return;
        const order = model.ordered(current.get()).map(note => note.id);
        const index = order.indexOf(id);
        const keys: Record<string, () => void> = {
          ArrowDown: () => focusRow(order[index + 1] ?? null),
          ArrowUp: () => focusRow(order[index - 1] ?? null),
          Delete: () => { const next = model.neighbor(current.get(), id); live.remove(id); focusRow(next); },
          Backspace: () => keys.Delete!(),
          F2: () => live.startRename(id),
        };
        const action = keys[event.key];
        if (!action) return;
        event.preventDefault();
        action();
      }, { signal });

      // 入力欄からフォーカスが外れたら確定する(blur は泡立たないので focusout)
      box.addEventListener("focusout", event => {
        const renaming = lines.keyOf(event, rename);
        if (renaming) finish(lines.ref(renaming, rename)!.value);
      }, { signal });
    },
  };
});
