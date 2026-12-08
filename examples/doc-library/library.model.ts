// 文書の一覧の状態と遷移。DOM を知らない純粋な関数だけ。状態はフォリオが持ち、ストア(library.store.ts)として提供する。

export interface Doc {
  id: string;
  title: string;
  starred: boolean;
  tags: string[];
  /** 何回目の変更で更新したか */
  updated: number;
}

export interface LibraryState {
  docs: Doc[];
  selected: string | null;
  starredOnly: boolean;
  next: number;
  /** 変更の通し番号 */
  revision: number;
}

const TAGS = ["設計", "議事録", "仕様", "メモ", "調査"];

const make = (n: number): Doc => ({ id: `d${n}`, title: `文書 ${n}`, starred: n % 7 === 0, tags: [TAGS[n % TAGS.length]!], updated: 0 });

/** 300 件 */
export const initial: LibraryState = {
  docs: Array.from({ length: 300 }, (_, i) => make(i + 1)),
  selected: "d1",
  starredOnly: false,
  next: 301,
  revision: 0,
};

const touch = (state: LibraryState, id: string, change: (doc: Doc) => Doc): LibraryState => {
  const revision = state.revision + 1;
  // 変えた文書だけ新しいオブジェクトにする(他の文書は同じオブジェクトのまま。差分の描き直しはこれを頼りにする)
  return { ...state, revision, docs: state.docs.map(doc => (doc.id === id ? { ...change(doc), updated: revision } : doc)) };
};

export const actions = {
  add: (state: LibraryState): LibraryState => {
    const doc = make(state.next);
    return { ...state, docs: [doc, ...state.docs], selected: doc.id, next: state.next + 1 };
  },
  select: (state: LibraryState, id: string): LibraryState => (state.selected === id ? state : { ...state, selected: id }),
  toggleStar: (state: LibraryState, id: string): LibraryState => touch(state, id, doc => ({ ...doc, starred: !doc.starred })),
  rename: (state: LibraryState, change: { id: string; title: string }): LibraryState => touch(state, change.id, doc => ({ ...doc, title: change.title })),
  toggleStarredOnly: (state: LibraryState): LibraryState => ({ ...state, starredOnly: !state.starredOnly }),
};

export interface Row {
  id: string;
  doc: Doc;
  selected: boolean;
}

/** 一覧の行。描くたびに作り直すが、欄(doc と selected)が同じなら行は描き直されない */
export const rows = (state: LibraryState): Row[] =>
  state.docs.filter(doc => !state.starredOnly || doc.starred).map(doc => ({ id: doc.id, doc, selected: doc.id === state.selected }));

export const summary = (state: LibraryState) => ({
  count: state.docs.length,
  starred: state.docs.filter(doc => doc.starred).length,
  filterLabel: state.starredOnly ? "すべて表示" : "★ だけ表示",
});

export const selection = (state: LibraryState) => {
  const doc = state.docs.find(d => d.id === state.selected) ?? null;
  return { doc, none: doc === null };
};
