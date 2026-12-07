import assert from "node:assert/strict";
import { test } from "node:test";
import { ActionRef, Attach, Binding, collectDefs, css, defOf, html, folio, stanza, createStore, type PropsHandle, type StanzaComponent } from "./define.ts";
import { oneOf, createChannel } from "./channel.ts";
import { jsx, type JSX } from "./jsx-runtime.ts";
import { renderFolio, renderStanza, toHTML, type Rendered } from "./render.ts";

/** フォリオの根:既存の <body> を引き継ぎ、#app にまとめて置く */
const doc = (...children: unknown[]) => jsx("body", { children: jsx(Attach, { to: "#app", children }) });
/** 置き場所に描いたマークアップ */
const markup = (rendered: Rendered) => rendered.mounts.map(m => toHTML(m.nodes)).join("");
/** スタンザを 1 つ置いたページを描く */
const place = (S: unknown) => markup(renderFolio(folio(() => ({ view: html(doc(jsx(S, {}))) }))));

test("定義関数は { view, style, connect } を返す。ほかの欄や view の欠けはエラーにする", () => {
  const ok = stanza(() => ({ view: html(jsx("p", {})), style: css`p { margin: 0; }`, connect: () => {} }));
  assert.equal(defOf(ok).css.length, 1);
  assert.equal(defOf(ok).connects.length, 1);

  assert.throws(() => defOf(stanza(() => ({}) as never)), /view にはマークアップを渡します/);
  assert.throws(() => defOf(stanza(() => ({ view: () => jsx("p", {}) }) as never)), /view にはマークアップを渡します/);
  assert.throws(() => defOf(stanza(() => ({ html: html(jsx("p", {})) }) as never)), /定義に html は書けません/);
  assert.throws(() => defOf(stanza(() => ({ view: html(jsx("p", {})), css: css`p {}` }) as never)), /定義に css は書けません.*view、style、connect\)/);
  assert.throws(() => defOf(stanza(() => ({ view: html(jsx("p", {})), style: 1 }) as never)), /style には css`…`/);
});

test("folio(…) はフォリオ。根は <html> / <body> で、属性は書けない。stanza(…) の根にはできない", () => {
  const Folio = folio(() => ({ view: html(jsx("html", { children: jsx(Attach, { to: "#x" }) })) }));
  assert.equal(defOf(Folio).kind, "folio");
  assert.equal(defOf(folio(() => ({ view: html(jsx("body", {})) }))).kind, "folio");
  assert.equal(renderFolio(folio(() => ({ view: html(jsx("body", {})) }))).mounts.length, 0);
  assert.throws(() => defOf(folio(() => ({ view: html(jsx("body", { class: "x" })) }))), /属性を書けません/);
  assert.throws(() => defOf(folio(() => ({ view: html(jsx("main", {})) }))), /根を <html> か <body> 1 つにします/);
  assert.throws(() => defOf(stanza(() => ({ view: html(jsx("body", {})) }))), /folio\(…\) で定義します/);
  assert.throws(() => jsx(Attach, { children: [] }), /Attach には to/);
  const Inner = stanza(() => ({ view: html(jsx("div", { children: jsx(Attach, { to: "#x" }) })) }));
  assert.throws(() => place(Inner), /Attach はフォリオの根/);
  // <html> / <body> は根の位置だけ。フォリオは置けず、mount もできない
  assert.throws(() => place(stanza(() => ({ view: html(jsx("div", { children: jsx("body", {}) })) }))), /<body> はフォリオの根にだけ/);
  // フォリオは JSX に置けない(関数ではないので、<Folio /> は型エラー。実行時も例外)
  // @ts-expect-error FolioComponent は JSX の要素型ではない
  const asTag: JSX.ElementType = Folio;
  void asTag;
  assert.throws(() => jsx(Folio, {}), /JSX に使えない要素です/);
  assert.throws(() => renderStanza(defOf(Folio)), /フォリオは mount できません/);
  // @ts-expect-error スタンザは FolioComponent ではない
  assert.throws(() => renderFolio(stanza(() => ({ view: html(jsx("p", {})) }))), /フォリオではありません/);
});

