// 枠に入れる中身の状態。持ち主は Board(中身を書いた側)。枠(Collapsible、Card)はこの状態を知らない。

export interface Note {
  id: string;
  text: string;
  done: boolean;
}

export interface BoardState {
  count: number;
  notes: Note[];
  next: number;
  showTips: boolean;
}

export const initial: BoardState = {
  count: 0,
  notes: [
    { id: "n1", text: "枠は中身を知らない", done: true },
    { id: "n2", text: "中身の持ち主は書いた側", done: false },
  ],
  next: 3,
  showTips: false,
};

export const actions = {
  inc: (st: BoardState): BoardState => ({ ...st, count: st.count + 1 }),
  reset: (st: BoardState): BoardState => (st.count === 0 ? st : { ...st, count: 0 }),
  add: (st: BoardState): BoardState => ({ ...st, next: st.next + 1, notes: [...st.notes, { id: `n${st.next}`, text: `メモ ${st.next}`, done: false }] }),
  toggleNote: (st: BoardState, id: string): BoardState => ({ ...st, notes: st.notes.map(n => (n.id === id ? { ...n, done: !n.done } : n)) }),
  toggleTips: (st: BoardState): BoardState => ({ ...st, showTips: !st.showTips }),
};
