// createRoot とフォリオ(RULES.md 6 章・9 章)。testing/dom.ts を最初に import する
import { assertDev, captureErrors, click, devStats, flush, host, sheetText, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Attach, createChannel, css, folio, html, oneOf, px, stanza, bool, type Props as PropsHandle } from "./index.ts";
import { createRoot } from "./testing/mount.ts";
import { jsx } from "./jsx-runtime.ts";

const label = (text: string) => stanza(() => ({ view: html(jsx("p", { class: "label", children: text })) }));
const withDiv = (id: string) => {
  const el = document.createElement("div");
  el.id = id;
  document.body.append(el);
  return el;
};
const body = (...children: unknown[]) => jsx("body", { children });
const attach = (to: string, ...children: unknown[]) => jsx(Attach, { to, children });
const folioOf = (...children: unknown[]) => folio(() => ({ view: html(body(...children)) }));

test("根の直下の子は、<body> の末尾に足される", () => {
  const first = document.createElement("header");
  document.body.append(first);
  track(createRoot(folioOf(jsx(label("A"), {}), jsx("section", { id: "s" })), document.body));
  const kids = [...document.body.children];
  assert.equal(kids[0], first);
  assert.deepEqual(kids.slice(1).map(k => k.localName), ["p", "section"]);
  assert.equal(document.body.querySelector("p")?.textContent, "A");
});

test("<Attach to> は、当たった要素の中にスタンザを置く。置いたスタンザの外には置かない", () => {
  const a = withDiv("a");
  const b = withDiv("b");
  track(createRoot(folioOf(attach("#a", jsx(label("A"), {})), attach("#b", jsx(label("B"), {}))), document.body));
  assert.equal(a.textContent, "A");
  assert.equal(b.textContent, "B");
  assert.equal(document.querySelectorAll("p.label").length, 2);
});

test("Attach の中に複数の子を書くと、その順に並ぶ", () => {
  const a = withDiv("a");
  track(createRoot(folioOf(attach("#a", jsx(label("1"), {}), jsx(label("2"), {}))), document.body));
  assert.deepEqual([...a.children].map(c => c.textContent), ["1", "2"]);
});

test("createRoot は根の要素を新しく作らず、渡した <body> のまま引き継ぐ", () => {
  const root = track(createRoot(folioOf(), document.body));
  assert.equal(root.element, document.body);
  assert.equal(document.querySelectorAll("body").length, 1);
});

test("<html> を根にするフォリオは document.documentElement で起動でき、Attach で <body> の中に置ける", () => {
  const a = withDiv("a");
  const App = folio(() => ({ view: html(jsx("html", { children: attach("#a", jsx(label("H"), {})) })) }));
  const root = track(createRoot(App, document.documentElement));
  assert.equal(root.element, document.documentElement);
  assert.equal(a.textContent, "H");
});

test("Attach の to が根そのものを指す(body)と、根の末尾に足される", () => {
  track(createRoot(folioOf(attach("body", jsx(label("R"), {}))), document.body));
  assert.equal(document.body.lastElementChild?.textContent, "R");
});

test("Attach の to に当たる要素がないと、例外になる", () => {
  assert.throws(() => createRoot(folioOf(attach("#nothing", jsx(label("x"), {}))), document.body), /「#nothing」に当たる要素が <body> の中に 0 個/);
});

test("Attach の to に複数の要素が当たると、例外になる", () => {
  withDiv("x").className = "dup";
  withDiv("y").className = "dup";
  assert.throws(() => createRoot(folioOf(attach(".dup", jsx(label("x"), {}))), document.body), /「\.dup」に当たる要素が <body> の中に 2 個/);
});

test("Attach の失敗で何も置かれず、そのあとの createRoot は通る", () => {
  assert.throws(() => createRoot(folioOf(attach("#nothing", jsx(label("x"), {}))), document.body));
  assert.equal(document.body.hasAttribute("data-stanza"), false);
  assert.equal(document.querySelectorAll("p.label").length, 0);
  withDiv("ok");
  track(createRoot(folioOf(attach("#ok", jsx(label("y"), {}))), document.body));
  assert.equal(document.querySelector("#ok")?.textContent, "y");
});

test("根のタグが合わないと例外になり、根は使われない", () => {
  assert.throws(() => createRoot(folioOf(), document.documentElement), /根は <body> なので.*document\.body.*渡されたのは <html>/);
  assert.throws(() => createRoot(folioOf(), host("main")), /渡されたのは <main>/);
  const Html = folio(() => ({ view: html(jsx("html", {})) }));
  assert.throws(() => createRoot(Html, document.body), /根は <html> なので.*document\.documentElement.*渡されたのは <body>/);
  track(createRoot(folioOf(), document.body));
});

test("createRoot にスタンザを渡すと例外になる", () => {
  assert.throws(() => createRoot(label("x") as never, document.body), /folio\(…\) で定義したフォリオ/);
});

test("createRoot を 2 回呼ぶと、2 回目は例外になり、1 つ目は動き続ける", () => {
  const Counter = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.inc })] })) };
  });
  const a = withDiv("a");
  track(createRoot(folioOf(attach("#a", jsx(Counter, {}))), document.body));
  assert.throws(() => createRoot(folioOf(), document.body), /ルートは文書に 1 つです/);
  assert.equal(document.body.hasAttribute("data-stanza"), true);
  click(a.querySelector("button")!);
  assert.equal(a.querySelector("output")?.textContent, "1");
});

