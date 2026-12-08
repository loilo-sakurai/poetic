// 文書の一覧のストア:フォリオが提供し、件数・一覧・詳細のスタンザが useStore で読む。型と名前だけ。
import { createStore } from "poetic";
import type { LibraryState } from "./library.model.ts";

export interface LibraryActions {
  add(): void;
  select(id: string): void;
  toggleStar(id: string): void;
  rename(change: { id: string; title: string }): void;
  toggleStarredOnly(): void;
}

export const libraryStore = createStore<LibraryState, LibraryActions>("library");
