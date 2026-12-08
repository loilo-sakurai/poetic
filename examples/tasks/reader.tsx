import { stanza, html, css } from "poetic";
import * as model from "./reader.model.ts";

interface Opened { id: string; pin: boolean; body: string }

/**
 * 非同期の操作(useTask)と、名前付きの引数(.with({ … }))。
 * - 読み込み(replace):別の文書を開いたら、前の読み込みを取り消して結果を捨てる
 * - 保存(queue):続けて押しても、前の保存が終わってから順に行う
 * - 送信(drop):実行中の二度押しを捨てる
 */
export const Reader = stanza(({ useState, useEach, useDerive, useTask }) => {
  const [state, actions] = useState(
    { docs: model.docs, opened: null as Opened | null, saves: 0, failSave: false, sends: 0 },
    {
      loaded: (st, opened: Opened) => ({ ...st, opened }),
      saved: (st, _at: string) => ({ ...st, saves: st.saves + 1 }),
      sent: (st, _n: number) => ({ ...st, sends: st.sends + 1 }),
      toggleFail: st => ({ ...st, failSave: !st.failSave }),
    },
  );

  // 引数は名前付きの 1 つの値。どの文書を、固定で開くか
  const load = useTask(async (arg: { id: string; pin: boolean }, { signal }) => {
    await model.wait(300 + Math.random() * 900, signal);
    return { id: arg.id, pin: arg.pin, body: model.bodyOf(arg.id) };
  }, { mode: "replace", done: actions.loaded });

  const save = useTask(async (arg: { id: string; fail: boolean }, { signal }) => {
    await model.wait(600, signal);
    if (arg.fail) throw new Error(`「${arg.id}」を保存できませんでした`);
    return new Date().toISOString();
  }, { mode: "queue", done: actions.saved });

  const send = useTask(async (_: void, { signal }) => {
    await model.wait(800, signal);
    return 1;
  }, { mode: "drop", done: actions.sent });

  const rows = useEach(state, st => st.docs, doc => doc.id);
  const view = useDerive(state, st => ({
    heading: st.opened ? `${model.docs.find(d => d.id === st.opened!.id)?.title}${st.opened.pin ? "(固定)" : "(プレビュー)"}` : "文書を選んでください",
    body: st.opened?.body ?? "",
    openedId: st.opened?.id ?? "",
    saves: `保存した回数:${st.saves}`,
    sends: `送信した回数:${st.sends}`,
  }));

  return {
    view: html(
      <div class="reader">
        <ul class="docs">
          {rows.map(row => (
            <li>
              <button type="button"
                onClick={load.run.with({ id: row.bind.id, pin: false })}
                onDblClick={load.run.with({ id: row.bind.id, pin: true })}>{row.bind.title}</button>
            </li>
          ))}
        </ul>
        <section class="pane">
          <h2>{view.bind.heading}</h2>
          <p class="loading" hidden={load.bind.pending.not()}>読み込み中…</p>
          <p class="body">{view.bind.body}</p>
          <div class="bar">
            <button type="button" class="save" onClick={save.run.with({ id: view.bind.openedId, fail: state.bind.failSave })}>保存</button>
            <label><input type="checkbox" checked={state.bind.failSave} onChange={actions.toggleFail} /> 保存を失敗させる</label>
            <span class="status" hidden={save.bind.pending.not()}>保存中…</span>
            <span class="saves">{view.bind.saves}</span>
          </div>
          <p class="error" hidden={save.bind.error.is(null)}>{save.bind.error}</p>
          <div class="bar">
            <button type="button" class="send" onClick={send.run} disabled={send.bind.pending}>送信</button>
            <span class="sends">{view.bind.sends}</span>
          </div>
        </section>
      </div>
    ),
    style: css`
      :scope { display: grid; grid-template-columns: 160px 1fr; gap: 16px; }
      .docs { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
      .docs button { width: 100%; text-align: left; }
      h2 { margin: 0 0 8px; font-size: 16px; }
      .loading, .status { color: var(--muted); }
      .bar { display: flex; gap: 12px; align-items: center; margin-top: 8px; }
      .error { color: #c62828; }
    `,
  };
});
