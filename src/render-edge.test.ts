// render.ts / attr.ts / channel.ts / jsx-runtime.ts / vite.js の境界(DOM なし)。
// render.test.ts / attr.test.ts / channel.test.ts にあるものは重ねない。
import assert from "node:assert/strict";
import { test } from "node:test";
import { Attach, Island, Slot, css, defOf, folio, html, stanza, type PropsHandle } from "./define.ts";
import { attrText } from "./attr.ts";
import { bool, color, createChannel, dimension, fontFamily, image, keyword, num, oneOf, percent, px, text } from "./channel.ts";
import { Fragment, jsx, jsxs } from "./jsx-runtime.ts";
import { jsxDEV, Fragment as DevFragment } from "./jsx-dev-runtime.ts";
import { renderFolio, renderStanza, toHTML, type OutNode } from "./render.ts";
import { stanza as vitePlugin } from "./vite.js";

const doc = (...children: unknown[]) => jsx("body", { children: jsx(Attach, { to: "#app", children }) });
const markup = (r: ReturnType<typeof renderFolio>) => r.mounts.map(m => toHTML(m.nodes)).join("");
/** スタンザを 1 つ置いたページを描く */
const place = (S: unknown) => markup(renderFolio(folio(() => ({ view: html(doc(jsx(S, {}))) }))));
/** view だけのスタンザ */
const plain = (view: unknown, style?: string) => stanza(() => ({ view: html(view as never), ...(style ? { style: style as never } : {}) }));
const el = (tag: string, attrs: [string, string][] = [], children: OutNode[] = []): OutNode => ({ kind: "element", tag, attrs, children });
const txt = (text: string): OutNode => ({ kind: "text", text });

// ---------------------------------------------------------------- toHTML

test("toHTML:テキストは & < > をエスケープし、引用符は逃がさない。実体参照らしい文字列も & から逃がす", () => {
  assert.equal(toHTML([txt(`a & b < c > "d" 'e'`)]), `a &amp; b &lt; c &gt; "d" 'e'`);
  assert.equal(toHTML([txt("&lt;")]), "&amp;lt;");
});

test("toHTML:属性値は & \" < > をエスケープし、空の値は名前だけ書く", () => {
  assert.equal(toHTML([el("a", [["title", `x"y&z<w>'v`]])]), `<a title="x&quot;y&amp;z&lt;w&gt;'v"></a>`);
  assert.equal(toHTML([el("input", [["disabled", ""], ["value", "0"]])]), `<input disabled value="0">`);
});

test("toHTML:void 要素は閉じタグを書かず、子があっても書かない。それ以外は空でも閉じる", () => {
  for (const tag of ["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]) {
    assert.equal(toHTML([el(tag, [], [txt("x")])]), `<${tag}>`, tag);
  }
  assert.equal(toHTML([el("div")]), "<div></div>");
  assert.equal(toHTML([el("my-widget")]), "<my-widget></my-widget>");
  assert.equal(toHTML([el("p", [], [el("br"), txt("a")])]), "<p><br>a</p>");
});

test("toHTML:空の配列は空文字列、複数の根は順に並べる", () => {
  assert.equal(toHTML([]), "");
  assert.equal(toHTML([txt("a"), el("b"), txt("c")]), "a<b></b>c");
});

test("描いた結果のテキストと属性値は、描画を通してもエスケープされる", () => {
  const out = place(plain(jsx("p", { title: `a"b<c>&`, children: "<script>alert(1)</script> & 'x'" })));
  assert.match(out, /<p title="a&quot;b&lt;c&gt;&amp;"[^>]*>&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; 'x'<\/p>/);
});

test("SVG の要素と属性は、大文字小文字を保って書き出す", () => {
  const out = place(plain(jsx("svg", { viewBox: "0 0 10 10", children: jsx("path", { d: "M0 0L1 1", strokeWidth: 2 }) })));
  assert.match(out, /<svg viewBox="0 0 10 10"[^>]*><path d="M0 0L1 1" strokeWidth="2"><\/path><\/svg>/);
  // xlink:href も URL 属性として検査する
  const bad = place(plain(jsx("svg", { children: jsx("use", { "xlink:href": "javascript:alert(1)" }) })));
  assert.doesNotMatch(bad, /xlink:href/);
  assert.match(place(plain(jsx("svg", { children: jsx("use", { "xlink:href": "#icon" }) }))), /<use xlink:href="#icon"><\/use>/);
});

test("void 要素に子を書くと描画エラー。子のない void 要素は書ける", () => {
  assert.throws(() => place(plain(jsx("div", { children: jsx("br", { children: "x" }) }))), /<br> は子を持てません/);
  assert.throws(() => place(plain(jsx("div", { children: jsx("input", { children: jsx("b", {}) }) }))), /<input> は子を持てません/);
  assert.match(place(plain(jsx("div", { children: [jsx("br", {}), jsx("hr", {})] }))), /<div[^>]*><br><hr><\/div>/);
});

// ---------------------------------------------------------------- 真偽値属性・テキスト

test("真偽値の属性:true は名前だけ、false と null と undefined は省く。aria-* と data-* は文字列にする", () => {
  const out = place(plain(jsx("button", {
    disabled: true, hidden: false, inert: null, autofocus: undefined,
    "aria-pressed": false, "aria-expanded": true, "data-open": true, "data-closed": false, tabindex: 0, title: "",
  })));
  assert.match(out, /<button disabled aria-pressed="false" aria-expanded="true" data-open="true" data-closed="false" tabindex="0" title[ >]/);
  assert.doesNotMatch(out, /hidden|inert|autofocus/);
});

test("テキストの子:0 は書き、false / true / null / undefined は書かない。配列は平らにして並べる", () => {
  const out = place(plain(jsx("p", { children: [0, false, true, null, undefined, ["a", ["b", 1]], ""] })));
  assert.match(out, /<p [^>]*>0ab1<\/p>/);
});

test("テキストの束縛:値が 0 や false なら書き、null と undefined は空にする", () => {
  const S = stanza(({ useState }) => {
    const [state] = useState({ zero: 0, no: false, empty: "", nothing: null as string | null, missing: undefined as string | undefined }, {});
    return { view: html(jsx("div", { children: [
      jsx("b", { children: state.bind.zero }), jsx("i", { children: state.bind.no }), jsx("u", { children: state.bind.empty }),
      jsx("s", { children: state.bind.nothing }), jsx("q", { children: state.bind.missing }),
    ] })) };
  });
  const out = place(S);
  assert.match(out, /<b [^>]*>0<\/b>/);
  assert.match(out, /<i [^>]*>false<\/i>/);
  assert.match(out, /<u [^>]*><\/u>/);
  assert.match(out, /<s [^>]*><\/s>/);
  assert.match(out, /<q [^>]*><\/q>/);
});

test("属性の束縛:真偽値は属性の有無、is() と not() は比べた結果で決まる。値が null なら属性を省く", () => {
  const S = stanza(({ useState }) => {
    const [state] = useState({ closed: true, open: false, kind: "doc", label: null as string | null }, {});
    return { view: html(jsx("div", { children: [
      jsx("a", { hidden: state.bind.closed, class: "a" }),
      jsx("a", { hidden: state.bind.open, class: "b" }),
      jsx("a", { hidden: state.bind.closed.not(), class: "c" }),
      jsx("a", { hidden: state.bind.kind.is("doc"), class: "d" }),
      jsx("a", { hidden: state.bind.kind.is("pdf"), class: "e" }),
      jsx("a", { "aria-pressed": state.bind.open, class: "f" }),
      jsx("a", { title: state.bind.label, class: "g" }),
    ] })) };
  });
  const out = place(S);
  const has = (cls: string) => new RegExp(`<a [^>]*class="${cls}"`).exec(out)![0];
  assert.match(has("a"), /<a hidden /);
  assert.doesNotMatch(has("b"), /hidden/);
  assert.doesNotMatch(has("c"), /hidden/);
  assert.match(has("d"), /<a hidden /);
  assert.doesNotMatch(has("e"), /hidden/);
  assert.match(has("f"), /aria-pressed="false"/);
  assert.doesNotMatch(has("g"), /title=/);
});

// ---------------------------------------------------------------- render.ts の検査(既存にないもの)

test("style 属性は、要素にも島にも書けない", () => {
  assert.throws(() => place(plain(jsx("p", { style: "color: red" }))), /style 属性は書けません/);
  assert.throws(() => place(plain(jsx("p", { style: 1 }))), /style 属性は書けません/);
});

test("イベント属性:Actions のハンドル以外、別のスタンザの操作は描画エラー", () => {
  assert.throws(() => place(plain(jsx("button", { onClick: "alert(1)" }))), /onClick には Actions のハンドル/);
  assert.throws(() => place(plain(jsx("button", { onClick: () => {} }))), /onClick には Actions のハンドル/);
  assert.throws(() => place(plain(jsx("button", { onClick: null }))), /onClick には Actions のハンドル/);
  let foreign: any;
  defOf(stanza(({ useState }) => { [, foreign] = useState({}, { go: s => s }); return { view: html(jsx("p", {})) }; }));
  assert.throws(() => place(plain(jsx("button", { onClick: foreign.go }))), /別のスタンザの操作です/);
});

test("操作の引数の束縛は、使える場所でだけ書ける(行の外の row、別のスタンザの状態は描画エラー)", () => {
  let leaked: any;
  const S = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: [{ id: "a" }] }, { pick: (st, _: string) => st });
    const rows = useEach(state, st => st.items, i => i.id);
    const list = rows.map(row => { leaked = row; return jsx("li", {}); });
    return { view: html(jsx("div", { children: [jsx("ul", { children: list }), jsx("button", { onClick: actions.pick.with(leaked.bind.id) })] })) };
  });
  assert.throws(() => place(S), /行の束縛.*その rows\.map\(…\) の中でだけ/);

  let foreign: any;
  defOf(stanza(({ useState }) => { [foreign] = useState({ x: "a" }, {}); return { view: html(jsx("p", {})) }; }));
  const T = stanza(({ useState }) => {
    const [, actions] = useState({}, { pick: (st, _: string) => st });
    return { view: html(jsx("button", { onClick: actions.pick.with(foreign.bind.x) })) };
  });
  assert.throws(() => place(T), /別のスタンザの状態です/);
});

