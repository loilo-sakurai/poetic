import { stanza, html, css, type Props } from "poetic";
import { editorChannel } from "./editor.channel.ts";
import * as model from "./tabs.model.ts";

// ---- タブの中身(種類ごとのスタンザ) ----

interface DocNeeds {
  id: string;
  text: string;
  draft: string;
  chars: number;
  setDraft: (change: model.TextChange) => void;
  setText: (change: model.TextChange) => void;
}

/** 文書。入力中の下書きと確定した本文を親の項目に保存する。 */
export const DocView = stanza(({ useRef }, props: Props<DocNeeds>) => {
  const area = useRef("textarea");

  return {
    view: html(
      <div class="doc">
        <textarea ref={area} aria-label="本文">{props.bind.draft}</textarea>
        <p class="meta"><span>{props.bind.chars}</span> 文字(確定した本文)</p>
      </div>
    ),
    style: css`
      textarea { width: 100%; min-height: 160px; font: inherit; font-size: ${editorChannel.var("fontSize")}; padding: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--paper); color: inherit; }
      .meta { color: var(--muted); font-size: 12px; margin: 4px 0 0; }
    `,
    connect: ({ use, signal }) => {
      const field = use(area);
      const doc = use(props);
      field.addEventListener("input", () => {
        if (field.value !== doc.draft) doc.setDraft({ id: doc.id, text: field.value });
      }, { signal });
      field.addEventListener("change", () => {
        if (field.value !== doc.text || field.value !== doc.draft) doc.setText({ id: doc.id, text: field.value });
      }, { signal });
    },
  };
});

interface ImageNeeds {
  src: string;
  title: string;
  zoomed: boolean;
  toggles: number;
  toggle: () => void;
}

/** 画像。拡大状態は親が持つ。画像を置いている間だけ z キーを受け取る。 */
export const ImageView = stanza((_, props: Props<ImageNeeds>) => {
  return {
    view: html(
      <figure class="image" data-zoomed={props.bind.zoomed}>
        <img src={props.bind.src} alt={props.bind.title} />
        <figcaption>
          <button type="button" onClick={props.toggle}>拡大 / 縮小(z)</button>
          <span class="count">切り替えた回数: <b>{props.bind.toggles}</b></span>
        </figcaption>
      </figure>
    ),
    style: css`
      :scope { margin: 0; }
      img { display: block; width: 240px; border-radius: 6px; transition: width 150ms; }
      :scope[data-zoomed="true"] img { width: 100%; }
      figcaption { display: flex; gap: 12px; align-items: center; margin-top: 8px; }
      .count { color: var(--muted); font-size: 12px; }
    `,
    connect: ({ use, signal }) => {
      const { toggle } = use(props);
      window.addEventListener("keydown", event => {
        if (event.key === "z" && !(event.target instanceof HTMLTextAreaElement)) toggle();
      }, { signal });
    },
  };
});

interface FontProps {
  fontSize: number;
  fontUp: () => void;
  fontDown: () => void;
}

/** 設定。値は親の状態にあり、束縛で受け取って表示し、親のアクションで変える */
export const SettingsView = stanza((_, props: Props<FontProps>) => {
  return {
    view: html(
      <div class="settings">
        <p>文字の大きさ: <b>{props.bind.fontSize}</b>px</p>
        <button type="button" onClick={props.fontDown}>小さく</button>
        <button type="button" onClick={props.fontUp}>大きく</button>
      </div>
    ),
    style: css`
      :scope { display: flex; gap: 8px; align-items: center; }
      p { margin: 0 8px 0 0; }
    `,
  };
});

// ---- タブの行 ----

interface BodyProps extends model.TabView, FontProps {
  setDraft: (change: model.TextChange) => void;
  setText: (change: model.TextChange) => void;
  toggleZoom: (id: string) => void;
}

