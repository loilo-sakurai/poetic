// 分割エディタの状態と遷移。DOM を知らない純粋な関数だけ。
// 本文は入力欄(ブラウザ)が持つ。ペインの並び、折り返し、操作対象を状態に持つ。

export interface Pane {
  id: string;
  title: string;
  wrap: boolean;
}

export interface EditorState {
  panes: Pane[];
  focused: string;
  next: number;
  /** 最後に操作した結果(ツールバーに出す) */
  status: string;
}

export interface PaneView extends Pane {
  focused: boolean;
  /** 左から何番目か(1 始まり) */
  position: number;
}

export const initial: EditorState = {
  panes: [{ id: "p1", title: "ペイン 1", wrap: true }, { id: "p2", title: "ペイン 2", wrap: true }],
  focused: "p1",
  next: 3,
  status: "",
};

export const panes = (state: EditorState): PaneView[] =>
  state.panes.map((pane, i) => ({ ...pane, focused: pane.id === state.focused, position: i + 1 }));

const indexOf = (state: EditorState) => Math.max(0, state.panes.findIndex(p => p.id === state.focused));

export const actions = {
  focus: (state: EditorState, id: string): EditorState => (state.focused === id ? state : { ...state, focused: id }),
  toggleWrap: (state: EditorState, id: string): EditorState => ({
    ...state,
    panes: state.panes.map(pane => pane.id === id ? { ...pane, wrap: !pane.wrap } : pane),
  }),
  /** 操作しているペインの右に、新しいペインを足す */
  split: (state: EditorState): EditorState => {
    const id = `p${state.next}`;
    const at = indexOf(state) + 1;
    const panes = [...state.panes.slice(0, at), { id, title: `ペイン ${state.next}`, wrap: true }, ...state.panes.slice(at)];
    return { ...state, panes, focused: id, next: state.next + 1 };
  },
  closeFocused: (state: EditorState): EditorState => {
    if (state.panes.length <= 1) return state;
    const at = indexOf(state);
    const panes = state.panes.filter(p => p.id !== state.focused);
    return { ...state, panes, focused: panes[Math.min(at, panes.length - 1)]!.id };
  },
  /** 操作しているペインを 1 つ左へ(同じ行が動き、入力中の本文と折り返し設定が残る) */
  moveLeft: (state: EditorState): EditorState => {
    const at = indexOf(state);
    if (at === 0) return state;
    const panes = [...state.panes];
    [panes[at - 1], panes[at]] = [panes[at]!, panes[at - 1]!];
    return { ...state, panes };
  },
  report: (state: EditorState, status: string): EditorState => ({ ...state, status }),
};

export const view = (state: EditorState) => ({
  count: state.panes.length,
  cannotClose: state.panes.length <= 1,
  cannotMoveLeft: indexOf(state) === 0,
});