test("テキストの束縛が唯一の子でないと描画エラー", () => {
  const S = (children: (b: unknown) => unknown) => stanza(({ useState }) => {
    const [state] = useState({ x: "a" }, {});
    return { view: html(jsx("p", { children: children(state.bind.x) } as never)) };
  });
  assert.throws(() => place(S(b => ["前", b])), /テキストの束縛は、要素のただ 1 つの子/);
  assert.throws(() => place(S(b => [b, jsx("b", {})])), /テキストの束縛は、要素のただ 1 つの子/);
  assert.throws(() => place(S(b => [b, b])), /テキストの束縛は、要素のただ 1 つの子/);
  // 1 要素の配列は唯一の子として扱う
  assert.match(place(S(b => [b])), /<p [^>]*>a<\/p>/);
});

test("別のスタンザの束縛は、テキストにも属性にも使えない", () => {
  let foreign: any;
  defOf(stanza(({ useState }) => { [foreign] = useState({ x: "a" }, {}); return { view: html(jsx("p", {})) }; }));
  assert.throws(() => place(plain(jsx("p", { children: foreign.bind.x }))), /別のスタンザの状態です/);
  assert.throws(() => place(plain(jsx("p", { title: foreign.bind.x }))), /別のスタンザの状態です/);
  assert.throws(() => place(plain(jsx("p", { focus: foreign.bind.x }))), /別のスタンザの状態です/);
});

test("focus には真偽値の束縛を渡し、属性は書かない", () => {
  assert.throws(() => place(plain(jsx("input", { focus: true }))), /focus には真偽値の束縛/);
  assert.throws(() => place(plain(jsx("input", { focus: "yes" }))), /focus には真偽値の束縛/);
  const S = stanza(({ useState }) => {
    const [state] = useState({ on: false }, {});
    return { view: html(jsx("input", { focus: state.bind.on })) };
  });
  assert.doesNotMatch(place(S), /<input [^>]*\bfocus=/);
});

test("ref:ハンドル以外、タグ違い、別のスタンザのものは描画エラー。ref は属性として書かれず、ハンドルの名前で引ける", () => {
  assert.throws(() => place(plain(jsx("button", { ref: "x" }))), /ref には Refs のハンドル/);
  assert.throws(() => place(plain(jsx("button", { ref: null }))), /ref には Refs のハンドル/);
  const wrongTag = stanza(({ useRef }) => ({ view: html(jsx("button", { ref: useRef("input") })) }));
  assert.throws(() => place(wrongTag), /<input> のはずですが <button> に付いています/);
  let foreign: any;
  defOf(stanza(({ useRef }) => { foreign = useRef("button"); return { view: html(jsx("p", {})) }; }));
  assert.throws(() => place(plain(jsx("button", { ref: foreign }))), /別のスタンザの ref です/);
  assert.throws(() => defOf(stanza(({ useRef }) => { useRef(1 as never); return { view: html(jsx("p", {})) }; })), /useRef にはタグ名か Island/);
});

test("値に書けないもの(関数、オブジェクト、別の操作)を属性に書くと描画エラー", () => {
  assert.throws(() => place(plain(jsx("p", { title: {} }))), /属性 title に書けない値です/);
  assert.throws(() => place(plain(jsx("p", { title: [1] }))), /属性 title に書けない値です/);
  assert.throws(() => place(plain(jsx("p", { title: () => "x" }))), /属性 title に書けない値です/);
  const S = stanza(({ useState }) => {
    const [, actions] = useState({}, { go: s => s });
    return { view: html(jsx("p", { title: actions.go })) };
  });
  assert.throws(() => place(S), /属性 title に書けない値です/);
});

test("フォリオの根の <html> / <body> は、フォリオの外ではどの深さでも置けない", () => {
  assert.throws(() => place(plain(jsx("html", {}))), /根が <html> のスタンザは folio\(…\) で定義します/);
  assert.throws(() => place(plain(jsx("div", { children: jsx("html", {}) }))), /<html> はフォリオの根にだけ/);
});

test("スタンザの view の根は要素 1 つ。テキストだけ、複数、空は描画エラー(空白だけのテキストは数えない)", () => {
  assert.throws(() => place(plain("ただのテキスト")), /view にはマークアップ/);
  assert.throws(() => place(plain([jsx("p", {}), jsx("p", {})])), /根の要素を 1 つにします/);
  assert.throws(() => place(plain([])), /根の要素を 1 つにします/);
  assert.throws(() => place(plain(null)), /view にはマークアップ/);
  assert.throws(() => place(plain(["x", "y"])), /根の要素を 1 つにします/);
  assert.match(place(plain(["\n  ", jsx("p", { children: "x" }), "\n"])), /<p [^>]*>x<\/p>/);
});

test("一覧:rows.map は要素のただ 1 つの子。ほかの子と並べると描画エラー", () => {
  const S = stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [{ id: "a" }] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: ["見出し", rows.map(row => jsx("li", { "data-id": row.bind.id }))] })) };
  });
  assert.throws(() => place(S), /rows\.map\(…\) は、要素のただ 1 つの子/);
  // ただ 1 つの子なら通る
  const R = stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [{ id: "a" }] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("div", { children: [jsx("b", {}), jsx("ul", { children: rows.map(row => jsx("li", { "data-id": row.bind.id })) })] })) };
  });
  assert.doesNotThrow(() => place(R));
  // view の根に置くと、根は要素 1 つという検査で落ちる
  const Root = stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [{ id: "a" }] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(rows.map(row => jsx("li", { "data-id": row.bind.id })) as never) };
  });
  assert.throws(() => place(Root), /根の要素を 1 つにします/);
});

test("一覧:行の根が要素 1 つでない、行に Slot がある、キーが重複すると描画エラー", () => {
  const list = (row: (r: any) => unknown, items: { id: string }[] = [{ id: "a" }]) => stanza(({ useState, useEach }) => {
    const [state] = useState({ items }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(r => row(r) as never) })) };
  });
  assert.throws(() => place(list(() => [jsx("li", {}), jsx("li", {})])), /一覧の行は根の要素.*1 つにします/);
  assert.throws(() => place(list(() => "テキスト")), /一覧の行は根の要素.*1 つにします/);
  assert.throws(() => place(list(() => jsx("li", { children: jsx(Slot, {}) }))), /一覧の行の中に Slot は置けません/);
  assert.throws(() => place(list(r => jsx("li", { children: r.bind.id }), [{ id: "a" }, { id: "b" }, { id: "a" }])), /一覧のキー a が重複しています/);
  // 空白のテキストは行の根に数えない
  assert.doesNotThrow(() => place(list(() => [" ", jsx("li", {}), "\n"])));
});

test("一覧:空の一覧は行のテンプレートだけ、項目があればその数だけ行が増える", () => {
  const list = (items: { id: string; text: string }[]) => stanza(({ useState, useEach }) => {
    const [state] = useState({ items }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(r => jsx("li", { children: r.bind.text })) })) };
  });
  const count = (out: string) => out.match(/<li[ >]/g)?.length ?? 0;
  assert.equal(count(place(list([]))), 1);
  const two = place(list([{ id: "a", text: "甲" }, { id: "b", text: "乙" }]));
  assert.equal(count(two), 3);
  assert.match(two, />甲<\/li>/);
  assert.match(two, />乙<\/li>/);
});

test("一覧:同じスタンザの中で入れ子にできない。別のスタンザの一覧は置けない", () => {
  const nested = stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [{ id: "a" }], subs: [{ id: "x" }] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    const subs = useEach(state, st => st.subs, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(() => jsx("li", { children: jsx("ol", { children: subs.map(() => jsx("li", {})) }) })) })) };
  });
  assert.throws(() => place(nested), /一覧を入れ子にはできません/);

  let foreign: any;
  defOf(stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [{ id: "a" }] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    foreign = rows.map(() => jsx("li", {}));
    return { view: html(jsx("ul", {})) };
  }));
  assert.throws(() => place(plain(jsx("ul", { children: foreign }))), /別のスタンザの一覧です/);
});

test("一覧:別の一覧の row の束縛は使えない", () => {
  const S = stanza(({ useState, useEach }) => {
    const [state] = useState({ a: [{ id: "a" }], b: [{ id: "b" }] }, {});
    const as = useEach(state, st => st.a, i => i.id);
    const bs = useEach(state, st => st.b, i => i.id);
    let aRow: any;
    const left = as.map(r => { aRow = r; return jsx("li", {}); });
    const right = bs.map(() => jsx("li", { children: aRow.bind.id }));
    return { view: html(jsx("div", { children: [jsx("ul", { children: left }), jsx("ol", { children: right })] })) };
  });
  assert.throws(() => place(S), /行の束縛.*その rows\.map\(…\) の中でだけ/);
});