test("根の直下の子は根の末尾に、Attach の子はその要素に足す。ルートが持つ要素も置ける", () => {
  const A = stanza(() => ({ view: html(jsx("aside", {})) }));
  const B = stanza(() => ({ view: html(jsx("nav", {})) }));
  const r = renderFolio(folio(() => ({ view: html(jsx("body", { children: [
    jsx("header", { children: "見出し" }),
    jsx(Attach, { to: "#side", children: jsx(A, {}) }),
    jsx(B, {}),
    jsx(Attach, { to: "main", children: jsx("p", { children: "本文" }) }),
  ] })) })));
  assert.deepEqual(r.mounts.map(m => [m.target, toHTML(m.nodes)]), [
    ["", '<header>見出し</header><nav data-stanza="2"></nav>'],
    ["#side", '<aside data-stanza="1"></aside>'],
    ["main", "<p>本文</p>"],
  ]);
});

test("mount のテンプレート:置き場所の値なしで 1 回だけ描き、ID は既にあるものに続ける", () => {
  const Title = stanza(({ useState }, props: PropsHandle<{ text: string }>) => {
    const [state] = useState({ n: 3 }, {});
    return { view: html(jsx("h1", { children: [jsx("b", { children: props.bind.text }), jsx("i", { children: state.bind.n })] })), style: css`b { color: red; }` };
  });
  const ids = collectDefs(defOf(folio(() => ({ view: html(doc()) }))));
  collectDefs(defOf(Title), ids);
  assert.equal(defOf(Title).id, "1");
  const r = renderStanza(defOf(Title));
  assert.equal(toHTML(r.mounts[0]!.nodes), '<h1 data-stanza="1"><b data-bind="#text:n.text"></b><i data-bind="#text:0.n">3</i></h1>');
  assert.match(r.css, /@scope \(\[data-stanza="1"\]\)/);
});

test("ID はルートから辿った順に振る。同じスタンザは何度置いても 1 つ", () => {
  const Leaf = stanza(() => ({ view: html(jsx("i", {})) }));
  const Mid = stanza(() => ({ view: html(jsx("div", { children: [jsx(Leaf, {}), jsx(Leaf, {})] })) }));
  const Side = stanza(() => ({ view: html(jsx("aside", { children: jsx(Leaf, {}) })) }));
  const App = folio(() => ({ view: html(doc(jsx(Mid, {}), jsx(Side, {}))) }));
  const ids = collectDefs(defOf(App));
  assert.deepEqual([...ids.keys()], ["0", "1", "2", "3"]);
  assert.equal(ids.get("1"), defOf(Mid));
  assert.equal(ids.get("2"), defOf(Leaf));
  assert.equal(ids.get("3"), defOf(Side));
  assert.match(markup(renderFolio(App)), /^<div data-stanza="1">/);
});

test("view は定義の時点で確定する。自分自身や後ろで定義したスタンザも置ける", () => {
  const Tree: StanzaComponent<any> = stanza(() => ({ view: html(jsx("li", { children: jsx("ul", { children: [jsx(Tree, {}), jsx(Later, {})] }) })) }));
  const Later = stanza(() => ({ view: html(jsx("b", {})) }));
  const ids = collectDefs(defOf(folio(() => ({ view: html(doc(jsx(Tree, {}))) }))));
  assert.deepEqual([...ids.values()].map(d => d.kind), ["folio", "stanza", "stanza"]);
  assert.equal(ids.get("1"), defOf(Tree));
  assert.equal(ids.get("2"), defOf(Later));
});

test("ref の名前は宣言の順に振る", () => {
  const Two = stanza(({ useRef }) => {
    const a = useRef("input");
    const b = useRef("button");
    return { view: html(jsx("div", { children: [jsx("input", { ref: a }), jsx("button", { ref: b })] })) };
  });
  assert.deepEqual(Object.keys(defOf(Two).refs), ["0", "1"]);
});