test("stop すると、置いたものが外れ、静的な要素は残り、再度 createRoot できる", () => {
  const a = withDiv("a");
  const fixed = document.createElement("header");
  fixed.textContent = "静的";
  document.body.prepend(fixed);
  const App = () => folioOf(attach("#a", jsx(label("A"), {})), jsx(label("tail"), {}));
  const root = track(createRoot(App(), document.body));
  assert.equal(document.querySelectorAll("p.label").length, 2);
  root.stop();
  assert.equal(document.querySelectorAll("p.label").length, 0);
  assert.equal(a.childNodes.length, 0);
  assert.equal(a.parentElement, document.body);
  assert.equal(fixed.textContent, "静的");
  assert.equal(document.body.hasAttribute("data-stanza"), false);
  track(createRoot(App(), document.body));
  assert.equal(document.querySelectorAll("p.label").length, 2);
});

test("stop を 2 回呼んでも壊れない", () => {
  const root = track(createRoot(folioOf(jsx(label("x"), {})), document.body));
  root.stop();
  root.stop();
  assert.equal(document.querySelectorAll("p.label").length, 0);
  track(createRoot(folioOf(), document.body));
});

test("stop した後は、外れた要素を文書に戻しても、置いたスタンザの操作が効かない(abort される)", () => {
  const Counter = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.inc })] })) };
  });
  const root = track(createRoot(folioOf(jsx(Counter, {})), document.body));
  const button = document.querySelector("button")!;
  const output = document.querySelector("output")!;
  click(button);
  assert.equal(output.textContent, "1");
  root.stop();
  const stanzaRoot = button.parentElement!;
  assert.equal(stanzaRoot.isConnected, false);
  assert.equal(stanzaRoot.hasAttribute("data-stanza"), true);
  document.body.append(stanzaRoot);
  assert.equal(button.isConnected, true);
  click(button);
  assert.equal(output.textContent, "1");
});

test("フォリオが管理しない静的な HTML は、起動しても操作しても変わらない", async () => {
  document.body.innerHTML = `<header id="h" class="x">見出し</header><main><div id="a"></div></main><footer>脚注</footer>`;
  const before = document.body.innerHTML;
  const App = folio(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(body(attach("#a", jsx("button", { onClick: actions.inc, children: state.bind.n })))) };
  });
  const errors = captureErrors();
  const root = track(createRoot(App, document.body));
  const staticParts = () => ["header", "footer"].map(t => document.querySelector(t)!.outerHTML);
  assert.deepEqual(staticParts(), ['<header id="h" class="x">見出し</header>', "<footer>脚注</footer>"]);
  click(document.querySelector("button")!);
  await flush();
  assert.deepEqual(staticParts(), ['<header id="h" class="x">見出し</header>', "<footer>脚注</footer>"]);
  assert.equal(document.querySelector("main")?.children.length, 1);
  assert.equal(errors.calls.length, 0);
  root.stop();
  assert.equal(document.body.innerHTML, before);
});