test("一覧の行がスタンザのとき:条件と子要素は付けられず、行の中の要素にスタンザは置けない", () => {
  const Item = stanza(() => ({ view: html(jsx("li", {})) }));
  const rowOf = (row: (r: any) => unknown) => stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [{ id: "a" }], on: true }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(r => row({ r, state }) as never) })) };
  });
  assert.doesNotThrow(() => place(rowOf(() => jsx(Item, {}))));
  assert.throws(() => place(rowOf(({ state }) => jsx(Item, { present: state.bind.on }))), /一覧の行のスタンザに条件は付けられません/);
  assert.throws(() => place(rowOf(() => jsx(Item, { children: jsx("b", {}) }))), /一覧の行のスタンザに子要素は渡せません/);
  assert.throws(() => place(rowOf(() => jsx("li", { children: jsx(Item, {}) }))), /一覧の行の中にはスタンザを置けません/);
});

test("条件:Slot や Island を含む要素は条件で出し入れできない", () => {
  const S = (child: (tools: any) => unknown) => stanza(({ useState, useRef }) => {
    const [state] = useState({ open: false }, {});
    return { view: html(jsx("div", { children: jsx("section", { present: state.bind.open, children: child({ useRef }) } as never) })) };
  });
  assert.throws(() => place(S(() => jsx(Slot, {}))), /条件で出し入れする要素の中に Slot は置けません/);
  assert.throws(() => place(S(({ useRef }) => jsx(Island, { ref: useRef(Island) }))), /条件で出し入れする要素の中に Island は置けません/);
});

test("Slot:書けるのは class(文字列)だけ。置かれていなければ空の差し込み口になる", () => {
  const Panel = (props: Record<string, unknown>) => stanza(() => ({ view: html(jsx("div", { children: jsx(Slot, props) })) }));
  assert.throws(() => place(Panel({ id: "x" })), /Slot に書けるのは class\(文字列\)だけです\(id\)/);
  assert.throws(() => place(Panel({ class: 1 })), /Slot に書けるのは class\(文字列\)だけです\(class\)/);
  const bare = place(Panel({ class: "body" }));
  assert.match(bare, /<div data-slot class="body"><\/div>/);
  assert.doesNotMatch(bare, /data-slot-owner/);
});

test("Slot:置いた側の children は、置いた側のものとして差し込み口の中に描く", () => {
  const Panel = stanza(() => ({ view: html(jsx("section", { children: jsx(Slot, { class: "body" }) })) }));
  const Parent = stanza(({ useState }) => {
    const [state] = useState({ t: "本文" }, {});
    return { view: html(jsx("div", { children: jsx(Panel, { children: [jsx("p", { children: state.bind.t }), "末尾"] }) })) };
  });
  const out = place(Parent);
  assert.match(out, new RegExp(`<div data-slot class="body" data-slot-owner="${defOf(Parent).id}"><p [^>]*>本文</p>末尾</div>`));
});

test("Slot:子要素を渡せるのは Slot が 1 つのスタンザだけ。差し込み口を先へ渡すことはできない", () => {
  const None = plain(jsx("div", {}));
  const Two = plain(jsx("div", { children: [jsx(Slot, {}), jsx(Slot, {})] }));
  const One = plain(jsx("div", { children: jsx(Slot, {}) }));
  const via = (Child: unknown, children: unknown) => plain(jsx("div", { children: jsx(Child, { children }) }));
  assert.throws(() => place(via(None, jsx("b", {}))), /<Slot \/> を持たないので、子要素は渡せません/);
  assert.throws(() => place(via(Two, jsx("b", {}))), /<Slot \/> は 1 つだけ書けます/);
  assert.throws(() => place(via(One, jsx(Slot, {}))), /子要素の中に Slot は書けません/);
  assert.throws(() => place(via(One, jsx("i", { children: jsx(Slot, {}) }))), /子要素の中に Slot は書けません/);
  // 空白だけの子は渡していないのと同じ
  assert.doesNotThrow(() => place(via(None, "  \n ")));
});

test("Slot の中身を持つスタンザの CSS は、差し込み口の中にもスコープし、根を主語にした規則に :not([data-slot]) を付ける", () => {
  const Panel = plain(jsx("section", { children: jsx(Slot, {}) }));
  const Parent = stanza(() => ({
    view: html(jsx("div", { children: jsx(Panel, { children: jsx("p", {}) }) })),
    style: css`
      :scope { gap: 1px; }
      :scope > p { color: red; }
      &.x, p { margin: 0; }
      :scope::before { content: ""; }
    `,
  }));
  const App = folio(() => ({ view: html(doc(jsx(Parent, {}))) }));
  const r = renderFolio(App);
  const id = defOf(Parent).id;
  const parentCss = r.styles.find(s => s.id === id)!.css;
  assert.ok(parentCss.startsWith(`@scope ([data-stanza="${id}"], [data-slot-owner="${id}"]) to `));
  assert.match(parentCss, /:scope:not\(\[data-slot\]\)\s*\{ gap: 1px; \}/);
  assert.match(parentCss, /:scope > p\s*\{ color: red; \}/);   // 先祖の位置の :scope はそのまま
  assert.match(parentCss, /&\.x:not\(\[data-slot\]\),\s*p\s*\{ margin: 0; \}/);
  assert.match(parentCss, /:scope:not\(\[data-slot\]\)::before/);
});

test("Slot の中身を持たないスタンザの CSS には、差し込み口のスコープも :not も付けない", () => {
  const S = plain(jsx("div", {}), ":scope { gap: 1px; }");
  const r = renderFolio(folio(() => ({ view: html(doc(jsx(S, {}))) })));
  assert.doesNotMatch(r.css, /data-slot-owner/);
  assert.doesNotMatch(r.css, /:not\(\[data-slot\]\)/);
});

