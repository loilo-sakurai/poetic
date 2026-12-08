import { stanza, html, css } from "poetic";

/**
 * 回るリング。@keyframes と @property は @scope の中に書いても大域になるので、名前は useName で得る。
 * Pulse も同じラベル "spin" を使うが、返る名前が違うので衝突しない。
 */
export const Spinner = stanza(({ useState, useName }) => {
  const [state, actions] = useState({ running: true }, { toggle: st => ({ running: !st.running }) });
  const spin = useName("spin");
  const angle = useName("angle");

  return {
    view: html(
      <section class="spinner" data-running={state.bind.running}>
        <div class="ring" />
        <button type="button" onClick={actions.toggle}>止める / 動かす</button>
      </section>
    ),
    style: css`
      @property --${angle} { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
      @keyframes ${spin} { to { --${angle}: 360deg; } }
      :scope { display: flex; gap: 16px; align-items: center; }
      .ring {
        width: 48px; height: 48px; border-radius: 50%;
        background: conic-gradient(from var(--${angle}), transparent, var(--accent));
        mask: radial-gradient(circle, transparent 15px, #000 16px);
        animation: ${spin} 1.2s linear infinite;
      }
      :scope[data-running="false"] .ring { animation-play-state: paused; }
    `,
  };
});

/** 拡大縮小する点。ラベルは Spinner と同じ "spin" だが、別の @keyframes になる */
export const Pulse = stanza(({ useState, useName }) => {
  const [state, actions] = useState({ running: true }, { toggle: st => ({ running: !st.running }) });
  const spin = useName("spin");

  return {
    view: html(
      <section class="pulse" data-running={state.bind.running}>
        <div class="dot" />
        <button type="button" onClick={actions.toggle}>止める / 動かす</button>
      </section>
    ),
    style: css`
      @keyframes ${spin} { 50% { scale: 1.6; opacity: .4; } }
      :scope { display: flex; gap: 16px; align-items: center; }
      .dot { width: 24px; height: 24px; margin: 12px; border-radius: 50%; background: var(--accent); animation: ${spin} 1s ease-in-out infinite; }
      :scope[data-running="false"] .dot { animation-play-state: paused; }
    `,
  };
});