test("present:束縛なら出し入れするテンプレートを書き、真偽値ならその場で決める", () => {
  const Card = stanza(() => ({ view: html(jsx("aside", {})) }));
  const App = folio(({ useState }) => {
    const [state] = useState({ open: false, tips: true }, {});
    return {
      view: html(doc(
        jsx("ul", { present: state.bind.open, class: "kids" }),
        jsx(Card, { present: state.bind.tips }),
        jsx("p", { present: false, class: "never" }),
        jsx("p", { present: true, class: "always" }),
      )),
    };
  });
  const out = markup(renderFolio(App));
  // 閉じている要素はテンプレートだけ、開いているスタンザはテンプレートと初期の DOM
  assert.match(out, /<template data-when="0\.open"><ul class="kids" data-when-shown><\/ul><\/template>(?!<ul)/);
  assert.match(out, /<template data-stanza-when="0\.tips"><aside data-stanza="1"><\/aside><\/template><aside data-stanza="1">/);
  assert.doesNotMatch(out, /never/);
  assert.match(out, /<p class="always">/);

  assert.throws(() => jsx("p", { present: "yes" }), /present には真偽値の束縛/);
});

test("props を受け取るスタンザは、置き場所で受け取った値を描く", () => {
  const Title = stanza((_, props: PropsHandle<{ text: string }>) => ({ view: html(jsx("h1", { children: props.bind.text })) }));
  assert.equal(defOf(Title).needs, true);
  const App = folio(() => ({ view: html(doc(jsx(Title, { text: "やあ" }))) }));
  assert.match(markup(renderFolio(App)), /<h1[^>]*>やあ<\/h1>/);
});

test("フォリオは channels に channel.from(state, …) を並べ、<html> に初期値を書き出す。ほかのスタンザは書けない", () => {
  const ch = createChannel("t", { mode: oneOf(["a", "b"], { default: "a" }) });
  const App = folio(({ useState }) => {
    const [state] = useState({ mode: "b" as "a" | "b" }, {});
    return { view: html(doc()), channels: [ch.from(state, st => ({ mode: st.mode }))] };
  });
  assert.equal(renderFolio(App).rootAttrs.get("data-t-mode"), "b");

  const twice = folio(({ useState }) => {
    const [state] = useState({ mode: "a" as const }, {});
    return { view: html(doc()), channels: [ch.from(state, st => st), ch.from(state, st => st)] };
  });
  assert.throws(() => defOf(twice), /2 回書いています/);

  // @ts-expect-error channels は folio(…) だけの欄(stanza に書くと型エラー)
  const leaf = stanza(({ useState }) => {
    const [state] = useState({ mode: "a" as const }, {});
    return { view: html(jsx("p", {})), channels: [ch.from(state, st => st)] };
  });
  assert.throws(() => defOf(leaf), /channels はフォリオ\(folio\(…\)\)だけが書けます/);
});

test("根が <body> のフォリオでは body を :scope で指す。<html> が根なら body を指せる", () => {
  const onBody = folio(() => ({ view: html(doc()), style: css`body { margin: 0; }` }));
  assert.throws(() => renderFolio(onBody), /フォリオの根の要素は :scope で指します/);
  assert.match(renderFolio(folio(() => ({ view: html(doc()), style: css`:scope { margin: 0; }` }))).css, /:scope \{ margin: 0; \}/);
  const onHtml = folio(() => ({ view: html(jsx("html", { children: jsx(Attach, { to: "#app" }) })), style: css`body { margin: 0; }` }));
  assert.match(renderFolio(onHtml).css, /body \{ margin: 0; \}/);
});

test("view は html(…) で包む(包み忘れは型エラー)", () => {
  // @ts-expect-error JSX をそのまま view に渡せない
  const Bare = stanza(() => ({ view: jsx("p", {}) }));
  assert.equal(defOf(Bare).kind, "stanza");
});

