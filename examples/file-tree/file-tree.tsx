import { stanza, html, css, type Props } from "poetic";
import * as model from "./tree.model.ts";

interface NodeProps {
  item: model.TreeItem;
  select: (path: string) => void;
}

/**
 * ツリーの 1 項目。自分の子の一覧に、自分自身を置く(再帰)。
 * 開閉はインスタンスごとの状態で、閉じている間は子の一覧を DOM ごと置かない(`<ul present={state.bind.open}>…</ul>`)。
 */
export const TreeNode = stanza(({ useState, useEach }, props: Props<NodeProps>) => {
  const item = props.bind.item;
  const [state, actions] = useState({ open: false }, { toggle: s => ({ open: !s.open }) });
  const children = useEach(props, p => p.item.children, child => child.path);

  return {
    view: html(
      <li class="node" role="treeitem" data-kind={item.bind.kind} data-open={state.bind.open} aria-selected={item.bind.selected}>
        <div class="line">
          <button type="button" class="twisty" aria-label="開閉" onClick={actions.toggle}>▸</button>
          <button type="button" class="name" onClick={props.select.with(item.bind.path)}>{item.bind.name}</button>
        </div>
        <ul present={state.bind.open} role="group" class="children">
          {children.map(row => <TreeNode item={row.value} select={props.select} />)}
        </ul>
      </li>
    ),
    style: css`
      .line { display: flex; align-items: center; gap: 2px; border-radius: 4px; }
      :scope[aria-selected="true"] > .line { background: var(--accent-soft); }
      :scope[aria-selected="true"] > .line .name { color: var(--accent); }
      .twisty { border: 0; background: none; padding: 2px 4px; color: var(--muted); transition: rotate 120ms; }
      :scope[data-open="true"] > .line .twisty { rotate: 90deg; }
      :scope[data-kind="file"] > .line .twisty { visibility: hidden; }
      .name { border: 0; background: none; padding: 2px 6px; text-align: start; }
      :scope[data-kind="dir"] > .line .name::before { content: "📁 "; }
      :scope[data-kind="file"] > .line .name::before { content: "📄 "; }
      .children { list-style: none; margin: 0; padding-left: 18px; }
    `,
  };
});

/** ファイルツリー。木のデータと選択はここに置き、項目には行の項目として渡す。 */
export const FileTree = stanza(({ useState, useEach, useDerive }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.view);
  const top = useEach(state, model.tree, item => item.path);

  return {
    view: html(
      <div class="file-tree">
        <div class="toolbar">
          <button type="button" onClick={actions.addFile}>ファイルを追加</button>
          <button type="button" onClick={actions.addFolder}>フォルダを追加</button>
          <button type="button" onClick={actions.remove} disabled={view.bind.cannotRemove}>削除</button>
        </div>
        <ul role="tree" class="tree" aria-label="ファイル">
          {top.map(row => <TreeNode item={row.value} select={actions.select} />)}
        </ul>
        <p class="status">選択中: <span>{view.bind.selectedLabel}</span></p>
      </div>
    ),
    style: css`
      .toolbar { display: flex; gap: 8px; margin-bottom: 8px; }
      .tree { list-style: none; margin: 0; padding: 6px; border: 1px solid var(--border); border-radius: 8px; min-height: 120px; }
      .status { color: var(--muted); font-size: 13px; }
    `,
  };
});