test("静的な要素を手で書き換えても、開発時の見張りは何も言わない", async () => {
  document.body.innerHTML = `<header id="h">見出し</header><div id="a"></div>`;
  const errors = captureErrors();
  track(createRoot(folioOf(attach("#a", jsx(label("x"), {}))), document.body));
  assertDev();
  document.querySelector("#h")!.setAttribute("data-hand", "1");
  document.querySelector("#h")!.textContent = "手書き";
  document.body.append(document.createElement("aside"));
  await flush();
  assert.equal(errors.calls.length, 0);
});

test("フォリオの props を持たない状態と操作は、根の直下のスタンザに props で渡せる", () => {
  const Item = stanza((_, props: PropsHandle<{ n: number; inc: () => void }>) => {
    return { view: html(jsx("button", { onClick: props.inc, children: props.bind.n })) };
  });
  const App = folio(({ useState }) => {
    const [state, actions] = useState({ n: 3 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(body(jsx(Item, { n: state.bind.n, inc: actions.inc }))) };
  });
  track(createRoot(App, document.body));
  const button = document.querySelector("button")!;
  assert.equal(button.textContent, "3");
  click(button);
  assert.equal(button.textContent, "4");
});

// ---- チャネル ----

const layout = createChannel("lay", {
  mode: oneOf(["list", "grid"], { default: "list" }),
  gap: px({ min: 0, max: 32, default: 8 }),
  dense: bool({ default: false }),
});
const layoutApp = () => folio(({ useState }) => {
  const [state, actions] = useState({ mode: "list" as "list" | "grid", gap: 8, dense: false }, {
    grid: st => ({ ...st, mode: "grid" as const }),
    gap: st => ({ ...st, gap: 100 }),
    dense: st => ({ ...st, dense: true }),
  });
  return {
    view: html(body(jsx("button", { id: "grid", onClick: actions.grid }), jsx("button", { id: "dense", onClick: actions.dense }),
      jsx("button", { id: "gap", onClick: actions.gap }))),
    channels: [layout.from(state, st => ({ mode: st.mode, gap: st.gap, dense: st.dense }))],
  };
});

test("チャネルは、起動した時点で <html> の属性と CSS 変数に書かれる", () => {
  track(createRoot(layoutApp(), document.body));
  const el = document.documentElement;
  assert.equal(el.getAttribute("data-lay-mode"), "list");
  assert.equal(el.getAttribute("data-lay-dense"), "false");
  assert.equal(el.style.getPropertyValue("--lay-gap"), "8px");
  assert.equal(document.body.hasAttribute("data-lay-mode"), false);
});

test("状態が変わると、チャネルの属性が更新される", () => {
  track(createRoot(layoutApp(), document.body));
  click(document.querySelector("#grid")!);
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
  assert.equal(document.documentElement.getAttribute("data-lay-dense"), "false");
  click(document.querySelector("#dense")!);
  assert.equal(document.documentElement.getAttribute("data-lay-dense"), "true");
  click(document.querySelector("#gap")!);
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "32px");
});

test("根が <html> のフォリオでも、チャネルは <html> に書かれる", () => {
  const App = folio(({ useState }) => {
    const [state] = useState({ gap: 5 }, {});
    return { view: html(jsx("html", {})), channels: [layout.from(state, st => ({ mode: "grid" as const, gap: st.gap, dense: true }))] };
  });
  track(createRoot(App, document.documentElement));
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "5px");
});

test("数値のチャネルは、範囲外の値を範囲に丸めて書く", () => {
  const App = folio(({ useState }) => {
    const [state] = useState({ gap: 100 }, {});
    return { view: html(body()), channels: [layout.from(state, st => ({ mode: "list" as const, gap: st.gap, dense: false }))] };
  });
  track(createRoot(App, document.body));
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "32px");
});

test("stop したとき、書いたチャネルの値(属性と CSS 変数)を <html> から外す", () => {
  const root = track(createRoot(layoutApp(), document.body));
  const el = document.documentElement;
  assert.equal(el.getAttribute("data-lay-mode"), "list");
  root.stop();
  assert.equal(el.hasAttribute("data-lay-mode"), false);
  assert.equal(el.hasAttribute("data-lay-dense"), false);
  assert.equal(el.style.getPropertyValue("--lay-gap"), "");
  assert.deepEqual(el.getAttributeNames(), []);   // チャネルが作った style 属性も残さない
});