test("useName は衝突しない名前を返し、スタンザの大域の at-rule は useName の名前に限る", () => {
  const A = stanza(({ useName }) => {
    const spin = useName("spin");
    const prop = useName("angle");
    const face = useName("brand");
    return { view: html(jsx("p", {})), style: css`
      @keyframes ${spin} { to { rotate: 1turn } }
      @property --${prop} { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
      @font-face { font-family: "${face}"; src: local(Arial); }
      :scope { animation: ${spin} 1s; }
      @media (min-width: 1px) { :scope { gap: 1px; } }
    ` };
  });
  const B = stanza(({ useName }) => ({ view: html(jsx("p", {})), style: css`@keyframes ${useName("spin")} { to { rotate: 1turn } }` }));
  const App = folio(() => ({ view: html(doc(jsx(A, {}), jsx(B, {}))) }));
  const out = renderFolio(App).css;
  const names = [...out.matchAll(/@keyframes (spin-\d+)/g)].map(m => m[1]);
  assert.equal(names.length, 2);
  assert.notEqual(names[0], names[1]);
  assert.match(out, /@property --angle-\d+/);

  const literal = (style: string) => folio(() => ({ view: html(doc(jsx(stanza(() => ({ view: html(jsx("p", {})), style: style as never })), {}))) }));
  assert.throws(() => renderFolio(literal("@keyframes spin { to { rotate: 1turn } }")), /@keyframes の名前「spin」は大域です.*useName/);
  assert.throws(() => renderFolio(literal("@-webkit-keyframes spin { to { rotate: 1turn } }")), /@keyframes/);
  assert.throws(() => renderFolio(literal("@property --x { syntax: '<length>'; inherits: false; initial-value: 0px; }")), /@property の名前「x」/);
  assert.throws(() => renderFolio(literal('@font-face { font-family: "Brand"; src: local(Arial); }')), /@font-face の名前「Brand」/);
  // コメントの中は見ない
  assert.doesNotThrow(() => renderFolio(literal("/* @keyframes spin */ :scope { margin: 0; }")));
  // フォリオは直書きしてよい
  const pageLevel = folio(() => ({ view: html(doc()), style: css`@keyframes fade { to { opacity: 0 } }` }));
  assert.match(renderFolio(pageLevel).css, /@keyframes fade/);
  // useName の引数と、定義関数のあとの呼び出し
  assert.throws(() => defOf(stanza(({ useName }) => { useName("1x"); return { view: html(jsx("p", {})) }; })), /useName には英数字/);
  let late!: (label: string) => string;
  defOf(stanza(({ useName }) => { late = useName; return { view: html(jsx("p", {})) }; }));
  assert.throws(() => late("x"), /return した後に useName/);
});

test("<style> と <script> の中身は書けない(style 属性と同じ安全策)。中身のない <script src> は書ける", () => {
  const inside = (child: unknown) => stanza(({ useState }) => {
    const [state] = useState({ css: ".a > b { color: red }" }, {});
    return { view: html(jsx("div", { children: typeof child === "function" ? child(state) : child })) };
  });
  assert.throws(() => place(inside((st: { bind: { css: unknown } }) => jsx("style", { children: st.bind.css }))), /<style> の中身は書けません/);
  assert.throws(() => place(inside(jsx("style", { children: ".a { color: red }" }))), /<style> の中身は書けません/);
  assert.throws(() => place(inside(jsx("script", { children: "alert(1)" }))), /<script> の中身は書けません.*connect/);
  assert.match(place(inside(jsx("script", { type: "module", src: "/x.js" }))), /<script type="module" src="\/x.js"><\/script>/);
});

