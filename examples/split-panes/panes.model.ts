// 分割ペインの状態と遷移。DOM を知らない純粋な関数だけを置く。
// 木から「ペインの矩形」と「境界線の位置」を平らな一覧として作り、配置は CSS に任せる。

export type Direction = "row" | "column";
export type Tree =
  | { pane: number }
  | { split: number; direction: Direction; ratio: number; children: [Tree, Tree] };

export interface PanesState {
  tree: Tree;
  active: number;
  nextPane: number;
  nextSplit: number;
  /** ドラッグ中の境界線(分割の ID) */
  dragging: string | null;
}

/** 親の領域に対する割合(0〜1)。 */
interface Rect { x: number; y: number; w: number; h: number }

export interface PaneRow extends Rect {
  id: string;
  label: string;
  text: string;
  active: boolean;
}

export interface DividerRow extends Rect {
  id: string;
  direction: Direction;
  orientation: "vertical" | "horizontal";
  dragging: boolean;
}

export const initial: PanesState = { tree: { pane: 1 }, active: 1, nextPane: 2, nextSplit: 1, dragging: null };

const MIN = 0.1;
const MAX = 0.9;

/** 分割の子 2 つの矩形。 */
function halves(rect: Rect, direction: Direction, ratio: number): [Rect, Rect] {
  return direction === "row"
    ? [{ ...rect, w: rect.w * ratio }, { ...rect, x: rect.x + rect.w * ratio, w: rect.w * (1 - ratio) }]
    : [{ ...rect, h: rect.h * ratio }, { ...rect, y: rect.y + rect.h * ratio, h: rect.h * (1 - ratio) }];
}

function walk(tree: Tree, rect: Rect, visit: { pane(id: number, rect: Rect): void; split(node: Extract<Tree, { split: number }>, rect: Rect): void }) {
  if ("pane" in tree) return visit.pane(tree.pane, rect);
  visit.split(tree, rect);
  const [a, b] = halves(rect, tree.direction, tree.ratio);
  walk(tree.children[0], a, visit);
  walk(tree.children[1], b, visit);
}

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };

export function panes(st: PanesState): PaneRow[] {
  const rows: PaneRow[] = [];
  walk(st.tree, FULL, {
    pane: (id, rect) => rows.push({
      id: String(id), ...rect, active: id === st.active,
      label: `ペイン ${id}`,
      text: `ペイン ${id} の内容。\nここに書いた文字やカーソル位置は、分割しても失われません。\n`,
    }),
    split: () => {},
  });
  return rows;
}

/** 境界線:分割した領域そのもの(ドラッグの基準になる)と、向き。線の位置は x / y と比率から CSS が出す。 */
export function dividers(st: PanesState): DividerRow[] {
  const rows: DividerRow[] = [];
  walk(st.tree, FULL, {
    pane: () => {},
    split: (node, rect) => {
      const [a] = halves(rect, node.direction, node.ratio);
      const id = String(node.split);
      const dragging = st.dragging === id;
      // 線は 1 つ目の子の終わりに置く
      rows.push(node.direction === "row"
        ? { id, direction: "row", orientation: "vertical", dragging, x: a.x + a.w, y: rect.y, w: 0, h: rect.h }
        : { id, direction: "column", orientation: "horizontal", dragging, x: rect.x, y: a.y + a.h, w: rect.w, h: 0 });
    },
  });
  return rows;
}

/** 分割した領域の矩形(境界線のドラッグで、ポインタの位置を比率にするのに使う)。 */
export function splitRect(st: PanesState, id: string): (Rect & { direction: Direction }) | null {
  let found: (Rect & { direction: Direction }) | null = null;
  walk(st.tree, FULL, {
    pane: () => {},
    split: (node, rect) => { if (String(node.split) === id) found = { ...rect, direction: node.direction }; },
  });
  return found;
}

const order = (tree: Tree): number[] => ("pane" in tree ? [tree.pane] : [...order(tree.children[0]), ...order(tree.children[1])]);

function replaceLeaf(tree: Tree, target: number, make: (leaf: Tree) => Tree): Tree {
  if ("pane" in tree) return tree.pane === target ? make(tree) : tree;
  return { ...tree, children: [replaceLeaf(tree.children[0], target, make), replaceLeaf(tree.children[1], target, make)] };
}

function removeLeaf(tree: Tree, target: number): Tree | null {
  if ("pane" in tree) return tree.pane === target ? null : tree;
  const a = removeLeaf(tree.children[0], target);
  const b = removeLeaf(tree.children[1], target);
  if (!a) return b;   // 片方が消えたら、残った側が親の位置に繰り上がる
  if (!b) return a;
  return { ...tree, children: [a, b] };
}

function mapSplit(tree: Tree, id: number, f: (ratio: number) => number): Tree {
  if ("pane" in tree) return tree;
  const ratio = tree.split === id ? f(tree.ratio) : tree.ratio;
  return { ...tree, ratio, children: [mapSplit(tree.children[0], id, f), mapSplit(tree.children[1], id, f)] };
}

export const split = (st: PanesState, direction: Direction): PanesState => {
  const pane = st.nextPane;
  return {
    ...st,
    tree: replaceLeaf(st.tree, st.active, leaf => ({ split: st.nextSplit, direction, ratio: 0.5, children: [leaf, { pane }] })),
    active: pane,
    nextPane: pane + 1,
    nextSplit: st.nextSplit + 1,
  };
};
export const splitRow = (st: PanesState) => split(st, "row");
export const splitColumn = (st: PanesState) => split(st, "column");

export const close = (st: PanesState): PanesState => {
  if ("pane" in st.tree) return st;   // 最後の 1 つは閉じない
  const ids = order(st.tree);
  const index = ids.indexOf(st.active);
  return { ...st, tree: removeLeaf(st.tree, st.active)!, active: (ids[index + 1] ?? ids[index - 1])! };
};

export const setActive = (st: PanesState, id: string): PanesState => (st.active === Number(id) ? st : { ...st, active: Number(id) });

export const setRatio = (st: PanesState, id: string, ratio: number): PanesState =>
  ({ ...st, tree: mapSplit(st.tree, Number(id), () => Math.min(MAX, Math.max(MIN, ratio))) });

export const startDrag = (st: PanesState, id: string): PanesState => ({ ...st, dragging: id });
export const endDrag = (st: PanesState): PanesState => (st.dragging === null ? st : { ...st, dragging: null });

export const resetRatio = (st: PanesState, id: string): PanesState => ({ ...st, tree: mapSplit(st.tree, Number(id), () => 0.5) });

const describeTree = (tree: Tree): string =>
  "pane" in tree ? `ペイン${tree.pane}` : `${tree.direction}(${describeTree(tree.children[0])}, ${describeTree(tree.children[1])})`;
export const describe = (st: PanesState) => `tree = ${describeTree(st.tree)}`;

/** 状態の遷移。スタンザは useState(initial, actions) で使う。 */
export const actions = { splitRow, splitColumn, close, setActive, setRatio, resetRatio, startDrag, endDrag };