test("stop で外すのはフォリオが書いたチャネルの値だけで、もとから <html> にあった属性と style の宣言は残る", () => {
  const el = document.documentElement;
  el.setAttribute("lang", "ja");
  el.setAttribute("data-theme", "dark");
  el.style.setProperty("--mine", "1px");
  const root = track(createRoot(layoutApp(), document.body));
  assert.equal(el.style.getPropertyValue("--lay-gap"), "8px");
  root.stop();
  assert.equal(el.getAttribute("lang"), "ja");
  assert.equal(el.getAttribute("data-theme"), "dark");
  assert.equal(el.style.getPropertyValue("--mine"), "1px");
  assert.equal(el.style.getPropertyValue("--lay-gap"), "");
  assert.deepEqual(el.getAttributeNames().sort(), ["data-theme", "lang", "style"]);
});

test("stop でチャネルの値を外しても、開発時の見張りは鳴らない", async () => {
  const errors = captureErrors();
  const root = track(createRoot(layoutApp(), document.body));
  assertDev();
  await flush();
  root.stop();
  await flush();
  assert.equal(document.documentElement.hasAttribute("data-lay-mode"), false);
  assert.deepEqual(devStats().violations, {});
  assert.equal(errors.calls.length, 0);
});

/** 既存のコードが持つ状態の代わり:get / subscribe(signal で外れ、解除関数も返す)と、外から値を変える set */
const externalValue = <T,>(initial: T) => {
  let value = initial;
  const listeners = new Set<(v: T) => void>();
  return {
    get: () => value,
    subscribe(listener: (v: T) => void, options?: { signal?: AbortSignal }) {
      listeners.add(listener);
      options?.signal?.addEventListener("abort", () => listeners.delete(listener), { once: true });
      return () => listeners.delete(listener);
    },
    set(next: T) { value = next; for (const l of [...listeners]) l(next); },
    get listeners() { return listeners.size; },
  };
};
const liveApp = (theme: ReturnType<typeof externalValue<{ mode: "list" | "grid"; gap: number }>>) =>
  folio(() => ({ view: html(body()), channels: [layout.from(theme, t => ({ mode: t.mode, gap: t.gap, dense: false }))] }));

test("チャネルの from は外の値(LiveValue)も受け取り、起動した時点の値を <html> に書く", () => {
  const theme = externalValue({ mode: "grid" as "list" | "grid", gap: 12 });
  track(createRoot(liveApp(theme), document.body));
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "12px");
});

test("外の値が変わると、チャネルだけを書き直す。フォリオは描き直さず、見張りも鳴らない", async () => {
  const errors = captureErrors();
  const theme = externalValue({ mode: "list" as "list" | "grid", gap: 8 });
  const App = liveApp(theme);
  track(createRoot(App, document.body));
  assertDev();
  await flush();
  const before = { ...devStats().renders };
  theme.set({ mode: "grid", gap: 20 });
  await flush();
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "20px");
  assert.deepEqual(devStats().renders, before);
  assert.deepEqual(devStats().violations, {});
  assert.equal(errors.calls.length, 0);
});

test("stop すると外の値の購読を外し、その後に値が変わっても <html> に書かない", () => {
  const theme = externalValue({ mode: "grid" as "list" | "grid", gap: 8 });
  const root = track(createRoot(liveApp(theme), document.body));
  assert.equal(theme.listeners, 1);
  root.stop();
  assert.equal(theme.listeners, 0);
  assert.equal(document.documentElement.hasAttribute("data-lay-mode"), false);
  theme.set({ mode: "list", gap: 4 });
  assert.equal(document.documentElement.hasAttribute("data-lay-mode"), false);
  assert.equal(document.documentElement.style.getPropertyValue("--lay-gap"), "");
});

test("フォリオの状態と外の値を、別々のチャネルに同時に写せる", () => {
  const other = createChannel("liv", { on: bool({ default: false }) });
  const flag = externalValue(true);
  const App = folio(({ useState }) => {
    const [state, actions] = useState({ mode: "list" as "list" | "grid" }, { grid: () => ({ mode: "grid" as const }) });
    return {
      view: html(body(jsx("button", { id: "grid", onClick: actions.grid }))),
      channels: [layout.from(state, st => ({ mode: st.mode, gap: 8, dense: false })), other.from(flag, on => ({ on }))],
    };
  });
  track(createRoot(App, document.body));
  assert.equal(document.documentElement.getAttribute("data-liv-on"), "true");
  click(document.querySelector("#grid")!);
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
  assert.equal(document.documentElement.getAttribute("data-liv-on"), "true");
  flag.set(false);
  assert.equal(document.documentElement.getAttribute("data-liv-on"), "false");
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
});