test("名前付きの引数:.with({ … }) は束縛と定数を混ぜて data-on に書き出す", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ id: "a", mode: "pin" as "pin" | "preview" }, {
      open: (st, arg: { id: string; mode: "pin" | "preview"; count?: number }) => ({ ...st, id: arg.id, mode: arg.mode }),
    });
    return { view: html(jsx("button", { onClick: actions.open.with({ id: state.bind.id, mode: "preview", count: 2 }) })) };
  });
  const out = place(S);
  const encoded = /data-on="click:0\.open=([^"]+)"/.exec(out)![1]!;
  assert.deepEqual(JSON.parse(decodeURIComponent(encoded)), { id: { b: "0.id" }, mode: { v: "preview" }, count: { v: 2 } });
  assert.ok(!/\s/.test(encoded));

  assert.throws(() => defOf(stanza(({ useState }) => {
    const [, actions] = useState({}, { go: (st, _: { x: object }) => st });
    return { view: html(jsx("button", { onClick: actions.go.with({ x: {} as never }) })) };
  })), /書けるのは、束縛か、文字列・数値・真偽値・null/);

  stanza(({ useState }) => {
    const [, actions] = useState({ n: 1 }, { go: (st, _: { id: string }) => st });
    // @ts-expect-error 欄の型が違う
    void actions.go.with({ id: 1 });
    // @ts-expect-error ない欄
    void actions.go.with({ id: "a", extra: 1 });
    return { view: html(jsx("p", {})) };
  });
});

test("useState を複数書いて同じ名前のアクションがあっても、data-on は自分の状態の番号で書き分ける", () => {
  const S = stanza(({ useState }) => {
    const [, a] = useState({ open: false }, { toggle: st => ({ open: !st.open }) });
    const [, b] = useState({ open: false }, { toggle: st => ({ open: !st.open }) });
    return { view: html(jsx("div", { children: [jsx("button", { onClick: a.toggle }), jsx("button", { onClick: b.toggle })] })) };
  });
  const out = place(S);
  assert.match(out, /data-on="click:0\.toggle"/);
  assert.match(out, /data-on="click:1\.toggle"/);
});

test("useTask は操作と状態(pending、error)を宣言し、マークアップに書ける", () => {
  const S = stanza(({ useState, useTask }) => {
    const [state, actions] = useState({ body: "", id: "a" }, { loaded: (st, body: string) => ({ ...st, body }) });
    const load = useTask(async (id: string) => `body of ${id}`, { mode: "replace", done: actions.loaded });
    const send = useTask(async () => 1, { mode: "drop" });
    return { view: html(jsx("div", { children: [
      jsx("button", { onClick: load.run.with(state.bind.id), disabled: load.bind.pending }),
      jsx("button", { onClick: send.run }),
      jsx("p", { children: load.bind.error }),
    ] })) };
  });
  const out = place(S);
  assert.match(out, /data-on="click:\$task1"/);
  assert.match(out, /data-bind="disabled:1\.pending"/);
  assert.equal(defOf(S).tasks.length, 2);
  assert.equal(defOf(S).tasks[0]!.done, "0.loaded");

  assert.throws(() => defOf(stanza(({ useTask }) => { useTask(async () => 1, { mode: "later" as never }); return { view: html(jsx("p", {})) }; })), /mode は replace、queue、drop/);
  assert.throws(() => defOf(stanza(({ useState, useTask }) => {
    const [state, actions] = useState({ id: "a" }, { loaded: (st, _: string) => st });
    useTask(async () => "x", { done: actions.loaded.with(state.bind.id) as never });
    return { view: html(jsx("p", {})) };
  })), /自分のアクションか、受け取った関数/);

  stanza(({ useState, useTask }) => {
    const [, actions] = useState({ n: 0 }, { set: (st, n: number) => ({ n }) });
    // @ts-expect-error done の引数の型が結果と違う
    useTask(async () => "x", { done: actions.set });
    const t = useTask(async (id: string) => id);
    // @ts-expect-error 引数の要る操作は、そのままでは引数なしの操作にならない(.with が要る)
    const bare: ActionRef<[]> = t.run;
    void bare;
    return { view: html(jsx("p", {})) };
  });
});

