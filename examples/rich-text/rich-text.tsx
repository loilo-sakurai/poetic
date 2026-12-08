import { stanza, html, Island, type IslandElement, css, type Props } from "poetic";
import { persisted } from "../support.ts";
import * as model from "./note.model.ts";

/**
 * DOMParser に渡す文字列用の内部ポリシー。入力をそのまま通すだけで、外には出さない。
 * Trusted Types を強制する配信(require-trusted-types-for 'script')でも、サニタイザー自身が動くようにするためにある。
 */
// ビルド時(window のない環境)でも読み込めるようにしてある
const trustedTypes = typeof window === "undefined" ? undefined : window.trustedTypes;
const parsePolicy = trustedTypes?.createPolicy("rich-text-parse", { createHTML: input => input });

/** 保存した HTML から、スクリプトになりうるものを外した文字列にする */
function sanitizeText(html: string): string {
  const input = parsePolicy ? parsePolicy.createHTML(`<body>${html}</body>`) : `<body>${html}</body>`;
  const doc = new DOMParser().parseFromString(input as string, "text/html");
  for (const el of doc.body.querySelectorAll("script, style, iframe, object, embed, link, meta")) el.remove();
  for (const el of doc.body.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      if (attr.name.startsWith("on") || /^\s*javascript:/i.test(attr.value)) el.removeAttribute(attr.name);
    }
  }
  return doc.body.innerHTML;
}

/** 島に入れる HTML。サニタイズした結果だけを TrustedHTML にする(島への書き込みは setTrustedHTML だけ) */
const sanitizePolicy = trustedTypes?.createPolicy("rich-text-sanitize", { createHTML: sanitizeText });
function sanitize(html: string): TrustedHTML {
  // Trusted Types のないブラウザでは、サニタイズした文字列がそのまま innerHTML に入る
  return sanitizePolicy ? sanitizePolicy.createHTML(html) : sanitizeText(html) as unknown as TrustedHTML;
}

const countChars = (el: IslandElement) => [...(el.textContent ?? "").replace(/\s/g, "")].length;

/**
 * リッチテキストの編集欄。本文は島(contenteditable)の中にあり、ブラウザが構造を作る。
 * ランタイムが描くのは、ツールバーの押下状態と文字数だけ。
 */