/** キーで使い回す行。選択中だけパネルを置き、種類に応じて中身を切り替える。 */
export const TabBody = stanza((_, props: Props<BodyProps>) => {
  return {
    view: html(
      <div class="body">
        <section present={props.bind.selected} role="tabpanel">
          <DocView present={props.bind.kind.is("doc")} id={props.bind.id} text={props.bind.text} draft={props.bind.draft} chars={props.bind.chars} setDraft={props.setDraft} setText={props.setText} />
          <ImageView present={props.bind.kind.is("image")} src={props.bind.src} title={props.bind.title} zoomed={props.bind.zoomed} toggles={props.bind.toggles} toggle={props.toggleZoom.with(props.bind.id)} />
          <SettingsView present={props.bind.kind.is("settings")} fontSize={props.bind.fontSize} fontUp={props.fontUp} fontDown={props.fontDown} />
        </section>
      </div>
    ),
    style: css`
      :scope > section { padding: 12px; }
    `,
  };
});

// ---- 全体 ----

export const Workspace = stanza(({ useState, useEach, useDerive }, props: Props<FontProps>) => {
  const [state, actions] = useState(model.initial, model.actions);
  const view = useDerive(state, model.view);
  const strip = useEach(state, model.tabs, tab => tab.id);
  const bodies = useEach(state, model.tabs, tab => tab.id);

  return {
    view: html(
      <div class="workspace">
        <div class="toolbar">
          <button type="button" onClick={actions.addDoc}>文書を開く</button>
          <button type="button" onClick={actions.addImage}>画像を開く</button>
          <button type="button" onClick={actions.openSettings}>設定</button>
          <button type="button" onClick={actions.toggleKind} disabled={view.bind.cannotToggle}>文書 ⇄ 画像</button>
          <span class="count"><span>{view.bind.count}</span> 個</span>
        </div>
        <ul class="strip" role="tablist">
          {strip.map(row => (
            <li data-kind={row.bind.kind} aria-selected={row.bind.selected}>
              <button type="button" role="tab" class="title" onClick={actions.select.with(row.bind.id)}>{row.bind.title}</button>
              <button type="button" class="close" aria-label="閉じる" onClick={actions.close.with(row.bind.id)}>×</button>
            </li>
          ))}
        </ul>
        <div class="bodies">
          {bodies.map(row => (
            <TabBody
              id={row.bind.id}
              kind={row.bind.kind}
              title={row.bind.title}
              text={row.bind.text}
              draft={row.bind.draft}
              src={row.bind.src}
              zoomed={row.bind.zoomed}
              toggles={row.bind.toggles}
              chars={row.bind.chars}
              selected={row.bind.selected}
              fontSize={props.bind.fontSize}
              setDraft={actions.setDraft}
              setText={actions.setText}
              toggleZoom={actions.toggleZoom}
              fontUp={props.fontUp}
              fontDown={props.fontDown}
            />
          ))}
        </div>
        <p present={view.bind.empty} class="empty">タブがありません</p>
      </div>
    ),
    style: css`
      .toolbar { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
      .count { color: var(--muted); font-size: 13px; margin-left: auto; }
      .strip { display: flex; gap: 2px; list-style: none; margin: 0; padding: 0; border-bottom: 1px solid var(--border); }
      .strip li { display: flex; align-items: center; border: 1px solid var(--border); border-bottom: 0; border-radius: 6px 6px 0 0; background: var(--surface); }
      .strip li[aria-selected="true"] { background: var(--paper); }
      .strip li[data-kind="doc"] .title::before { content: "📝 "; }
      .strip li[data-kind="image"] .title::before { content: "🖼 "; }
      .strip li[data-kind="settings"] .title::before { content: "⚙️ "; }
      .strip button { border: 0; background: none; padding: 4px 8px; }
      .bodies { border: 1px solid var(--border); border-top: 0; min-height: 200px; }
      .empty { color: var(--muted); }
    `,
  };
});