test("ストア:フォリオが stores で提供し、どの深さのスタンザも useStore で束縛と操作を書く", () => {
  const editor = createStore<{ title: string; dirty: boolean; items: { id: string; text: string }[] }, { save(): void; open(id: string): void }>("editor");
  const Status = stanza(({ useStore, useEach, useDerive }) => {
    const ed = useStore(editor);
    const rows = useEach(ed, st => st.items, item => item.id);
    const view = useDerive(ed, st => ({ count: st.items.length }));
    return { view: html(jsx("footer", { children: [
      jsx("span", { children: ed.bind.title }),
      jsx("b", { present: ed.bind.dirty, children: "未保存" }),
      jsx("i", { children: view.bind.count }),
      jsx("button", { onClick: ed.actions.save }),
      jsx("ul", { children: rows.map(row => jsx("li", { onClick: ed.actions.open.with(row.bind.id), children: row.bind.text })) }),
    ] })) };
  });
  const Button = stanza((_, props: PropsHandle<{ go: () => void }>) => ({ view: html(jsx("button", { onClick: props.go })) }));
  const Middle = stanza(({ useStore }) => {
    const ed = useStore(editor);
    return { view: html(jsx("div", { children: [jsx(Status, {}), jsx(Button, { go: ed.actions.save })] })) };
  });
  const App = folio(({ useState }) => {
    const [state, actions] = useState({ title: "a", dirty: false, items: [] as { id: string; text: string }[] }, {
      save: st => ({ ...st, dirty: false }),
      open: (st, id: string) => ({ ...st, title: id }),
    });
    return { view: html(doc(jsx(Middle, {}))), stores: [editor.from(state, actions)] };
  });
  const out = markup(renderFolio(App));
  // 値は実行時に決まるので、テンプレートには場所だけを書く
  assert.match(out, /<span data-bind="#text:s0\.title"><\/span>/);
  assert.match(out, /<template data-when="s0\.dirty"><b data-when-shown>未保存<\/b><\/template>/);
  assert.match(out, /data-on="click:\^0\.save"/);
  assert.match(out, /<template data-each="0"><li data-on="click:\^0\.open=r0\.id" data-bind="#text:r0\.text"><\/li><\/template><\/ul>/);
  assert.match(out, /data-stanza-needs="\{&quot;go&quot;:\{&quot;store&quot;:&quot;0\.save&quot;\}\}"/);
  assert.equal(defOf(App).provides.length, 1);
  assert.equal(defOf(Status).stores[0], editor);

  // 型:契約と合わない状態・アクション、ない欄、引数の型の違い
  folio(({ useState }) => {
    const [state, actions] = useState({ title: 1 }, { save: st => st });
    // @ts-expect-error 状態の型が契約と違う(title が数値、ほかの欄がない)
    void editor.from(state, actions);
    return { view: html(jsx("body", {})) };
  });
  stanza(({ useStore }) => {
    const ed = useStore(editor);
    // @ts-expect-error ない欄
    void ed.bind.nope;
    // @ts-expect-error 引数の型が違う
    void ed.actions.open.with({ id: 1 } as never as Binding<number>);
    return { view: html(jsx("p", {})) };
  });
  // stores はフォリオだけ。スタンザに書くと型エラー(実行時も例外)
  // @ts-expect-error stores は folio(…) だけの欄
  assert.throws(() => defOf(stanza(() => ({ view: html(jsx("p", {})), stores: [] }))), /stores はフォリオ/);
  assert.throws(() => defOf(folio(({ useState }) => {
    const [state, actions] = useState({ title: "", dirty: false, items: [] }, { save: st => st, open: (st, _: string) => st });
    return { view: html(jsx("body", {})), stores: [editor.from(state, actions), editor.from(state, actions)] };
  })), /2 回書いています/);
  assert.throws(() => defOf(stanza(({ useStore }) => { useStore(editor); useStore(editor); return { view: html(jsx("p", {})) }; })), /2 回 useStore/);
  assert.throws(() => createStore("1x"), /英数字とハイフン/);
});
