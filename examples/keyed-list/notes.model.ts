// メモの一覧の状態と遷移。DOM を知らない純粋な関数だけを置く。

export interface Note {
  id: string;
  title: string;
  updated: number;
}

export type Sort = "updated" | "title" | "starred";

export interface ListState {
  notes: Note[];
  starred: string[];
  selected: string | null;
  /** 名前を変えている行の ID */
  editing: string | null;
  sort: Sort;
  nextId: number;
}

/** 一覧の 1 行に写す値。行のマークアップは row.bind.xxx でこれを読む。 */
export interface Row {
  id: string;
  title: string;
  meta: string;
  selected: boolean;
  starred: boolean;
  editing: boolean;
}

// 初期値はビルド時にも評価されるので、乱数や現在時刻を使わない
const BASE = Date.UTC(2026, 11, 1, 0, 0);
const HOUR = 3600 * 1000;
export const initial: ListState = {
  notes: [
    { id: "1", title: "買い物リスト", updated: BASE + 30 * HOUR },
    { id: "2", title: "旅行の計画", updated: BASE + 75 * HOUR },
    { id: "3", title: "読書メモ", updated: BASE + 5 * HOUR },
    { id: "4", title: "会議の議事録", updated: BASE + 52 * HOUR },
  ],
  starred: [],
  selected: "4",
  editing: null,
  sort: "updated",
  nextId: 5,
};

const compare: Record<Sort, (st: ListState) => (a: Note, b: Note) => number> = {
  updated: () => (a, b) => b.updated - a.updated,
  title: () => (a, b) => a.title.localeCompare(b.title, "ja"),
  starred: st => (a, b) => Number(st.starred.includes(b.id)) - Number(st.starred.includes(a.id)) || b.updated - a.updated,
};

export const ordered = (st: ListState): Note[] => [...st.notes].sort(compare[st.sort](st));

const format = (time: number) =>
  new Date(time).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export const rows = (st: ListState): Row[] => ordered(st).map(note => ({
  id: note.id,
  title: note.title,
  meta: format(note.updated),
  selected: note.id === st.selected,
  starred: st.starred.includes(note.id),
  editing: note.id === st.editing,
}));

export const add = (st: ListState, now: number): ListState => {
  const id = String(st.nextId);
  return { ...st, notes: [...st.notes, { id, title: `新しいメモ ${id}`, updated: now }], selected: id, nextId: st.nextId + 1 };
};

/** 削除した後に移る行:削除前の並びで次、なければ前。 */
export const neighbor = (st: ListState, id: string): string | null => {
  const order = ordered(st).map(note => note.id);
  const index = order.indexOf(id);
  return order[index + 1] ?? order[index - 1] ?? null;
};

export const remove = (st: ListState, id: string): ListState => {
  if (!st.notes.some(note => note.id === id)) return st;
  return {
    ...st,
    notes: st.notes.filter(note => note.id !== id),
    starred: st.starred.filter(s => s !== id),
    selected: st.selected === id ? neighbor(st, id) : st.selected,
    editing: st.editing === id ? null : st.editing,
  };
};

export const select = (st: ListState, id: string): ListState => (st.selected === id ? st : { ...st, selected: id });

export const toggleStar = (st: ListState, id: string): ListState => ({
  ...st,
  starred: st.starred.includes(id) ? st.starred.filter(s => s !== id) : [...st.starred, id],
});

export const setSort = (st: ListState, sort: Sort): ListState => ({ ...st, sort });

/** 更新日を書き換える。時刻は呼ぶ側が決める(遷移を純粋に保つ)。 */
export const touch = (st: ListState, times: Record<string, number>): ListState => ({
  ...st,
  notes: st.notes.map(note => (note.id in times ? { ...note, updated: times[note.id]! } : note)),
});

export const startRename = (st: ListState, id: string): ListState => ({ ...st, editing: id, selected: id });

/** 名前の変更を終える。title が null なら取り消す。 */
export const finishRename = (st: ListState, title: string | null, now: number): ListState => {
  if (st.editing === null) return st;
  const id = st.editing;
  const value = title?.trim();
  return {
    ...st,
    editing: null,
    notes: value ? st.notes.map(note => (note.id === id ? { ...note, title: value, updated: now } : note)) : st.notes,
  };
};

/** 状態の遷移。スタンザは useState(initial, actions) で使う。 */
export const actions = { add, remove, select, toggleStar, setSort, touch, startRename, finishRename };