test("チャネルの from:外の値の型と map の型が合わなければ型エラー", () => {
  const theme = externalValue({ mode: "grid" as "list" | "grid", gap: 8 });
  // @ts-expect-error mode は "list" | "grid" だけ
  folio(() => ({ view: html(body()), channels: [layout.from(theme, t => ({ mode: "tile", gap: t.gap, dense: false }))] }));
  // @ts-expect-error 外の値に gap はない
  folio(() => ({ view: html(body()), channels: [layout.from(externalValue({ mode: "grid" as const }), t => ({ mode: t.mode, gap: t.gap, dense: false }))] }));
});

test("stop でチャネルの値を外した後、createRoot し直すと値がまた書かれ、もう一度 stop するとまた外れる", () => {
  const el = document.documentElement;
  track(createRoot(layoutApp(), document.body)).stop();
  assert.equal(el.hasAttribute("data-lay-mode"), false);
  const again = track(createRoot(layoutApp(), document.body));
  assert.equal(el.getAttribute("data-lay-mode"), "list");
  assert.equal(el.getAttribute("data-lay-dense"), "false");
  assert.equal(el.style.getPropertyValue("--lay-gap"), "8px");
  again.stop();
  assert.deepEqual(el.getAttributeNames(), []);
});

test("createRoot が起動の途中で失敗したら、書いたチャネルの値を <html> から外す", () => {
  // 子の connect はフォリオの最初の描画より先に動くので、チャネルを書いた後で失敗させる(フォリオ自身の connect で投げる)
  const el = document.documentElement;
  let seen: string | null = null;
  const App = folio(({ useState }) => {
    const [state] = useState({ gap: 5 }, {});
    return {
      view: html(body(jsx("p", { children: "x" }))),
      channels: [layout.from(state, st => ({ mode: "grid" as const, gap: st.gap, dense: true }))],
      connect: () => { seen = `${el.getAttribute("data-lay-mode")} ${el.style.getPropertyValue("--lay-gap")}`; throw new Error("フォリオの connect が失敗"); },
    };
  });
  el.setAttribute("lang", "ja");
  assert.throws(() => createRoot(App, document.body), /フォリオの connect が失敗/);
  assert.equal(seen, "grid 5px");   // 失敗の前に、チャネルの値は書かれていた
  assert.deepEqual(el.getAttributeNames(), ["lang"]);
});

test("起動の途中で失敗した巻き戻しでチャネルの値を外しても、開発時の見張りは鳴らない", async () => {
  const errors = captureErrors();
  track(createRoot(layoutApp(), document.body)).stop();   // 見張りを先に動かしておく
  assertDev();
  const App = folio(({ useState }) => {
    const [state] = useState({ gap: 5 }, {});
    return {
      view: html(body()),
      channels: [layout.from(state, st => ({ mode: "grid" as const, gap: st.gap, dense: true }))],
      connect: () => { throw new Error("フォリオの connect が失敗"); },
    };
  });
  assert.throws(() => createRoot(App, document.body), /フォリオの connect が失敗/);
  await flush();
  assert.equal(document.documentElement.hasAttribute("data-lay-mode"), false);
  assert.deepEqual(devStats().violations, {});
  assert.equal(errors.calls.length, 0);
});

test("stop で外した名前は忘れる:後で利用者のコードが同じ名前の属性と CSS 変数を書いても、チャネルのない次のフォリオの stop では消えない", () => {
  const el = document.documentElement;
  track(createRoot(layoutApp(), document.body)).stop();
  assert.equal(el.hasAttribute("data-lay-mode"), false);
  el.setAttribute("data-lay-mode", "mine");
  el.style.setProperty("--lay-gap", "3px");
  track(createRoot(folioOf(jsx("p", { children: "x" })), document.body)).stop();
  assert.equal(el.getAttribute("data-lay-mode"), "mine");
  assert.equal(el.style.getPropertyValue("--lay-gap"), "3px");
});

