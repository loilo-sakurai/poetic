// 設定ダイアログの状態と遷移。DOM を知らない純粋な関数だけを置く。

export type Tab = "general" | "appearance" | "shortcuts";
export type Mode = "light" | "dark";

export interface Shortcut {
  id: string;
  label: string;
  combo: string;
}

export interface Appearance {
  mode: Mode;
  fontSize: number;
}

export const appearanceInitial: Appearance = { mode: "light", fontSize: 16 };
export const appearanceActions = {
  setMode: (st: Appearance, mode: Mode): Appearance => ({ ...st, mode }),
  setFontSize: (st: Appearance, fontSize: number): Appearance => ({ ...st, fontSize }),
};

export interface SettingsState {
  open: boolean;
  tab: Tab;
  generalVisits: number;
  shortcuts: Shortcut[];
}

export const initial: SettingsState = {
  open: false,
  tab: "general",
  generalVisits: 0,
  shortcuts: [
    { id: "toggle", label: "サイドバーを開閉", combo: "Mod+B" },
    { id: "search", label: "検索", combo: "Mod+K" },
    { id: "save", label: "保存", combo: "Mod+S" },
  ],
};

export const open = (st: SettingsState): SettingsState => ({ ...st, open: true });
export const close = (st: SettingsState): SettingsState => (st.open ? { ...st, open: false } : st);
export const showGeneral = (st: SettingsState): SettingsState => ({ ...st, tab: "general" });
export const showAppearance = (st: SettingsState): SettingsState => ({ ...st, tab: "appearance" });
export const showShortcuts = (st: SettingsState): SettingsState => ({ ...st, tab: "shortcuts" });
export const visitGeneral = (st: SettingsState): SettingsState => ({ ...st, generalVisits: st.generalVisits + 1 });
export const setCombo = (st: SettingsState, id: string, combo: string): SettingsState => ({
  ...st,
  shortcuts: st.shortcuts.map(s => (s.id === id ? { ...s, combo } : s)),
});

/** 設定の状態の遷移。スタンザは useState(initial, actions) で使う。 */
export const actions = { open, close, showGeneral, showAppearance, showShortcuts, visitGeneral, setCombo };

/** マークアップに写す派生値。パネルは「ダイアログが開いていて、そのタブを選んでいる間」だけ動く。 */
export const view = (st: SettingsState) => ({
  isGeneral: st.tab === "general",
  isAppearance: st.tab === "appearance",
  isShortcuts: st.tab === "shortcuts",
  generalOpen: st.open && st.tab === "general",
  appearanceOpen: st.open && st.tab === "appearance",
  shortcutsOpen: st.open && st.tab === "shortcuts",
});

/** キーの組み合わせを文字列にする。修飾キーだけなら null。 */
export function comboOf(event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }): string | null {
  if (["Meta", "Control", "Alt", "Shift"].includes(event.key)) return null;
  const parts = [event.metaKey || event.ctrlKey ? "Mod" : "", event.altKey ? "Alt" : "", event.shiftKey ? "Shift" : ""].filter(Boolean);
  return [...parts, event.key.length === 1 ? event.key.toUpperCase() : event.key].join("+");
}

export const SAMPLES = [
  "吾輩は猫である。名前はまだ無い。",
  "春はあけぼの。やうやう白くなりゆく山ぎは。",
  "The quick brown fox jumps over the lazy dog.",
];
