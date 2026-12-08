// JSX の属性とイベントの型だけの検査(tsc で確かめる。node --test は .tsx を読まないので実行しない)。
// 通ってはいけない書き方に @ts-expect-error を付ける。型の穴を戻すと「未使用」になって tsc が落ちる。
import { html, stanza, type Props } from "./index.ts";

export const Checked = stanza(({ useState }) => {
  const [state, actions] = useState({ n: 0, on: false }, { go: st => st });
  return {
    view: html(
      <div class="a" id="x" title="t" tabindex={0} hidden={state.bind.on} data-x="1" aria-label="ラベル" role="group">
        {/* HTML の名前のまま書ける。data-* と aria-* は照合されない */}
        <a href="/x" target="_blank" rel="noopener">リンク</a>
        <label for="x">名前</label>
        <input type="text" name="q" readonly required maxlength={10} placeholder="検索" value={state.bind.n} />
        <button type="button" disabled={state.bind.on} onClick={actions.go} onDblClick={actions.go} onKeyDown={actions.go}>押す</button>
        <form action="/s" method="post" novalidate onSubmit={actions.go}>
          <select name="s" multiple><option value="1" selected>1</option></select>
          <textarea rows={3} cols={20} wrap="soft" />
        </form>
        <td colspan={2} />
        <svg viewBox="0 0 10 10"><path d="M0 0" stroke-width="1" onClick={actions.go} /></svg>
        <x-custom anything="ok" />

        {/* @ts-expect-error 書き間違い(class) */}
        <p clas="a" />
        {/* @ts-expect-error 要素に合わない属性(div に href はない) */}
        <div href="/x" />
        {/* @ts-expect-error React の名前(readonly と書く) */}
        <input readOnly />
        {/* @ts-expect-error React の名前(tabindex と書く) */}
        <p tabIndex={0} />
        {/* @ts-expect-error React の名前(class と書く) */}
        <p className="a" />
        {/* @ts-expect-error React の名前(for と書く) */}
        <label htmlFor="x" />
        {/* @ts-expect-error イベント名の書き間違い */}
        <button onClik={actions.go} />
        {/* @ts-expect-error React のイベント名(onDblClick と書く) */}
        <button onDoubleClick={actions.go} />
        {/* @ts-expect-error 1 つのイベントに書き方は 1 つ(onKeyDown と書く) */}
        <input onKeydown={actions.go} />
        {/* @ts-expect-error 小文字の on* は書けない */}
        <button onclick="alert(1)" />
        {/* @ts-expect-error style は書けない */}
        <p style="color: red" />
        {/* @ts-expect-error key は書けない */}
        <p key="a" />
        {/* @ts-expect-error 知らないタグでも React の名前は書けない */}
        <x-custom className="a" />
      </div>
    ),
  };
});

// 束縛の present(…):関数の引数は型から null / undefined を外した束縛
type Doc = { id: string; title: string };
const DocView = stanza((_, props: Props<{ doc: Doc }>) => ({ view: html(<h2>{props.bind.doc.bind.title}</h2>) }));

export const Narrowed = stanza(({ useState }) => {
  const [state] = useState({ doc: null as Doc | null, maybe: undefined as Doc | undefined }, {});
  return {
    view: html(
      <div>
        {state.bind.doc.present(doc => <DocView doc={doc} />)}
        {state.bind.maybe.present(doc => <p title={doc.bind.title} />)}
        {/* @ts-expect-error null を外していない束縛は、Doc を受け取る子に渡せない */}
        <DocView doc={state.bind.doc} />
        {/* @ts-expect-error 関数の外の束縛は null のまま */}
        {state.bind.doc.present(() => <DocView doc={state.bind.doc} />)}
      </div>
    ),
  };
});