test("チャネルと同じ名前の属性がもとから <html> にあった場合、stop では外れる(上書き前の値には戻さない)", () => {
  const el = document.documentElement;
  el.setAttribute("data-lay-mode", "grid");
  el.setAttribute("lang", "ja");
  const root = track(createRoot(layoutApp(), document.body));
  assert.equal(el.getAttribute("data-lay-mode"), "list");
  root.stop();
  assert.equal(el.getAttribute("data-lay-mode"), null);
  assert.equal(el.getAttribute("lang"), "ja");
});

test("stop した後の再起動で、チャネルが新しい値に更新される", () => {
  const App = (mode: "list" | "grid") => folio(({ useState }) => {
    const [state] = useState({ mode }, {});
    return { view: html(body()), channels: [layout.from(state, st => ({ mode: st.mode, gap: 1, dense: false }))] };
  });
  track(createRoot(App("list"), document.body)).stop();
  track(createRoot(App("grid"), document.body));
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "grid");
});

test("同じチャネルを channels に 2 回書くと、定義時に例外になる", () => {
  const App = folio(({ useState }) => {
    const [state] = useState({ gap: 1 }, {});
    const w = layout.from(state, () => ({ mode: "list" as const, gap: 1, dense: false }));
    return { view: html(body()), channels: [w, w] };
  });
  assert.throws(() => createRoot(App, document.body), /チャネル lay を channels に 2 回/);
});

test("スタンザに channels を書くと例外になる", () => {
  // @ts-expect-error channels は folio(…) だけの欄
  const S = stanza(({ useState }) => {
    const [state] = useState({ gap: 1 }, {});
    return { view: html(jsx("p", {})), channels: [layout.from(state, () => ({ mode: "list" as const, gap: 1, dense: false }))] };
  });
  assert.throws(() => createRoot(folioOf(jsx(S, {})), document.body), /channels はフォリオ/);
});

// ---- CSS ----

test("フォリオとスタンザの CSS が、文書の adoptedStyleSheets に入る", () => {
  const S = stanza(() => ({ view: html(jsx("p", {})), style: css`:scope { color: red; }` }));
  const App = folio(() => ({ view: html(body(jsx(S, {}))), style: css`:scope { margin: 0; }` }));
  const before = document.adoptedStyleSheets.length;
  track(createRoot(App, document.body));
  assert.equal(document.adoptedStyleSheets.length, before + 2);
  const text = document.adoptedStyleSheets.slice(before).map(sheetText).join("");
  assert.match(text, /margin: 0/);
  assert.match(text, /color: red/);
});

