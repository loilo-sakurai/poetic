import { stanza, html, css, type Props } from "poetic";
import * as model from "./library.model.ts";
import { libraryStore } from "./library.store.ts";

/** 件数と、絞り込みの切り替え。ストアから計算する */
export const Header = stanza(({ useStore, useDerive }) => {
  const lib = useStore(libraryStore);
  const sum = useDerive(lib, model.summary);
  return {
    view: html(
      <div class="lib-header">
        <span><b>{sum.bind.count}</b> 件</span>
        <span>★ <b>{sum.bind.starred}</b></span>
        <button type="button" onClick={lib.actions.add}>追加</button>
        <button type="button" onClick={lib.actions.toggleStarredOnly}>{sum.bind.filterLabel}</button>
      </div>
    ),
    style: css`
      :scope { display: flex; gap: 12px; align-items: center; margin-bottom: 8px; }
      button:first-of-type { margin-left: auto; }
    `,
  };
});

interface RowActions {
  toggleStar: (id: string) => void;
  select: (id: string) => void;
}

interface RowProps extends RowActions, Pick<model.Doc, "id" | "title" | "starred" | "tags"> {
  selected: boolean;
}

/**
 * 一覧の行。表示する値と、一覧が渡したストアのアクションを props で受け取る。
 * 行は useStore しない(300 行がストアの変化のたびに描き直されるのを避ける。一覧が差分で描き直す)
 */
export const DocRow = stanza(({ useDerive }, props: Props<RowProps>) => {
  const view = useDerive(props, p => ({ star: p.starred ? "★" : "☆", tags: p.tags.join(", ") }));

  return {
    view: html(
      <li class="row" data-selected={props.bind.selected}>
        <button type="button" class="star" aria-label="印" onClick={props.toggleStar.with(props.bind.id)}>{view.bind.star}</button>
        <button type="button" class="title" onClick={props.select.with(props.bind.id)}>{props.bind.title}</button>
        <span class="tags">{view.bind.tags}</span>
      </li>
    ),
    style: css`
      :scope { display: flex; gap: 6px; align-items: center; padding: 2px 6px; border-radius: 4px; }
      :scope[data-selected="true"] { background: var(--surface); }
      button { border: 0; background: none; padding: 2px 4px; text-align: left; }
      .title { flex: 1; }
      .tags { color: var(--muted); font-size: 12px; }
    `,
  };
});

/** 一覧。ストアから行の項目を作り、行に印と選択のアクションを渡す */
export const DocList = stanza(({ useStore, useEach }) => {
  const lib = useStore(libraryStore);
  const rows = useEach(lib, model.rows, row => row.id);

  return {
    view: html(
      <ul class="list">
        {rows.map(row => (
          <DocRow
            id={row.bind.id}
            title={row.bind.doc.bind.title}
            starred={row.bind.doc.bind.starred}
            tags={row.bind.doc.bind.tags}
            selected={row.bind.selected}
            toggleStar={lib.actions.toggleStar}
            select={lib.actions.select}
          />
        ))}
      </ul>
    ),
    style: css`
      :scope { list-style: none; margin: 0; padding: 0; max-height: 480px; overflow: auto; border: 1px solid var(--border); border-radius: 6px; }
    `,
  };
});

/** 文書の付帯情報。受け取った文書(props)から計算する。何段か下でも、親の束縛を渡していける */
export const Meta = stanza(({ useDerive }, props: Props<{ doc: model.Doc | null }>) => {
  const view = useDerive(props, d => ({ tags: d.doc?.tags.join(", ") ?? "", star: d.doc?.starred ? "付いている" : "なし" }));

  return {
    view: html(
      <dl class="meta">
        <dt>タグ</dt><dd>{view.bind.tags}</dd>
        <dt>印</dt><dd>{view.bind.star}</dd>
        <dt>更新</dt><dd>{props.bind.doc.bind.updated}</dd>
      </dl>
    ),
    style: css`
      :scope { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; font-size: 13px; margin: 12px 0 0; }
      dt { color: var(--muted); }
      dd { margin: 0; }
    `,
  };
});

/** 選んだ文書の編集。文書をオブジェクトごと受け取り、題名の変更はストアに送る。選び直したら、入力欄の値を入れ替える(派生の値を購読) */
export const DocEditor = stanza(({ useRef, useDerive, useStore }, props: Props<{ doc: model.Doc | null }>) => {
  const lib = useStore(libraryStore);
  const current = useDerive(props, d => ({ id: d.doc?.id ?? "", title: d.doc?.title ?? "" }));
  const input = useRef("input");

  return {
    view: html(
      <div class="editor">
        <h2>{props.bind.doc.bind.title}</h2>
        <label>題名 <input ref={input} /></label>
        <Meta doc={props.bind.doc} />
      </div>
    ),
    style: css`
      h2 { margin: 0 0 8px; font-size: 18px; }
      input { font: inherit; padding: 4px 6px; border: 1px solid var(--border); border-radius: 4px; }
    `,
    connect: ({ use, signal }) => {
      const field = use(input);
      const view = use(current);
      field.value = view.get().title;
      // 文書を選び直したとき(と、題名が確定したとき)に入れ替える。打っている途中には呼ばれない
      view.subscribe(next => { if (field.value !== next.title) field.value = next.title; }, { signal });
      field.addEventListener("change", () => {
        const { id, title } = view.get();
        if (id && field.value !== title) use(lib).actions.rename({ id, title: field.value });
      }, { signal });
    },
  };
});

/** 右側。ストアから選んでいる文書を引き、編集のスタンザに渡す */
export const Detail = stanza(({ useStore, useDerive }) => {
  const cur = useDerive(useStore(libraryStore), model.selection);
  return {
    view: html(
      <section class="detail">
        <p class="empty" present={cur.bind.none}>選んでいません</p>
        <DocEditor present={cur.bind.none.not()} doc={cur.bind.doc} />
      </section>
    ),
    style: css`
      :scope { padding: 12px; border: 1px solid var(--border); border-radius: 6px; }
      .empty { color: var(--muted); }
    `,
  };
});
