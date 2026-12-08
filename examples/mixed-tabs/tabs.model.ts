// 種類の混ざったタブの状態と遷移。DOM を知らない純粋な関数だけ。

export type Kind = "doc" | "image" | "settings";

export interface Tab {
  id: string;
  kind: Kind;
  title: string;
  /** 確定した文書の本文 */
  text: string;
  draft: string;
  /** 画像の URL(画像のタブだけが使う) */
  src: string;
  zoomed: boolean;
  toggles: number;
}

export interface TextChange {
  id: string;
  text: string;
}

export interface TabsState {
  tabs: Tab[];
  active: string | null;
  next: number;
}

/** 表示に要る情報を足したタブ。タブの一覧と中身の両方に使う */
export interface TabView extends Tab {
  selected: boolean;
  chars: number;
}

const svg = (fill: string, label: string) =>
  "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="${fill}"/><text x="160" y="100" font-size="28" text-anchor="middle" fill="white">${label}</text></svg>`);

const initialText = "種類の違うタブを、同じ一覧で描く。";

export const initial: TabsState = {
  tabs: [
    { id: "t1", kind: "doc", title: "メモ", text: initialText, draft: initialText, src: "", zoomed: false, toggles: 0 },
    { id: "t2", kind: "image", title: "夕焼け", text: "", draft: "", src: svg("#d9480f", "夕焼け"), zoomed: false, toggles: 0 },
  ],
  active: "t1",
  next: 3,
};

export const tabs = (state: TabsState): TabView[] =>
  state.tabs.map(tab => ({ ...tab, selected: tab.id === state.active, chars: [...tab.text].length }));

const add = (state: TabsState, tab: Pick<Tab, "kind" | "title" | "src">): TabsState => {
  const id = `t${state.next}`;
  return {
    ...state,
    tabs: [...state.tabs, { id, ...tab, text: "", draft: "", zoomed: false, toggles: 0 }],
    active: id,
    next: state.next + 1,
  };
};

const COLORS = ["#1971c2", "#2f9e44", "#9c36b5", "#e8590c"];

export const actions = {
  select: (state: TabsState, id: string): TabsState => ({ ...state, active: id }),
  close: (state: TabsState, id: string): TabsState => {
    const index = state.tabs.findIndex(t => t.id === id);
    const rest = state.tabs.filter(t => t.id !== id);
    const active = state.active !== id ? state.active : (rest[Math.min(index, rest.length - 1)]?.id ?? null);
    return { ...state, tabs: rest, active };
  },
  addDoc: (state: TabsState): TabsState => add(state, { kind: "doc", title: `文書 ${state.next}`, src: "" }),
  addImage: (state: TabsState): TabsState =>
    add(state, { kind: "image", title: `画像 ${state.next}`, src: svg(COLORS[state.next % COLORS.length]!, `画像 ${state.next}`) }),
  /** 設定のタブは 1 つだけ。あれば選ぶ */
  openSettings: (state: TabsState): TabsState => {
    const existing = state.tabs.find(t => t.kind === "settings");
    return existing ? { ...state, active: existing.id } : add(state, { kind: "settings", title: "設定", src: "" });
  },
  /** 選んでいるタブの種類を、文書と画像で入れ替える(同じ行のまま、中身のスタンザが入れ替わる) */
  toggleKind: (state: TabsState): TabsState => ({
    ...state,
    tabs: state.tabs.map(t => t.id !== state.active || t.kind === "settings" ? t
      : t.kind === "doc" ? { ...t, kind: "image", src: t.src || svg("#495057", t.title) } : { ...t, kind: "doc", zoomed: false, toggles: 0 }),
  }),
  setDraft: (state: TabsState, change: TextChange): TabsState => ({
    ...state,
    tabs: state.tabs.map(t => (t.id === change.id ? { ...t, draft: change.text } : t)),
  }),
  setText: (state: TabsState, change: TextChange): TabsState => ({
    ...state,
    tabs: state.tabs.map(t => (t.id === change.id ? { ...t, text: change.text, draft: change.text } : t)),
  }),
  toggleZoom: (state: TabsState, id: string): TabsState => ({
    ...state,
    tabs: state.tabs.map(t => (t.id === id ? { ...t, zoomed: !t.zoomed, toggles: t.toggles + 1 } : t)),
  }),
};

export const fontSizeInitial = { fontSize: 15 };
export const fontSizeActions = {
  fontUp: (state: typeof fontSizeInitial) => ({ fontSize: Math.min(28, state.fontSize + 1) }),
  fontDown: (state: typeof fontSizeInitial) => ({ fontSize: Math.max(10, state.fontSize - 1) }),
};

export const view = (state: TabsState) => ({
  count: state.tabs.length,
  empty: state.tabs.length === 0,
  cannotToggle: !state.tabs.some(t => t.id === state.active && t.kind !== "settings"),
});