test("スタンザとフォリオの CSS はレイヤー poetic に入り、ランタイムはレイヤーの順序を宣言しない(<head> に <style> を置かない)", () => {
  const S = stanza(() => ({ view: html(jsx("p", {})), style: css`:scope { color: red; }` }));
  const App = folio(() => ({ view: html(body(jsx(S, {}))), style: css`:scope { margin: 0; }` }));
  const before = document.adoptedStyleSheets.length;
  const styles = document.head.querySelectorAll("style").length;
  track(createRoot(App, document.body));
  const added = document.adoptedStyleSheets.slice(before);
  assert.equal(added.length, 2);
  for (const sheet of added) assert.match(sheetText(sheet), /^@layer poetic \{\n@scope /);
  assert.equal(document.head.querySelectorAll("style").length, styles);
});

test("起動し直しても、同じフォリオの CSS は重ねて入らない", () => {
  const App = folio(() => ({ view: html(body()), style: css`:scope { padding: 0; }` }));
  track(createRoot(App, document.body)).stop();
  const count = document.adoptedStyleSheets.length;
  track(createRoot(App, document.body));
  assert.equal(document.adoptedStyleSheets.length, count);
});

// ---- 定義域の外 ----
// 起動時の値は renderFolio で整形されて例外になり、rootElement は設定されない。次の createRoot は通る

test("チャネルの値が定義域の外のとき、起動が例外になる", () => {
  const App = folio(({ useState }) => {
    const [state] = useState({ mode: "wide" }, {});
    return { view: html(body()), channels: [layout.from(state, st => ({ mode: st.mode as never, gap: 1, dense: false }))] };
  });
  assert.throws(() => createRoot(App, document.body), /oneOf の候補にない値です: wide/);
  assert.equal(document.body.hasAttribute("data-stanza"), false);
  track(createRoot(folioOf(), document.body));
});

test("操作で状態が定義域の外になると、例外が報告される(現状は属性が前の値のまま残る)", () => {
  const App = folio(({ useState }) => {
    const [state, actions] = useState({ mode: "list" }, { bad: () => ({ mode: "wide" }) });
    return {
      view: html(body(jsx("button", { onClick: actions.bad }))),
      channels: [layout.from(state, st => ({ mode: st.mode as never, gap: 1, dense: false }))],
    };
  });
  track(createRoot(App, document.body));
  const reported: string[] = [];
  const onError = (e: Event) => {
    reported.push(String((e as ErrorEvent).error?.message ?? (e as ErrorEvent).message));
    e.preventDefault();
  };
  window.addEventListener("error", onError);
  try {
    click(document.querySelector("button")!);
  } finally {
    window.removeEventListener("error", onError);
  }
  assert.equal(reported.length, 1);
  assert.match(reported[0]!, /oneOf の候補にない値です: wide/);
  // 仕様未定: 例外で描き直しが止まるので、属性は前の値のまま残る
  assert.equal(document.documentElement.getAttribute("data-lay-mode"), "list");
});

// ---- 配置の境界と開発時の見張り ----

test("Attach の置き先に元から子があっても残り、置いたものは末尾に足され、stop で外れるのは置いたものだけ", () => {
  const a = withDiv("a");
  a.innerHTML = "<i>前</i>";
  const root = track(createRoot(folioOf(attach("#a", jsx(label("new"), {}))), document.body));
  assert.deepEqual([...a.children].map(c => c.localName), ["i", "p"]);
  root.stop();
  assert.deepEqual([...a.children].map(c => c.localName), ["i"]);
});

test("<html> 根のフォリオで、根の直下に書いた子は <html> の末尾に足される", () => {
  const App = folio(() => ({ view: html(jsx("html", { children: jsx(label("H"), {}) })) }));
  const root = track(createRoot(App, document.documentElement));
  assert.equal(document.documentElement.lastElementChild?.localName, "p");
  assert.equal(document.documentElement.lastElementChild?.textContent, "H");
  root.stop();
  assert.equal(document.querySelectorAll("p.label").length, 0);
});

test("Attach に置いたスタンザでない素の要素を手で書き換えると、開発時の見張りが報告する", async () => {
  withDiv("a");
  const errors = captureErrors();
  track(createRoot(folioOf(attach("#a", jsx("section", { id: "plain" }))), document.body));
  assertDev();
  document.querySelector("#plain")!.setAttribute("data-hand", "1");
  await flush();
  assert.ok(errors.calls.length >= 1);
});

test("根の直下に置いた素の要素を手で書き換えると、開発時の見張りが報告する", async () => {
  const errors = captureErrors();
  track(createRoot(folioOf(jsx("section", { id: "plain" })), document.body));
  assertDev();
  document.querySelector("#plain")!.setAttribute("data-hand", "1");
  await flush();
  assert.ok(errors.calls.length >= 1);
});

test("stop した後は、外れた要素を文書に戻して書き換えても、開発時の見張りは黙る", async () => {
  const errors = captureErrors();
  const root = track(createRoot(folioOf(jsx("section", { id: "plain" })), document.body));
  assertDev();
  const section = document.querySelector("#plain")!;
  root.stop();
  document.body.append(section);
  section.setAttribute("data-hand", "1");
  await flush();
  assert.equal(errors.calls.length, 0);
});

test("Attach の to が根の外の要素(<head>、<html>)にだけ当たるときは、0 個の例外になる", () => {
  assert.throws(() => createRoot(folioOf(attach("head", jsx(label("x"), {}))), document.body), /「head」に当たる要素が <body> の中に 0 個/);
  assert.throws(() => createRoot(folioOf(attach("html", jsx(label("x"), {}))), document.body), /「html」に当たる要素が <body> の中に 0 個/);
  track(createRoot(folioOf(), document.body));
});

test("チャネルが書く <html> の属性を手で書き換えると報告され、チャネル以外の <html> の属性では黙る", async () => {
  const errors = captureErrors();
  track(createRoot(layoutApp(), document.body));
  assertDev();
  document.documentElement.setAttribute("lang", "ja");
  await flush();
  assert.equal(errors.calls.length, 0);
  document.documentElement.setAttribute("data-lay-mode", "grid");
  await flush();
  assert.ok(errors.calls.length >= 1);
});

// ---- 根の直下と <Attach> の直下に、後から置かれる要素(present) ----

/** 根の直下か Attach の直下に、present で出し入れする要素・スタンザと、それを開閉するボタンを書いたフォリオ */
const lateApp = (wrap: (...children: unknown[]) => unknown) => {
  const Child = stanza(({ useState }) => {
    const [state, actions] = useState({ c: 0 }, { inc: st => ({ c: st.c + 1 }) });
    return { view: html(jsx("button", { class: "child", onClick: actions.inc, children: state.bind.c })) };
  });
  return folio(({ useState, useEach }) => {
    const [state, actions] = useState({ open: false, n: 0, items: [{ id: "a" }] }, {
      toggle: st => ({ ...st, open: !st.open }),
      inc: st => ({ ...st, n: st.n + 1 }),
      add: st => ({ ...st, items: [...st.items, { id: "b" }] }),
    });
    const rows = useEach(state, st => st.items, item => item.id);
    return {
      view: html(body(wrap(
        jsx("button", { class: "toggle", onClick: actions.toggle, children: "開閉" }),
        jsx("button", { class: "add", onClick: actions.add, children: "足す" }),
        jsx("section", { present: state.bind.open, class: "late", children: [
          jsx("output", { children: state.bind.n }),
          jsx("button", { class: "inc", onClick: actions.inc, children: "+" }),
          jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.id })) }),
          jsx(Child, {}),
        ] }),
        jsx(Child, { present: state.bind.open }),
      ))),
    };
  });
};