test("Island:ref が要る。束縛、イベント、focus、object、style は書けない。根や一覧の行の根にはできない", () => {
  const isl = (props: (tools: any) => Record<string, unknown>, extra?: (tools: any) => unknown) => stanza((tools: any) => {
    const [state, actions] = tools.useState({ v: "a" }, { go: (s: any) => s });
    return { view: html(jsx("div", { children: jsx(Island, props({ ...tools, state, actions })) as never })) };
  });
  assert.throws(() => place(isl(() => ({}))), /Island には ref を付けます/);
  assert.throws(() => place(isl(({ useRef }) => ({ ref: useRef("div") }))), /Island の ref には useRef\(Island\)/);
  assert.throws(() => place(isl(() => ({ ref: "x" }))), /Island の ref には useRef\(Island\)/);
  assert.throws(() => place(isl(({ useRef }) => ({ ref: useRef(Island), style: "x" }))), /style 属性は書けません/);
  assert.throws(() => place(isl(({ useRef, state }) => ({ ref: useRef(Island), title: state.bind.v }))), /Island には束縛もイベントも書けません\(title\)/);
  assert.throws(() => place(isl(({ useRef, actions }) => ({ ref: useRef(Island), onClick: actions.go }))), /Island には束縛もイベントも書けません\(onClick\)/);
  assert.throws(() => place(isl(({ useRef, state }) => ({ ref: useRef(Island), focus: state.bind.v }))), /Island には束縛もイベントも書けません\(focus\)/);
  assert.throws(() => place(isl(({ useRef }) => ({ ref: useRef(Island), "data-x": {} }))), /属性 data-x に書けない値です/);
  assert.throws(() => place(isl(({ useRef }) => ({ ref: useRef(Island), onFoo: "x" }))), /Island には束縛もイベントも書けません\(onFoo\)/);
  let foreign: any;
  defOf(stanza(({ useRef }) => { foreign = useRef(Island); return { view: html(jsx("p", {})) }; }));
  assert.throws(() => place(isl(() => ({ ref: foreign }))), /別のスタンザの ref です/);

  const root = stanza(({ useRef }) => ({ view: html(jsx(Island, { ref: useRef(Island) } as never)) }));
  assert.throws(() => place(root), /Island はスタンザや一覧の行の根にはできません/);
  const inRow = stanza(({ useState, useEach, useRef }) => {
    const [state] = useState({ items: [{ id: "a" }] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    const ref = useRef(Island);
    return { view: html(jsx("div", { children: rows.map(() => jsx(Island, { ref } as never)) })) };
  });
  assert.throws(() => place(inRow), /Island はスタンザや一覧の行の根にはできません/);
});

test("Island:class や contenteditable などの束縛でない属性は書き、中身は書かない。URL 属性は検査する", () => {
  const S = stanza(({ useRef }) => ({ view: html(jsx("div", { children: jsx(Island, { ref: useRef(Island), class: "body", contenteditable: "true", hidden: false, "aria-label": "本文", "data-url": "x", src: "javascript:x" } as never) })) }));
  const out = place(S);
  assert.match(out, /<div data-island class="body" contenteditable="true" aria-label="本文" data-url="x" data-ref="[^"]+"><\/div>/);
  assert.doesNotMatch(out, /javascript:|src=|hidden/);
});

test("置き場所の属性(props):受け取らないスタンザに渡す、受け取るのに渡さない、渡せない値は描画エラー", () => {
  const NoProps = plain(jsx("p", {}));
  const WithProps = stanza((_, props: PropsHandle<{ a: string }>) => ({ view: html(jsx("p", { children: props.bind.a })) }));
  const via = (Child: unknown, props: Record<string, unknown>) => plain(jsx("div", { children: jsx(Child, props) }));
  assert.throws(() => place(via(NoProps, { a: "x", b: 1 })), /props を受け取っていないので、属性\(a、b\)は渡せません/);
  assert.throws(() => place(via(WithProps, {})), /props を受け取ります/);
  assert.throws(() => place(via(WithProps, { a: {} })), /a に渡せない値です/);
  assert.throws(() => place(via(WithProps, { a: () => 1 })), /a に渡せない値です/);
  assert.throws(() => place(via(WithProps, { a: undefined })), /a に渡せない値です/);
  assert.throws(() => place(via(WithProps, { a: [1] })), /a に渡せない値です/);
  for (const ok of ["s", 0, false, null]) assert.doesNotThrow(() => place(via(WithProps, { a: ok })));
});

test("props に別のスタンザの操作・状態を渡すと描画エラー。props の束縛は親の値で描く", () => {
  const Child = stanza((_, props: PropsHandle<{ f: () => void; v: string }>) => ({ view: html(jsx("button", { onClick: props.f, children: props.bind.v })) }));
  let foreign: any, foreignActions: any;
  defOf(stanza(({ useState }) => { [foreign, foreignActions] = useState({ x: "a" }, { go: s => s }); return { view: html(jsx("p", {})) }; }));
  const via = (props: (own: any) => Record<string, unknown>) => stanza(({ useState }) => {
    const [state, actions] = useState({ label: "親の値" }, { go: s => s });
    return { view: html(jsx("div", { children: jsx(Child, props({ state, actions }) as never) })) };
  });
  assert.throws(() => place(via(() => ({ f: foreignActions.go, v: "x" }))), /f に、別のスタンザのアクションを渡しています/);
  assert.throws(() => place(via(({ actions }) => ({ f: actions.go, v: foreign }))), /v に、別のスタンザの状態を渡しています/);
  assert.match(place(via(({ state, actions }) => ({ f: actions.go, v: state.bind.label }))), /<button [^>]*>親の値<\/button>/);
});

test("props の引数付きの操作は、使える場所の束縛だけを渡せる", () => {
  const Child = stanza((_, props: PropsHandle<{ pick: () => void }>) => ({ view: html(jsx("button", { onClick: props.pick })) }));
  let foreign: any;
  defOf(stanza(({ useState }) => { [foreign] = useState({ x: "a" }, {}); return { view: html(jsx("p", {})) }; }));
  const S = stanza(({ useState }) => {
    const [, actions] = useState({}, { pick: (st, _: string) => st });
    return { view: html(jsx("div", { children: jsx(Child, { pick: actions.pick.with(foreign.bind.x) } as never) })) };
  });
  assert.throws(() => place(S), /別のスタンザの状態です/);
});

test("スタンザの view にある <style> / <script> の検査は、入れ子の深い位置の子でも効く", () => {
  assert.throws(() => place(plain(jsx("div", { children: jsx("section", { children: jsx("style", { children: [[["x"]]] }) }) }))), /<style> の中身は書けません/);
  // 中身が空(空配列、null、false、空文字列)なら書ける
  assert.doesNotThrow(() => place(plain(jsx("div", { children: [jsx("script", { src: "/a.js", children: [null, false, ""] }), jsx("style", { children: [] })] }))));
});

// ---------------------------------------------------------------- scopedCss

test("スタンザの CSS は @scope で包む。下限は子のスタンザの根の子と差し込み口の子", () => {
  const S = plain(jsx("p", {}), ":scope { margin: 0; }\np { color: red; }");
  const r = renderFolio(folio(() => ({ view: html(doc(jsx(S, {}))) })));
  const id = defOf(S).id;
  assert.equal(r.styles.find(s => s.id === id)!.css,
    `@scope ([data-stanza="${id}"]) to (:scope [data-stanza] > *, :scope [data-slot] > *) {\n:scope { margin: 0; }\np { color: red; }\n}`);
});

test("CSS が空(空白だけを含む)のスタンザは、styles に出さない。styles は描いた順で、css はそれを改行でつなぐ", () => {
  const A = plain(jsx("i", {}), ":scope { a: 1; }");
  const B = plain(jsx("b", {}), "  \n\t ");
  const C = plain(jsx("u", {}));
  const D = plain(jsx("s", {}), ":scope { d: 1; }");
  const App = folio(() => ({ view: html(doc(jsx(A, {}), jsx(B, {}), jsx(C, {}), jsx(D, {}))), style: css`:scope { f: 1; }` }));
  const r = renderFolio(App);
  assert.deepEqual(r.styles.map(s => s.id), [defOf(App).id, defOf(A).id, defOf(D).id]);
  assert.equal(r.css, r.styles.map(s => s.css).join("\n"));
  assert.equal(renderFolio(folio(() => ({ view: html(doc()) }))).css, "");
});

test("スタンザの CSS:html / body / :root を主語にできない(クラスなどが続いても、カンマの 2 つ目、@media の中でも)", () => {
  const bad = (style: string) => () => place(plain(jsx("p", {}), style));
  assert.throws(bad("body { margin: 0; }"), /「body」は body を指しています.*フォリオの css/);
  assert.throws(bad("html { margin: 0; }"), /html を指しています/);
  assert.throws(bad(":root { --x: 1; }"), /:root を指しています/);
  assert.throws(bad("body.dark { margin: 0; }"), /「body\.dark」は body\.dark を指しています/);
  assert.throws(bad("p, body { margin: 0; }"), /body を指しています/);
  assert.throws(bad("body p, :scope body { margin: 0; }"), /「:scope body」は body を指しています/);
  assert.throws(bad("@media (min-width: 1px) { body { margin: 0; } }"), /body を指しています/);
  // 主語でなければよい。名前が似ているだけのものも対象外
  assert.doesNotThrow(bad("body p { margin: 0; }"));
  assert.doesNotThrow(bad("bodyx { margin: 0; } :scope { margin: 0; } p:where(.body) { margin: 0; }"));
  // コメントの中は見ない
  assert.doesNotThrow(bad("/* body { margin: 0; } */ p { margin: 0; }"));
});

test("フォリオの CSS:根が <html> なら html と :root は指せない(body は指せる)。根が <body> なら body も指せない", () => {
  const onHtml = (style: string) => () => renderFolio(folio(() => ({ view: html(jsx("html", { children: jsx(Attach, { to: "#a" }) })), style: style as never })));
  assert.throws(onHtml("html { margin: 0; }"), /フォリオの根の要素は :scope で指します/);
  assert.throws(onHtml(":root { --x: 1; }"), /:root を指しています/);
  assert.doesNotThrow(onHtml("body { margin: 0; }"));
  assert.doesNotThrow(onHtml(":scope { margin: 0; }"));
  const onBody = (style: string) => () => renderFolio(folio(() => ({ view: html(doc()), style: style as never })));
  assert.throws(onBody("body { margin: 0; }"), /body を指しています/);
  assert.throws(onBody("html { margin: 0; }"), /html を指しています/);
});

test("根の要素のクラスは :scope か & なしでは指せない。子孫や似た名前のクラスは指せる", () => {
  const rooted = (style: string) => () => place(plain(jsx("div", { class: "card wide", children: jsx("p", { class: "title" }) }), style));
  assert.throws(rooted(".card { margin: 0; }"), /根の要素のクラス \.card を指しています/);
  assert.throws(rooted(".x .wide { margin: 0; }"), /根の要素のクラス \.wide/);
  assert.throws(rooted("p, .card:hover { margin: 0; }"), /\.card/);
  assert.throws(rooted("@media (min-width: 1px) { .card { margin: 0; } }"), /\.card/);
  assert.doesNotThrow(rooted(":scope.card { margin: 0; }"));
  assert.doesNotThrow(rooted("&.card { margin: 0; }"));
  assert.doesNotThrow(rooted(".card .title { margin: 0; }"));   // 主語は .title
  assert.doesNotThrow(rooted(".card-title { margin: 0; }"));
  assert.doesNotThrow(rooted(".cards { margin: 0; }"));
  assert.doesNotThrow(rooted(".title { margin: 0; }"));
});

test("大域の at-rule:@font-face の family は、引用符なしでも単引用符でも名前を検査する", () => {
  const lit = (style: string) => () => place(plain(jsx("p", {}), style));
  assert.throws(lit("@font-face { font-family: Brand; src: local(Arial); }"), /@font-face の名前「Brand」/);
  assert.throws(lit("@font-face { font-family: 'Brand'; src: local(Arial); }"), /@font-face の名前「Brand」/);
  assert.throws(lit("@font-face { src: local(Arial); }"), /@font-face の名前「」/);
  assert.throws(lit("@keyframes \"spin\" { to { opacity: 0 } }"), /@keyframes の名前「spin」/);
  assert.throws(lit("@-moz-keyframes spin { to { opacity: 0 } }"), /@keyframes の名前「spin」/);
});

// ---------------------------------------------------------------- フォリオのチャネル(render.ts の書き出し)

test("フォリオのチャネル:属性と CSS 変数の初期値を、チャネルの書式で書き出す", () => {
  const ch = createChannel("t", {
    dark: bool({ default: false }),
    gap: px({ min: 0, max: 20, default: 4 }),
    accentColor: color({ default: "#000" }),
    label: text({ default: "" }),
  });
  const App = folio(({ useState }) => {
    const [state] = useState({ dark: true, gap: 99, c: " red ", label: `a"b` }, {});
    return { view: html(doc()), channels: [ch.from(state, st => ({ dark: st.dark, gap: st.gap, accentColor: st.c, label: st.label }))] };
  });
  const r = renderFolio(App);
  assert.deepEqual([...r.rootAttrs], [["data-t-dark", "true"]]);
  assert.deepEqual([...r.rootVars], [["--t-gap", "20px"], ["--t-accent-color", "red"], ["--t-label", `"a\\"b"`]]);
});

test("フォリオのチャネル:map が範囲外の値、キーの欠け、型違いを返すと描画エラー。余分なキーは無視する", () => {
  const ch = createChannel("t", { mode: oneOf(["a", "b"], { default: "a" }), gap: px({ min: 0, max: 9, default: 1 }) });
  const withMap = (map: (st: any) => any) => folio(({ useState }) => {
    const [state] = useState({ m: "a", g: 1 }, {});
    return { view: html(doc()), channels: [ch.from(state, map)] };
  });
  assert.throws(() => renderFolio(withMap(() => ({ mode: "z", gap: 1 }))), /oneOf の候補にない値です: z/);
  assert.throws(() => renderFolio(withMap(() => ({ mode: "a" }))), /px に数値以外が渡されました: undefined/);
  assert.throws(() => renderFolio(withMap(() => ({ gap: 1 }))), /oneOf の候補にない値です: undefined/);
  assert.throws(() => renderFolio(withMap(() => ({ mode: "a", gap: "1" }))), /px に数値以外/);
  const r = renderFolio(withMap(() => ({ mode: "b", gap: 3, extra: "x" })));
  assert.deepEqual([...r.rootAttrs.keys()], ["data-t-mode"]);
  assert.deepEqual([...r.rootVars.keys()], ["--t-gap"]);
});

test("チャネルの from:channels に渡せるのは from が作ったものだけ。状態のハンドルと自分の状態が要る", () => {
  const ch = createChannel("t", { mode: oneOf(["a", "b"], { default: "a" }) });
  const withChannels = (channels: (own: any) => unknown[]) => defOf(folio(({ useState }) => {
    const [state, actions] = useState({ mode: "a" }, { go: s => s });
    return { view: html(doc()), channels: channels({ state, actions }) as never };
  }));
  assert.throws(() => withChannels(() => [{}]), /channels には channel\.from\(state, …\) を並べます/);
  assert.throws(() => withChannels(() => ["x"]), /channels には channel\.from/);
  assert.throws(() => withChannels(({ actions }) => [ch.from(actions, () => ({ mode: "a" }) as never)]), /state のハンドルではありません/);
  assert.throws(() => withChannels(() => [ch.from(undefined as never, () => ({ mode: "a" }) as never)]), /t\.from には、useState の状態か、get と subscribe を持つ値を渡します/);
  assert.throws(() => withChannels(() => [ch.from({ get: () => ({}) } as never, () => ({ mode: "a" }) as never)]), /get と subscribe を持つ値/);
  let foreign: any;
  defOf(stanza(({ useState }) => { [foreign] = useState({ mode: "a" }, {}); return { view: html(jsx("p", {})) }; }));
  assert.throws(() => withChannels(() => [ch.from(foreign, () => ({ mode: "a" }) as never)]), /別のスタンザ.*のハンドルを使っています/);
  assert.doesNotThrow(() => withChannels(({ state }) => [ch.from(state, () => ({ mode: "a" }))]));
});

// ---------------------------------------------------------------- attr.ts

test("attrText:null と undefined は属性を省き、数値と文字列は文字列にする。属性名の大文字小文字を区別しない", () => {
  assert.equal(attrText("p", "title", null), null);
  assert.equal(attrText("p", "title", undefined), null);
  assert.equal(attrText("p", "tabindex", 0), "0");
  assert.equal(attrText("p", "tabindex", -1), "-1");
  assert.equal(attrText("p", "width", 1.5), "1.5");
  assert.equal(attrText("p", "title", ""), "");
  assert.equal(attrText("p", "title", "a b"), "a b");
  assert.equal(attrText("button", "DISABLED", true), "");
  assert.equal(attrText("button", "Disabled", false), null);
});

test("attrText:真偽値は aria-* と data-* だけ文字列で、ほかは属性の有無(大文字の名前も同じ)", () => {
  assert.equal(attrText("p", "aria-hidden", true), "true");
  assert.equal(attrText("p", "aria-hidden", false), "false");
  assert.equal(attrText("p", "ARIA-Hidden", false), "false");
  assert.equal(attrText("p", "data-x", true), "true");
  assert.equal(attrText("p", "data-x", false), "false");
  assert.equal(attrText("p", "DATA-X", true), "true");
  assert.equal(attrText("p", "hidden", true), "");
  assert.equal(attrText("p", "hidden", false), null);
  assert.equal(attrText("p", "ariahidden", true), "");   // ハイフンがなければ aria-* ではない
  assert.equal(attrText("p", "datax", false), null);
  // 文字列の "false" は真偽値ではない
  assert.equal(attrText("p", "hidden", "false"), "false");
});

test("attrText:URL 属性は真偽値でも検査を通る(true は空の相対 URL、false は省く)。大文字や空白で飾った javascript: も止める", () => {
  assert.equal(attrText("a", "href", true), "");
  assert.equal(attrText("a", "href", false), null);
  for (const bad of ["javascript:alert(1)", "JavaScript:alert(1)", " javascript:alert(1)", "\tjava\nscript:alert(1)", "vbscript:x", "file:///etc/passwd", "blob:https://x/y", "data:text/html,x"]) {
    assert.equal(attrText("a", "href", bad), null, JSON.stringify(bad));
    assert.equal(attrText("iframe", "src", bad), null, JSON.stringify(bad));
  }
  for (const name of ["src", "action", "formaction", "poster", "cite", "data", "background", "longdesc", "manifest", "codebase", "classid", "usemap"]) {
    assert.equal(attrText("x", name, "javascript:alert(1)"), null, name);
  }
  assert.equal(attrText("x", "SRC", "javascript:alert(1)"), null);
});

test("attrText:mailto: と tel: は href と xlink:href だけ。ほかの URL 属性では止める", () => {
  assert.equal(attrText("a", "href", "mailto:a@example.test"), "mailto:a@example.test");
  assert.equal(attrText("a", "xlink:href", "tel:123"), "tel:123");
  assert.equal(attrText("img", "src", "mailto:a@example.test"), null);
  assert.equal(attrText("form", "action", "tel:123"), null);
  assert.equal(attrText("a", "ping", "mailto:a@example.test"), null);
});

test("attrText:画像の data: は img の src と srcset 系だけ。大文字の img も同じ", () => {
  const png = "data:image/png;base64,AAAA";
  assert.equal(attrText("IMG", "src", png), png);
  assert.equal(attrText("input", "src", png), null);
  assert.equal(attrText("video", "poster", png), null);
  assert.equal(attrText("img", "srcset", `${png} 1x`), `${png} 1x`);
  assert.equal(attrText("div", "imagesrcset", `${png} 1x`), `${png} 1x`);
  assert.equal(attrText("img", "src", "data:image/svg+xml;utf8,<svg/>"), "data:image/svg+xml;utf8,<svg/>");
  assert.equal(attrText("img", "src", "data:image/png"), null);   // ; か , で本体が始まらない
  assert.equal(attrText("img", "src", "data:application/javascript,alert(1)"), null);
});

test("attrText:srcset は括弧のある記述子、危険な候補、空でない不正な URL を止める。空の値や相対は通す", () => {
  assert.equal(attrText("img", "srcset", ""), "");
  assert.equal(attrText("img", "srcset", "a.png"), "a.png");
  assert.equal(attrText("img", "srcset", "a.png 1x,b.png 2x"), "a.png 1x,b.png 2x");
  assert.equal(attrText("img", "srcset", "a.png 1x, javascript:alert(1) 2x"), null);
  assert.equal(attrText("img", "srcset", "javascript:alert(1)"), null);
  assert.equal(attrText("img", "srcset", "a.png 1x(x)"), null);
  assert.equal(attrText("img", "srcset", "a.png (1x)"), null);
  assert.equal(attrText("img", "srcset", "mailto:a@example.test 1x"), null);
  assert.equal(attrText("img", "SRCSET", "a.png, javascript:x"), null);
});

test("attrText:ping は空白区切りの各 URL を検査する", () => {
  assert.equal(attrText("a", "ping", "/a\n/b\t/c"), "/a\n/b\t/c");
  assert.equal(attrText("a", "ping", "/a javascript:x"), null);
  assert.equal(attrText("a", "PING", "javascript:x"), null);
});

test("attrText:URL でない属性は値をそのまま返す(data-* や href を含む名前でも)", () => {
  assert.equal(attrText("a", "data-href", "javascript:x"), "javascript:x");
  assert.equal(attrText("a", "hreflang", "ja"), "ja");
  assert.equal(attrText("a", "title", "javascript:x"), "javascript:x");
  assert.equal(attrText("a", "rel", "noopener"), "noopener");
});

// ---------------------------------------------------------------- channel.ts

test("bool と oneOf は属性に書く文字列を返す。範囲外と型違いは例外", () => {
  const b = bool({ default: false });
  assert.equal(b.target, "attr");
  assert.equal(b.format(true), "true");
  assert.equal(b.format(false), "false");
  for (const bad of [0, 1, "true", null, undefined, {}]) assert.throws(() => b.format(bad as never), /bool に真偽値以外/, String(bad));

  const o = oneOf(["a", "b"], { default: "a" });
  assert.equal(o.target, "attr");
  assert.equal(o.format("b"), "b");
  assert.throws(() => o.format("c" as never), /oneOf の候補にない値です: c/);
  assert.throws(() => o.format("A" as never), /候補にない/);
  assert.throws(() => o.format(undefined as never), /候補にない/);
  assert.throws(() => o.format(1 as never), /候補にない/);
});

test("num:範囲に丸め、integer は整数に丸める。数値以外と非有限は例外。-0 は 0 になる", () => {
  const n = num({ min: -1, max: 1, default: 0 });
  assert.equal(n.target, "var");
  assert.equal(n.format(-5), "-1");
  assert.equal(n.format(0.5), "0.5");
  assert.equal(n.format(-0), "0");
  assert.equal(n.format(-0.0000001), "0");
  assert.equal(n.format(1 / 3), "0.333333");
  for (const bad of [Infinity, -Infinity, NaN, "1", null, undefined, true]) assert.throws(() => n.format(bad as never), /num に数値以外/, String(bad));
  const i = num({ min: 0, max: 10, default: 0, integer: true });
  assert.equal(i.format(2.5), "3");
  assert.equal(i.format(11), "10");
  assert.equal(i.format(-3), "0");
});

test("px は整数の px、dimension と percent は小数と単位を保つ。範囲の上下は丸め、非有限は例外", () => {
  const p = px({ min: 2, max: 10, default: 4 });
  assert.equal(p.format(0), "2px");
  assert.equal(p.format(99), "10px");
  assert.equal(p.format(4.5), "5px");
  assert.equal(p.format(4.4), "4px");
  assert.throws(() => p.format(NaN), /px に数値以外/);
  assert.throws(() => p.format("4" as never), /px に数値以外/);

  const d = dimension("em", { min: 0, max: 2, default: 1 });
  assert.equal(d.format(1.5), "1.5em");
  assert.equal(d.format(-1), "0em");
  assert.equal(d.format(3), "2em");
  assert.throws(() => d.format(Infinity), /dimension\(em\) に数値以外/);
  for (const unit of ["%", "fr", "dvh", "cqmin", "turn", "x", "q"] as const) assert.match(dimension(unit, { min: 0, max: 1, default: 0 }).format(1), new RegExp(`^1${unit}$`));
  for (const bad of ["", "PX", "pxx", "px ", "px;", "calc"]) assert.throws(() => dimension(bad as never, { min: 0, max: 1, default: 0 }), /単位ではありません/, bad);

  const pc = percent({ min: 0, max: 100, default: 0 });
  assert.equal(pc.format(150), "100%");
  assert.equal(pc.format(-1), "0%");
  assert.equal(pc.format(12.5), "12.5%");
});

test("color:型違いは例外。前後の空白は落とし、既定値も検査する", () => {
  const c = color({ default: "#fff" });
  assert.equal(c.target, "var");
  for (const bad of [123, null, undefined, {}, ["red"]]) assert.throws(() => c.format(bad as never), /color に色ではない値/, String(bad));
  assert.equal(c.format("\n red\t"), "red");
  assert.equal(c.format("RED"), "RED");
  for (const bad of ["red}", "red;", "#fff !important", "var(--x)", "rgb(1,2,3", "rgb(1 2 3) rgb(1 2 3)", "rgb(1 2 3 4 5)", "rgb(a b c)"]) {
    assert.throws(() => c.format(bad), /色ではない/, bad);
  }
});

test("fontFamily:空白を落とし、総称は小文字の引用符なし、ほかは引用符で囲み、改行と制御文字を処理する。不正な既定値は作れない", () => {
  const f = fontFamily({ default: ["serif"] });
  assert.equal(f.target, "var");
  assert.equal(f.format(["  Noto Sans JP  ", " SERIF "]), `"Noto Sans JP", serif`);
  assert.equal(f.format(["a\\b"]), `"a\\\\b"`);
  assert.equal(f.format(["a\nb"]), `"a\\a b"`);
  assert.equal(f.format(["a\u0000b\u0007c\u007f"]), `"abc"`);
  assert.equal(f.format(["system-ui"]), "system-ui");
  assert.equal(f.format(["a;b}"]), `"a;b}"`);   // 引用符の中なので構文を壊さない
  for (const bad of [[""], ["  "], [1], [null], "serif", undefined, null, {}]) assert.throws(() => f.format(bad as never), /書体名の配列/, JSON.stringify(bad));
  assert.throws(() => fontFamily({ default: [] }), /書体名の配列/);
  assert.throws(() => fontFamily({ default: [""] }), /書体名の配列/);
});

test("keyword:候補は CSS の識別子に限る。候補にない値と型違いは例外", () => {
  const k = keyword(["solid", "-moz-dotted", "Dash-1"], { default: "solid" });
  assert.equal(k.target, "var");
  assert.equal(k.format("-moz-dotted"), "-moz-dotted");
  assert.equal(k.format("Dash-1"), "Dash-1");
  for (const bad of ["SOLID", "", undefined, null, 1] as never[]) assert.throws(() => k.format(bad), /keyword の候補にない値/, String(bad));
  for (const v of ["1a", "a b", "", "a;", "a{", "--x", "a(", "あ"]) assert.throws(() => keyword([v], { default: v }), /識別子/, JSON.stringify(v));
});

test("text:上限ちょうどは通り、上限の次は例外。型違いは例外。制御文字を捨て、引用符と逆スラッシュと改行を逃がす", () => {
  const t = text({ default: "", maxLength: 3 });
  assert.equal(t.format("abc"), `"abc"`);
  assert.throws(() => t.format("abcd"), /text が長すぎます\(4 > 3\)/);
  assert.equal(t.format(""), `""`);
  for (const bad of [1, null, undefined, ["a"]]) assert.throws(() => t.format(bad as never), /text に文字列以外/, String(bad));
  const u = text({ default: "" });
  assert.equal(u.format("x".repeat(1000)).length, 1002);
  assert.throws(() => u.format("x".repeat(1001)), /長すぎます/);
  assert.equal(u.format("a\tb\u0001c\u007fd"), `"abcd"`);
  assert.equal(u.format("a\r\nb"), String.raw`"a\a b"`);   // \r は捨て、\n は \a に
  assert.equal(u.format(`'"\\`), `"'\\"\\\\"`);
  assert.equal(u.format("}; x:y"), `"}; x:y"`);
});

test("text:上限の判定は制御文字を捨てる前の長さで行う", () => {
  const t = text({ default: "", maxLength: 2 });
  assert.throws(() => t.format("a\u0001b"), /長すぎます\(3 > 2\)/);
});

test("image:null は none。相対、プロトコル相対、http(s)、画像の data: を通し、それ以外は例外。型違いも例外。不正な既定値は作れない", () => {
  const i = image({ default: null });
  assert.equal(i.target, "var");
  assert.equal(i.format("a.png"), `url("a.png")`);
  assert.equal(i.format("//cdn.test/a.png"), `url("//cdn.test/a.png")`);
  assert.equal(i.format("http://x.test/a.png"), `url("http://x.test/a.png")`);
  assert.equal(i.format("data:image/svg+xml,%3Csvg%2F%3E"), `url("data:image/svg+xml,%3Csvg%2F%3E")`);
  for (const bad of ["mailto:a@x.test", "tel:1", "javascript:alert(1)", "data:text/html,x", "data:image/png", "file:///x"]) assert.throws(() => i.format(bad), /image に使えない URL/, bad);
  for (const bad of [1, undefined, {}, ["a"]]) assert.throws(() => i.format(bad as never), /image に使えない URL/, String(bad));
  assert.equal(i.format(`a"b\\c\nd`), `url("a\\"b\\\\c\\a d")`);
  assert.throws(() => image({ default: "javascript:x" }), /使えない URL/);
  assert.equal(image({ default: "a.png" }).default, "a.png");
});

test("createChannel:名前は小文字で始まる小文字の英数字とハイフン。new では呼べない", () => {
  for (const ok of ["a", "theme", "a-b", "a1", "a-1-b"]) assert.doesNotThrow(() => createChannel(ok, {}), ok);
  for (const bad of ["", "Theme", "1a", "-a", "a_b", "a b", "a.b", "あ", "a\n"]) assert.throws(() => createChannel(bad, {}), /チャネルの名前は/, JSON.stringify(bad));
  assert.throws(() => new (createChannel as never as new (n: string, s: object) => unknown)("a", {}), /new なしで呼びます/);
});

test("チャネルの slot の名前:属性は data-<名前>-<キー>、変数は --<名前>-<キー>。キャメルケースはケバブにする。ないキーは例外", () => {
  const ch = createChannel("layout", { sidebarOpen: bool({ default: true }), fooBarBaz: px({ min: 0, max: 1, default: 0 }), gap: px({ min: 0, max: 1, default: 0 }) });
  assert.deepEqual(ch.slot("sidebarOpen"), { target: "attr", name: "data-layout-sidebar-open" });
  assert.deepEqual(ch.slot("fooBarBaz"), { target: "var", name: "--layout-foo-bar-baz" });
  assert.deepEqual(ch.slot("gap"), { target: "var", name: "--layout-gap" });
  assert.throws(() => ch.slot("nope" as never), /チャネル layout にキー nope はありません/);
});

test("チャネルの is():既定値は未設定も含め、既定値でなければその値のときだけ。範囲外は例外、引用符は逃がす", () => {
  const ch = createChannel("t", { mode: oneOf(["a", "b", 'q"x'], { default: "a" }), gap: px({ min: 0, max: 1, default: 0 }) });
  const root = (c: string) => `:scope:where(${c}, ${c} *)`;
  assert.equal(ch.is("mode", "a"), root(`:root:is([data-t-mode="a"], :not([data-t-mode]))`));
  assert.equal(ch.is("mode", "b"), root(`:root[data-t-mode="b"]`));
  assert.equal(ch.is("mode", 'q"x'), root(`:root[data-t-mode="q\\"x"]`));
  assert.throws(() => ch.is("mode", "z" as never), /oneOf の候補にない値/);
});

test("チャネルの var():既定値を format してフォールバックにする。未知のキーは例外", () => {
  const ch = createChannel("t", { gap: px({ min: 0, max: 10, default: 99 }), bg: image({ default: null }), pad: percent({ min: 0, max: 5, default: 2.5 }), k: keyword(["a"], { default: "a" }) });
  assert.equal(ch.var("gap"), "var(--t-gap, 10px)");   // 既定値も範囲に丸める
  assert.equal(ch.var("bg"), "var(--t-bg, none)");
  assert.equal(ch.var("pad"), "var(--t-pad, 2.5%)");
  assert.equal(ch.var("k"), "var(--t-k, a)");
  assert.throws(() => ch.var("nope" as never), /キー nope はありません/);
});

test("ch.from は、チャネルと状態と写しをそのまま持つ書き込みを返す", () => {
  const ch = createChannel("t", { mode: oneOf(["a"], { default: "a" }) });
  let state: any;
  defOf(stanza(({ useState }) => { [state] = useState({ m: "a" }, {}); return { view: html(jsx("p", {})) }; }));
  const map = (st: { m: "a" }) => ({ mode: st.m });
  const write = ch.from(state, map);
  assert.equal(write.channel, ch);
  assert.equal(write.state, state);
  assert.equal(write.map, map);
});

// ---------------------------------------------------------------- jsx-runtime.ts

test("jsx:要素の children を平らな配列にし、present と children は props に残さない", () => {
  const n = jsx("div", { id: "a", children: ["x", ["y", [jsx("b", {})]]], present: undefined }) as any;
  assert.equal(n.kind, "element");
  assert.equal(n.tag, "div");
  assert.deepEqual(n.props, { id: "a" });
  assert.equal(n.children.length, 3);
  assert.deepEqual(n.children.slice(0, 2), ["x", "y"]);
  assert.equal(n.children[2].tag, "b");
  assert.deepEqual((jsx("p", {}) as any).children, []);
  assert.deepEqual((jsx("p", { children: "t" }) as any).children, ["t"]);
  assert.deepEqual((jsx("p", { children: [] }) as any).children, []);
  assert.deepEqual((jsx("p", { children: null }) as any).children, [null]);
  assert.deepEqual((jsx("p", { children: 0 }) as any).children, [0]);
  assert.equal((jsx("p", {}) as any).island, undefined);
});

test("jsxs と jsxDEV は jsx と同じ働き", () => {
  assert.deepEqual((jsxs as (...a: unknown[]) => any)("li", { title: "t", children: ["a", "b"] }).children, ["a", "b"]);
  assert.equal(jsxs, jsx);
  assert.equal(jsxDEV, jsx);
  assert.equal(DevFragment, Fragment);
});

test("jsx:空のタグ名は例外にする", () => {
  assert.throws(() => jsx("", {}), /JSX に使えない要素です/);
});

test("jsx:key は書けない(props でも、自動の JSX 変換が渡す第 3 引数でも例外にする)", () => {
  assert.throws(() => jsx("li", { key: "k" } as never), /key は書けません.*useEach/);
  assert.throws(() => jsx("li", {}, "k"), /key は書けません/);
  assert.doesNotThrow(() => jsx("li", {}, undefined));
});

test("jsx:Fragment は children を平らな配列にして返す(要素にしない)", () => {
  assert.deepEqual(jsx(Fragment, {}), []);
  assert.deepEqual(jsx(Fragment, { children: "a" }), ["a"]);
  assert.deepEqual(jsx(Fragment, { children: ["a", ["b", ["c"]]] }), ["a", "b", "c"]);
  assert.deepEqual(jsx(Fragment, { children: [null, 0] }), [null, 0]);
  assert.equal(typeof Fragment, "symbol");
});

test("jsx:タグでも関数でもないものは例外。文字列と関数、Island / Attach / Slot だけが通る", () => {
  for (const bad of [undefined, null, 0, 1, {}, [], true, Symbol("x")]) {
    assert.throws(() => jsx(bad, {}), /JSX に使えない要素です/, String(bad));
  }
});

test("jsx:関数コンポーネントは、スタンザの定義でなくても置き場所の木になる。描くときに初めて「スタンザではありません」になる", () => {
  const plainFn = () => jsx("p", {});
  const node = jsx(plainFn, { a: 1 }) as any;
  assert.equal(node.kind, "place");
  assert.equal(node.stanza, plainFn);
  assert.deepEqual(node.props, { a: 1 });
  assert.throws(() => place(plain(jsx("div", { children: jsx(plainFn, {}) }))), /スタンザではありません/);
});

test("jsx:スタンザに ref と active は付けられない。present の値の検査", () => {
  const S = plain(jsx("p", {}));
  assert.throws(() => jsx(S, { ref: {} }), /スタンザには ref を付けられません/);
  assert.throws(() => jsx(S, { active: true }), /active はなくなりました/);
  assert.equal(jsx(S, { present: false }), null);
  assert.equal((jsx(S, { present: true }) as any).kind, "place");
  assert.equal((jsx(S, {}) as any).when, undefined);
  for (const bad of ["yes", 1, 0, null, {}, () => true]) assert.throws(() => jsx("p", { present: bad }), /present には真偽値の束縛/, String(bad));
  assert.equal(jsx("p", { present: false }), null);
});

test("jsx:present の束縛は、要素なら when、スタンザなら place の when になる。Island には付けられない", () => {
  let binding: any;
  defOf(stanza(({ useState }) => { [binding] = useState({ open: true }, {}); return { view: html(jsx("p", {})) }; }));
  const open = binding.bind.open;
  const el = jsx("ul", { present: open }) as any;
  assert.equal(el.kind, "when");
  assert.equal(el.condition, open);
  assert.equal(el.child.tag, "ul");
  assert.deepEqual(el.child.props, {});
  const S = plain(jsx("p", {}));
  const placed = jsx(S, { present: open }) as any;
  assert.equal(placed.kind, "place");
  assert.equal(placed.when, open);
  assert.throws(() => jsx(Island, { present: open }), /Island に present は付けられません/);
});

test("jsx:Island は子を書けず、div の島になる。present は真偽値だけ。Attach と Slot にも規則がある", () => {
  assert.throws(() => jsx(Island, { children: "x" }), /Island に子要素は書けません/);
  assert.throws(() => jsx(Island, { children: [] }), /Island に子要素は書けません/);
  assert.deepEqual(jsx(Island, { class: "a" }), { kind: "element", tag: "div", props: { class: "a" }, children: [], island: true });
  assert.equal(jsx(Island, { present: false }), null);

  assert.throws(() => jsx(Attach, {}), /Attach には to/);
  assert.throws(() => jsx(Attach, { to: "" }), /Attach には to/);
  assert.throws(() => jsx(Attach, { to: 1 }), /Attach には to/);
  assert.throws(() => jsx(Attach, { to: "#a", present: true }), /Attach に present は付けられません/);
  assert.throws(() => jsx(Attach, { to: "#a", present: false }), /Attach に present は付けられません/);
  assert.deepEqual(jsx(Attach, { to: "#a", children: ["x", ["y"]] }), { kind: "attach", to: "#a", children: ["x", "y"] });
  assert.deepEqual(jsx(Attach, { to: "#a" }), { kind: "attach", to: "#a", children: [] });

  assert.throws(() => jsx(Slot, { children: "x" }), /Slot に子要素は書けません/);
  assert.throws(() => jsx(Slot, { present: true }), /Slot に present は付けられません/);
  assert.throws(() => jsx(Slot, { present: false }), /Slot に present は付けられません/);
  assert.deepEqual(jsx(Slot, { class: "c" }), { kind: "slot", props: { class: "c" } });
  // JSX の外から呼ぶと例外になる、タグ用の関数
  assert.throws(() => (Island as unknown as (p: object) => unknown)({}), /Island は view の中に/);
  assert.throws(() => (Slot as unknown as (p: object) => unknown)({}), /Slot は view の中に/);
  assert.throws(() => (Attach as unknown as (p: object) => unknown)({}), /Attach/);
});

// ---------------------------------------------------------------- vite.js

test("Vite プラグイン:名前と順序、config が返す alias と JSX の設定", () => {
  const plugin = vitePlugin() as any;
  assert.equal(plugin.name, "poetic");
  assert.equal(plugin.enforce, "pre");
  const config = plugin.config();
  assert.deepEqual(config.oxc, { jsx: { runtime: "automatic", importSource: "poetic" } });
  assert.deepEqual(Object.keys(config), ["resolve", "oxc"]);
  const alias = config.resolve.alias as { find: RegExp; replacement: string }[];
  const resolve = (id: string) => { const a = alias.find(a => a.find.test(id)); return a && id.replace(a.find, a.replacement); };
  assert.ok(resolve("poetic")!.endsWith("/src/index.ts"));
  assert.ok(resolve("poetic/jsx-runtime")!.endsWith("/src/jsx-runtime.ts"));
  assert.ok(resolve("poetic/jsx-dev-runtime")!.endsWith("/src/jsx-dev-runtime.ts"));
  // 別のパッケージや、別のサブパスは奪わない
  for (const other of ["poetic/vite", "poetic/other", "poeticx", "xpoetic", "react", "./poetic", "poetic/jsx-runtime/x"]) assert.equal(resolve(other), undefined, other);
  assert.equal(alias.length, 3);
});

test("Vite プラグイン:alias の行き先は実在するファイルで、呼ぶたびに新しい設定を返す", async () => {
  const { existsSync } = await import("node:fs");
  const plugin = vitePlugin() as any;
  const a = plugin.config();
  for (const { replacement } of a.resolve.alias) assert.ok(existsSync(replacement), replacement);
  const b = plugin.config();
  assert.notEqual(a, b);
  assert.deepEqual(a.oxc, b.oxc);
  assert.notEqual(vitePlugin(), vitePlugin());
});

// ---------------------------------------------------------------- 仕様と実装の食い違いの疑い

test("小文字の onclick のようなイベント属性は書けない(イベントは Actions のハンドルだけ)", () => {
  assert.throws(() => place(plain(jsx("button", { onclick: "alert(1)" }))), /./);
});

test("不正な属性名は描画エラーにする", () => {
  assert.throws(() => place(plain(jsx("p", { 'a"b': "x" }))), /./);
});

test("style 属性の検査は大文字小文字を区別しない(HTML の属性名は区別しない)", () => {
  assert.throws(() => place(plain(jsx("p", { STYLE: "color:red" }))), /style 属性は書けません/);
});

// ---------------------------------------------------------------- 一覧の行スタンザ、条件、data-on / data-bind の名前

const rowStanzaList = () => {
  const Row = stanza((_, props: PropsHandle<{ t: string }>) => ({ view: html(jsx("li", { children: props.bind.t })) }));
  const List = stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [{ id: "a", t: "x" }, { id: "b", t: "y" }] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(r => jsx(Row, { t: r.bind.t })) })) };
  });
  return { Row, List };
};

