// ファイルツリーの状態と遷移。DOM を知らない純粋な関数だけ。

export interface Entry {
  name: string;
  kind: "dir" | "file";
  children?: Entry[];
}

export interface TreeState {
  entries: Entry[];
  /** 選んでいる項目のパス("src/index.ts")。なければ null */
  selected: string | null;
  /** 新しい項目の名前に付ける番号 */
  next: number;
}

/** 画面に渡す項目。パスと選択はここで計算し、子も同じ形で持つ(行のスタンザが自分の子を一覧にする) */
export interface TreeItem {
  path: string;
  name: string;
  kind: "dir" | "file";
  selected: boolean;
  children: TreeItem[];
}

const dir = (name: string, children: Entry[]): Entry => ({ name, kind: "dir", children });
const file = (name: string): Entry => ({ name, kind: "file" });

export const initial: TreeState = {
  entries: [
    dir("src", [
      dir("components", [file("Button.tsx"), file("Tree.tsx"), dir("icons", [file("folder.svg"), file("file.svg")])]),
      file("index.ts"),
    ]),
    dir("docs", [file("guide.md")]),
    file("package.json"),
    file("README.md"),
  ],
  selected: null,
  next: 1,
};

const byKindThenName = (a: Entry, b: Entry) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1);

function decorate(entries: Entry[], parent: string, selected: string | null): TreeItem[] {
  return [...entries].sort(byKindThenName).map(entry => {
    const path = parent ? `${parent}/${entry.name}` : entry.name;
    return { path, name: entry.name, kind: entry.kind, selected: path === selected, children: decorate(entry.children ?? [], path, selected) };
  });
}

/** 最上位の項目(子は項目の中に入れ子で持つ) */
export const tree = (state: TreeState): TreeItem[] => decorate(state.entries, "", state.selected);

function find(entries: Entry[], path: string): Entry | undefined {
  const [head, ...rest] = path.split("/");
  const entry = entries.find(e => e.name === head);
  return rest.length && entry ? find(entry.children ?? [], rest.join("/")) : entry;
}

/** 新しい項目を入れるフォルダのパス。選んでいるのがフォルダならその中、ファイルなら同じフォルダ、なければ最上位 */
function targetDir(state: TreeState): string {
  if (!state.selected) return "";
  const entry = find(state.entries, state.selected);
  if (entry?.kind === "dir") return state.selected;
  return state.selected.split("/").slice(0, -1).join("/");
}

/** path のフォルダの子を fn で置き換えた、新しい木 */
function update(entries: Entry[], path: string, fn: (children: Entry[]) => Entry[]): Entry[] {
  if (path === "") return fn(entries);
  const [head, ...rest] = path.split("/");
  return entries.map(e => (e.name === head ? { ...e, children: update(e.children ?? [], rest.join("/"), fn) } : e));
}

function add(state: TreeState, entry: Entry): TreeState {
  const at = targetDir(state);
  return {
    ...state,
    entries: update(state.entries, at, children => [...children, entry]),
    selected: at ? `${at}/${entry.name}` : entry.name,
    next: state.next + 1,
  };
}

export const actions = {
  select: (state: TreeState, path: string): TreeState => ({ ...state, selected: path }),
  addFile: (state: TreeState): TreeState => add(state, file(`新しいファイル ${state.next}.txt`)),
  addFolder: (state: TreeState): TreeState => add(state, dir(`新しいフォルダ ${state.next}`, [])),
  remove: (state: TreeState): TreeState => {
    if (!state.selected) return state;
    const parts = state.selected.split("/");
    const name = parts.pop()!;
    return { ...state, entries: update(state.entries, parts.join("/"), children => children.filter(e => e.name !== name)), selected: null };
  },
};

export const view = (state: TreeState) => ({
  selectedLabel: state.selected ?? "(なし)",
  cannotRemove: state.selected === null,
});