for (const [where, wrap, setup] of [
  ["根の直下", (...children: unknown[]) => children, () => {}],
  ["<Attach> の直下", (...children: unknown[]) => attach("#late", ...children), () => { withDiv("late"); }],
] as const) {
  test(`${where}に present で後から置いた要素は、フォリオのものとして束縛・操作・一覧・子のスタンザが動く`, () => {
    setup();
    track(createRoot(lateApp(wrap), document.body));
    const q = (selector: string) => document.querySelector(selector);
    assert.equal(q(".late"), null);
    click(q(".toggle")!);
    assert.equal(q(".late output")!.textContent, "0");
    click(q(".late .inc")!);
    assert.equal(q(".late output")!.textContent, "1");
    click(q(".add")!);
    assert.deepEqual([...document.querySelectorAll(".late li")].map(li => li.textContent), ["a", "b"]);
    // 置いた要素の中に固定で書いた子と、present で置いた子のスタンザ(それぞれ自分の状態)
    const children = [...document.querySelectorAll(".child")];
    assert.equal(children.length, 2);
    click(children[0]!);
    assert.deepEqual(children.map(el => el.textContent), ["1", "0"]);
    click(children[1]!);
    assert.deepEqual(children.map(el => el.textContent), ["1", "1"]);
    // 閉じると外れ、もう一度開くと初期値から
    click(q(".toggle")!);
    assert.equal(q(".late"), null);
    assert.equal(document.querySelectorAll(".child").length, 0);
    click(q(".toggle")!);
    assert.deepEqual([...document.querySelectorAll(".child")].map(el => el.textContent), ["0", "0"]);
    assert.equal(q(".late output")!.textContent, "1");   // フォリオの状態は残る
  });

  test(`${where}に present で後から置いた要素とスタンザは、stop で外れる`, () => {
    setup();
    const root = createRoot(lateApp(wrap), document.body);
    click(document.querySelector(".toggle")!);
    assert.equal(document.querySelectorAll(".late, .child").length, 3);
    root.stop();
    assert.equal(document.querySelectorAll(".late, .child, .toggle, template").length, 0);
  });

  test(`${where}に present で後から置いた要素への、描き直し以外の書き込みを見張りが数える`, async () => {
    setup();
    track(createRoot(lateApp(wrap), document.body));
    assertDev();
    click(document.querySelector(".toggle")!);
    await flush();
    const errors = captureErrors();
    document.querySelector(".late")!.setAttribute("title", "手書き");
    await flush();
    assert.equal(errors.calls.length, 1);
    assert.match(String(errors.calls[0]![0]), /描き直し以外で DOM が変わりました/);
  });
}