test("一覧:行がスタンザなら、行のテンプレートは templates に入り、初期の項目ごとに行の根がキー付きで並ぶ", () => {
  const { Row, List } = rowStanzaList();
  const r = renderFolio(folio(() => ({ view: html(doc(jsx(List, {}))) })));
  const rowId = defOf(Row).id;
  assert.deepEqual([...r.templates.keys()], [rowId]);
  assert.match(toHTML([r.templates.get(rowId)!]), /^<li [^>]*data-stanza="[^"]+"[^>]*><\/li>$/);
  const out = markup(r);
  assert.match(out, /<template data-each="0" data-row-stanza="[^"]+" data-stanza-needs="[^"]+"><\/template>/);
  assert.match(out, /<li [^>]*data-key="a"[^>]*>x<\/li><li [^>]*data-key="b"[^>]*>y<\/li><\/ul>/);
  assert.ok(out.indexOf("data-row-stanza") < out.indexOf('data-key="a"'), "テンプレートが行より先");
});

test("一覧:同じ行スタンザを複数の一覧で使っても、テンプレートは 1 つ", () => {
  const { Row } = rowStanzaList();
  const mk = () => stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [{ id: "a", t: "x" }] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(r => jsx(Row, { t: r.bind.t })) })) };
  });
  const A = mk();
  const B = mk();
  const r = renderFolio(folio(() => ({ view: html(doc(jsx(A, {}), jsx(B, {}))) })));
  assert.equal(r.templates.size, 1);
});

