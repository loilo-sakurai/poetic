import { stanza, html, css } from "poetic";
import { describeRoot } from "../support.ts";

/** 学習用:<html> に書かれた data-* と CSS 変数を表示する。 */
export const DomView = stanza(({ useState }) => {
  const [state, actions] = useState({ text: "" }, { show: (_, text: string) => ({ text }) });

  return {
    view: html(
      <pre class="dom-view">{state.bind.text}</pre>
    ),
    style: css`:scope { grid-column: 1 / -1; }`,
    connect: ({ use, signal }) => {
      const live = use(actions);
      // <html> を読むだけ。表示は状態に入れて、ランタイムが描く
      const show = () => live.show(describeRoot());
      const observer = new MutationObserver(show);
      observer.observe(document.documentElement, { attributes: true });
      signal.addEventListener("abort", () => observer.disconnect(), { once: true });
      show();
    },
  };
});
