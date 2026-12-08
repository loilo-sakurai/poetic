// サイドバーの状態と遷移。純粋な関数だけで、DOM も保存先も知らない。

export interface Layout {
  readonly open: boolean;
  readonly width: number;
}

interface SidebarState {
  readonly layout: Layout;
  readonly drag: { readonly width: number | null } | null;
}

export const MIN_WIDTH = 160;
export const MAX_WIDTH = 480;
export const DEFAULT_WIDTH = 240;

const defaultLayout: Layout = { open: true, width: DEFAULT_WIDTH };
export const initial: SidebarState = { layout: defaultLayout, drag: null };

const clamp = (width: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(width)));

const resize = (layout: Layout, width: number): Layout => ({ ...layout, width: clamp(width) });

/** 保存されていた値を検証して状態にする。形が違えば既定値に戻す。 */
export function restore(value: unknown): Layout {
  if (typeof value !== "object" || value === null) return defaultLayout;
  const { open, width } = value as Record<string, unknown>;
  return {
    open: typeof open === "boolean" ? open : defaultLayout.open,
    width: typeof width === "number" && Number.isFinite(width) ? clamp(width) : defaultLayout.width,
  };
}

/** 状態の遷移。スタンザは useState(initial, actions) で使う。 */
export const actions = {
  toggle: (state: SidebarState): SidebarState => ({ ...state, layout: { ...state.layout, open: !state.layout.open } }),
  nudge: (state: SidebarState, delta: number): SidebarState => ({ ...state, layout: resize(state.layout, state.layout.width + delta) }),
  resetWidth: (state: SidebarState): SidebarState => ({ ...state, layout: resize(state.layout, DEFAULT_WIDTH) }),
  reset: (state: SidebarState): SidebarState => ({ ...state, layout: defaultLayout }),
  /** 保存した値から戻す。壊れた値なら初期値 */
  restore: (state: SidebarState, saved: unknown): SidebarState => ({ ...state, layout: restore(saved) }),
  startResize: (state: SidebarState): SidebarState => ({ ...state, drag: { width: null } }),
  previewResize: (state: SidebarState, requestedWidth: number): SidebarState => {
    const width = clamp(requestedWidth);
    if (!state.drag || state.drag.width === width) return state;
    return { ...state, drag: { width } };
  },
  finishResize: (state: SidebarState): SidebarState => {
    if (!state.drag) return state;
    const { width } = state.drag;
    return { layout: width === null ? state.layout : resize(state.layout, width), drag: null };
  },
};