test("一覧:項目が空なら行は出ず、テンプレートだけが残る", () => {
  const S = stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [] as { id: string }[] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(r => jsx("li", { "data-id": r.bind.id })) })) };
  });
  const out = place(S);
  assert.match(out, /<ul [^>]*><template data-each="0">.*<\/template><\/ul>/);
  assert.doesNotMatch(out, /data-key/);
});

test("renderStanza(mount のテンプレート):条件の中身と一覧の初期の行は書かず、テンプレートだけ書く。folio の置き場所では初期の中身も書く", () => {
  const S = stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [{ id: "a", t: "x" }], ok: true }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("div", { children: [
      jsx("p", { present: state.bind.ok, children: "hi" }),
      jsx("ul", { children: rows.map(r => jsx("li", { "data-t": r.bind.t })) }),
    ] })) };
  });
  const tpl = toHTML(renderStanza(defOf(S)).mounts.flatMap(m => m.nodes));
  assert.match(tpl, /<template data-when="[^"]+"><p data-when-shown>hi<\/p><\/template>/);
  assert.equal((tpl.match(/<p /g) ?? []).length, 1, "条件の中身はテンプレートの中の 1 つだけ");
  assert.doesNotMatch(tpl, /data-key/);
  const placed = place(S);
  assert.equal((placed.match(/<p /g) ?? []).length, 2, "テンプレートと初期の中身");
  assert.match(placed, /data-key="a"/);
});

