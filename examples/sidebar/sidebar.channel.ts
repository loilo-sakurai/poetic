// サイドバーのチャネル:ページとサイドバーの CSS が共有する契約。
import { createChannel, bool, px } from "poetic";
import { DEFAULT_WIDTH, MAX_WIDTH, MIN_WIDTH } from "./sidebar.model.ts";

export const sidebarChannel = createChannel("sidebar", {
  open: bool({ default: true }),
  width: px({ min: MIN_WIDTH, max: MAX_WIDTH, default: DEFAULT_WIDTH }),
  resizing: bool({ default: false }),
});