export const Editor = stanza(({ useState, useRef, useDerive }, props: Props<{ body: string; commit: (body: string) => void }>) => {
  const [state, actions] = useState(model.editorInitial, model.editorActions);
  const view = useDerive(state, model.editorView);
  const saved = useDerive(props, d => ({ body: d.body }));
  const bold = useRef("button");
  const italic = useRef("button");
  const list = useRef("button");
  const save = useRef("button");
  const revert = useRef("button");
  const body = useRef(Island);

  return {
    view: html(
      <div class="editor">
        <div class="toolbar" role="toolbar" aria-label="書式">
          <button type="button" ref={bold} aria-pressed={state.bind.bold} aria-label="太字"><b>B</b></button>
          <button type="button" ref={italic} aria-pressed={state.bind.italic} aria-label="斜体"><i>I</i></button>
          <button type="button" ref={list} aria-pressed={state.bind.list}>箇条書き</button>
          <span class="status">{view.bind.status}</span>
          <button type="button" ref={revert} disabled={view.bind.clean}>戻す</button>
          <button type="button" ref={save} disabled={view.bind.clean}>保存</button>
        </div>
        <Island ref={body} class="body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="本文" />
      </div>
    ),
    style: css`
      :scope { border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
      .toolbar { display: flex; gap: 4px; align-items: center; padding: 6px; border-bottom: 1px solid var(--border); background: var(--surface); }
      .toolbar button { min-width: 32px; }
      .toolbar button[aria-pressed="true"] { background: var(--accent, #2563eb); color: white; }
      .status { margin-left: auto; margin-right: 8px; color: var(--muted); font-size: 12px; }
      .body { min-height: 160px; padding: 10px 12px; outline: none; line-height: 1.7; }
      .body:empty::before { content: "本文を書く"; color: var(--muted); }
      .body p { margin: 0 0 8px; }
    `,
    connect: ({ use, signal }) => {
      const el = use(body);   // 島:生の要素。中は自由に書いてよい
      const { commit } = use(props);
      const current = use(state);
      const act = use(actions);

      const load = (html: string) => {
        el.setTrustedHTML(sanitize(html));
        act.clean(countChars(el));
      };
      load(use(props).body);

      // 外 → 島:保存した本文が変わったら(保存した値の読み込みなど)、未保存の変更がなければ入れ直す
      use(saved).subscribe(({ body: next }) => {
        if (!current.get().dirty && sanitizeText(next) !== el.innerHTML) load(next);
      }, { signal });

      // 島 → 外:中身は島に置いたまま、文字数と書式だけを状態に入れる
      el.addEventListener("input", () => act.edited(countChars(el)), { signal });
      const readFormat = () => act.format({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        list: document.queryCommandState("insertUnorderedList"),
      });
      document.addEventListener("selectionchange", () => {
        const selection = document.getSelection();
        if (selection?.anchorNode && el.contains(selection.anchorNode)) readFormat();
      }, { signal });

      // 書式のボタン:押しても選択範囲を失わないように、mousedown の既定の動作を止める
      for (const [button, command] of [[bold, "bold"], [italic, "italic"], [list, "insertUnorderedList"]] as const) {
        const handle = use(button);
        handle.addEventListener("mousedown", event => event.preventDefault(), { signal });
        handle.addEventListener("click", () => {
          el.focus();
          document.execCommand(command);   // 島の中の DOM は、ブラウザが書き換える
          readFormat();
          act.edited(countChars(el));
        }, { signal });
      }

      // 確定:島の中身を読んで、依存の関数で親の状態に入れる
      const doSave = () => {
        commit(sanitizeText(el.innerHTML));
        act.clean(countChars(el));
      };
      use(save).addEventListener("click", doSave, { signal });
      use(revert).addEventListener("click", () => load(use(props).body), { signal });
      el.addEventListener("keydown", event => {
        if ((event.metaKey || event.ctrlKey) && event.key === "s") { event.preventDefault(); doSave(); }
      }, { signal });
    },
  };
});

/** 保存した本文を読むだけで表示する。HTML の文字列は束縛では描けないので、これも島に入れる */
export const Preview = stanza(({ useRef, useDerive }, props: Props<{ body: string }>) => {
  const view = useDerive(props, d => ({ body: d.body }));
  const out = useRef(Island);

  return {
    view: html(
      <div class="preview">
        <Island ref={out} class="out" />
      </div>
    ),
    style: css`
      :scope { padding: 10px 12px; border: 1px dashed var(--border); border-radius: 8px; line-height: 1.7; }
      .out p { margin: 0 0 8px; }
    `,
    connect: ({ use, signal }) => {
      const el = use(out);
      el.setTrustedHTML(sanitize(use(props).body));
      use(view).subscribe(({ body }) => { el.setTrustedHTML(sanitize(body)); }, { signal });
    },
  };
});

/** 本文の持ち主。編集欄を条件で置き、保存した本文を localStorage に書く */
export const Note = stanza(({ useState, useDerive }) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, st => ({ toggle: st.open ? "編集欄を閉じる" : "編集欄を開く" }));

  return {
    view: html(
      <section class="note">
        <div class="bar">
          <button type="button" onClick={actions.toggle} aria-expanded={state.bind.open}>{view.bind.toggle}</button>
        </div>
        <Editor present={state.bind.open} body={state.bind.body} commit={actions.commit} />
        <h2>保存した内容</h2>
        <Preview body={state.bind.body} />
      </section>
    ),
    style: css`
      :scope { display: grid; gap: 10px; }
      h2 { font-size: 14px; margin: 8px 0 0; color: var(--muted); }
    `,
    connect: ({ use, signal }) => {
      const store = persisted<string | null>(localStorage, "stanza.rich-text.body", null);
      use(actions).restore(store.read());
      use(state).subscribe(st => store.write(st.body), { signal });
    },
  };
});