test("renderStanza(mount のテンプレート):present を付けて置いたスタンザは、初期値が true でもテンプレートだけ書く", () => {
  const Child = plain(jsx("em", { children: "c" }));
  const S = stanza(({ useState }) => {
    const [state] = useState({ ok: true }, {});
    return { view: html(jsx("div", { children: jsx(Child, { present: state.bind.ok }) })) };
  });
  const tpl = toHTML(renderStanza(defOf(S)).mounts.flatMap(m => m.nodes));
  assert.match(tpl, /<template data-stanza-when="[^"]+"><em [^>]*>c<\/em><\/template><\/div>$/);
  assert.equal((tpl.match(/<em /g) ?? []).length, 1, "置いた子はテンプレートの中の 1 つだけ");
  assert.equal((place(S).match(/<em /g) ?? []).length, 2, "folio の置き場所では、テンプレートと初期の子");
});

test("差し込み口の中身に、同じスタンザを children なしで置くと、内側の差し込み口は空になる(外側の中身を繰り返さない)", () => {
  const Frame = plain(jsx("section", { children: jsx(Slot, {}) }));
  const Outer = plain(jsx("div", { children: jsx(Frame, { children: [jsx("i", { children: "in" }), jsx(Frame, {})] }) }));
  const out = place(Outer);
  assert.equal((out.match(/<section /g) ?? []).length, 2);
  assert.equal((out.match(/<i>/g) ?? []).length, 1);
  assert.match(out, /<i>in<\/i><section [^>]*><div data-slot><\/div><\/section>/);
});

test("イベント名と束縛の属性名:イベントは小文字にして data-on に、束縛の属性名は URL エンコードして data-bind に書く", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ ok: true, v: "a" }, { go: (s: any) => s });
    return { view: html(jsx("button", { onDblClick: actions.go, onPointerDown: actions.go, "data-a&c:d": state.bind.v })) };
  });
  const out = place(S);
  assert.match(out, /data-on="dblclick:[^ "]+ pointerdown:[^ "]+"/);
  assert.match(out, /data-bind="data-a%26c%3Ad:[^"]+"/);
});

test("attrText:オブジェクトや関数は String() で文字列になる(現状の挙動。render は束縛でない値を先に止める)", () => {
  assert.equal(attrText("p", "title", {}), "[object Object]");
  assert.equal(attrText("p", "title", ["a", "b"]), "a,b");
  assert.equal(attrText("p", "title", () => 1), "() => 1");
});

test("束縛した URL 属性の初期値:許可されない URL は属性を書かず、data-bind だけ残す。許可される URL は書く", () => {
  const link = (url: string) => stanza(({ useState }) => {
    const [state] = useState({ url }, {});
    return { view: html(jsx("a", { href: state.bind.url })) };
  });
  const bad = place(link("javascript:alert(1)"));
  assert.doesNotMatch(bad, /href=/);
  assert.match(bad, /data-bind="href:[^"]+"/);
  const good = place(link("https://example.com/"));
  assert.match(good, /href="https:\/\/example\.com\/"/);
  assert.match(good, /data-bind="href:/);
});

test("jsx:Fragment に present を書いたときの扱いは未定義", () => {
  assert.throws(() => jsx(Fragment, { present: "x" } as never), /present/);
});

test("Poetic が目印に使う属性(data-on、data-bind、data-stanza、data-key など)は、書き手の属性として書けない", () => {
  for (const name of ["data-on", "data-bind", "data-stanza", "data-key", "data-ref", "data-slot", "data-island", "data-when", "data-each", "DATA-ON"]) {
    assert.throws(() => place(plain(jsx("p", { [name]: "x" }))), /Poetic が内部で使うので書けません/, name);
  }
  const S = stanza(({ useState }) => {
    const [state] = useState({ on: true }, {});
    return { view: html(jsx("p", { "data-on": state.bind.on })) };
  });
  assert.throws(() => place(S), /属性 data-on は Poetic が内部で使う/);
  assert.match(place(plain(jsx("p", { "data-open": "x", "data-online": "y" }))), /data-open="x" data-online="y"/);
});

test("jsx:タグ名に使えない文字(空白、引用符、< > / =)や、英字で始まらない名前は例外にする", () => {
  for (const bad of ["di v", "a>b", 'a"b', "1p", "-x", "a/b"]) assert.throws(() => jsx(bad, {}), /JSX に使えない要素です/, bad);
  for (const ok of ["p", "my-element", "svg", "h1", "foreignObject"]) assert.doesNotThrow(() => jsx(ok, {}), ok);
});
