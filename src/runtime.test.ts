// DOM の要るテストの手本。testing/dom.ts を最初に import する(DOM と DEV を用意する。順序の理由はそのファイルの冒頭)
import { assertDev, captureErrors, click, devStats, flush, host, input, live, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Attach, createStore, folio, html, stanza } from "./index.ts";
import { createRoot, mount, provide } from "./testing/mount.ts";
import { jsx } from "./jsx-runtime.ts";

/** カウンタ:ボタンを押すと数が増え、数は <output> に束縛される */
const Counter = stanza(({ useState }) => {
  const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
  return {
    view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("button", { onClick: actions.inc, children: "+1" }),
    ] })),
  };
});

test("mount すると、置き場所の中に描かれ、束縛が入る", () => {
  const place = host();
  const mounted = track(mount(Counter, place));
  assert.equal(place.querySelector("output")?.textContent, "0");
  assert.equal(mounted.element.parentElement, place);
});

test("クリックでアクションが動き、DOM が同期で変わる", () => {
  const place = host();
  track(mount(Counter, place));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("output")?.textContent, "2");
});

test("stop すると DOM から外れ、クリックしても動かない", () => {
  const place = host();
  const mounted = mount(Counter, place);
  const button = mounted.element.querySelector("button")!;
  mounted.stop();
  assert.equal(place.children.length, 0);
  click(button);
  assert.equal(place.children.length, 0);
});

const App = () => folio(() => ({ view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Counter, {}) }) })) }));
const withApp = () => document.body.replaceChildren(Object.assign(document.createElement("div"), { id: "app" }));

test("createRoot はフォリオの <Attach> にスタンザを置き、stop で外す", () => {
  withApp();
  const root = track(createRoot(App(), document.body));
  assert.equal(document.querySelector("#app output")?.textContent, "0");
  assert.equal(document.body.hasAttribute("data-stanza"), true);
  root.stop();
  assert.equal(document.querySelector("#app output"), null);
  assert.equal(document.body.hasAttribute("data-stanza"), false);
});

// createRoot は文書に 1 つ。前のテストが止め忘れた root を track が止めるので、ここで createRoot が通る
test("止め忘れた root は track が afterEach で止める(1/2:止めずに終わる)", () => {
  withApp();
  track(createRoot(App(), document.body));
  assert.equal(document.body.hasAttribute("data-stanza"), true);
});

test("止め忘れた root は track が afterEach で止める(2/2:前のテストの root が残っていない)", () => {
  assert.equal(document.body.hasAttribute("data-stanza"), false);
  assert.equal(document.body.children.length, 0);
  withApp();
  track(createRoot(App(), document.body));
  assert.equal(document.querySelector("#app output")?.textContent, "0");
});

test("後片付けの後でも、前のテストの mount が残らず、同じ定義を置き直せる", () => {
  assert.equal(document.body.children.length, 0);
  const place = host();
  track(mount(Counter, place));
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("output")?.textContent, "1");
});

test("開発時の見張り:connect が DOM を書くと、console.error と violations に出る", async () => {
  const Rogue = stanza(({ useRef }) => {
    const p = useRef("p");
    return {
      view: html(jsx("p", { ref: p, children: "x" })),
      connect: ({ use, unsafeElement }) => { unsafeElement(use(p)).setAttribute("data-rogue", "1"); },
    };
  });
  const errors = captureErrors();
  const mounted = track(mount(Rogue, host()));
  await flush();
  assertDev();
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), /描き直し以外で DOM が変わりました.*属性 data-rogue/);
  assert.equal(Object.values(devStats().violations).reduce((a, b) => a + b, 0), 1);
  assert.equal(mounted.element.getAttribute("data-rogue"), "1");
});

test("後片付けの後に、<html> / <body> の属性が消える(1/2:書いて終わる)", () => {
  document.documentElement.setAttribute("data-theme", "dark");
  document.documentElement.setAttribute("style", "--x: 1");
  document.body.setAttribute("data-leak", "1");
});

test("後片付けの後に、<html> / <body> の属性が消える(2/2:残っていない)", () => {
  assert.deepEqual(document.documentElement.getAttributeNames(), []);
  assert.deepEqual(document.body.getAttributeNames(), []);
});

test("input は value を変えて input イベントを送る。live は set で購読者に知らせる", () => {
  const place = host();
  const el = document.createElement("input");
  place.append(el);
  let seen = "";
  el.addEventListener("input", () => { seen = el.value; });
  input(el, "abc");
  assert.equal(seen, "abc");
  const v = live(1);
  const got: number[] = [];
  const off = v.subscribe(n => got.push(n));
  v.set(2);
  off();
  v.set(3);
  assert.deepEqual(got, [2]);
  assert.equal(v.get(), 3);
});

// ---- ストア(ここから下は、useStore するスタンザを mount する。定義は残るので、createRoot のテストはこれより前に置く。最後のテストを除く) ----

const counterStore = createStore<{ n: number }, { bump(): void }>("counter");
const Show = stanza(({ useStore }) => {
  const c = useStore(counterStore);
  return { view: html(jsx("div", { children: [jsx("output", { children: c.bind.n }), jsx("button", { onClick: c.actions.bump })] })) };
});

test("外の値のストア(provide):外の状態を提供し、useStore するスタンザが読み、操作でき、変わると描き直す", () => {
  const state = live({ n: 5 });
  track(provide(counterStore, state, { bump: () => state.set({ n: state.get().n + 1 }) }));
  const place = host();
  track(mount(Show, place));
  assert.equal(place.querySelector("output")?.textContent, "5");
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("output")?.textContent, "6");
  state.set({ n: 10 });
  assert.equal(place.querySelector("output")?.textContent, "10");
});

test("外の値のストア(provide)を止めた後は、提供されていない mount が落ちる(提供が戻っている)", () => {
  assert.throws(() => mount(Show, host()), /提供されていません/);
});

// 最後に置く:ここまでに useStore するスタンザの定義が溜まっているので、フォリオは同じストアを提供する
test("フォリオの stores:createRoot が提供し、<Attach> のスタンザが useStore で読む", () => {
  withApp();
  const Store = folio(({ useState }) => {
    const [state, actions] = useState({ n: 7 }, { bump: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Show, {}) }) })), stores: [counterStore.from(state, actions)] };
  });
  track(createRoot(Store, document.body));
  assert.equal(document.querySelector("#app output")?.textContent, "7");
  click(document.querySelector("#app button")!);
  assert.equal(document.querySelector("#app output")?.textContent, "8");
});

// 本体の不具合(runtime.ts の createRoot は start の失敗で巻き戻さない)の再現。失敗した createRoot が rootElement を残し、以降の createRoot が全滅する。
// 全滅させるので必ずファイルの最後に置く。本体が直ると通るので、todo を外して通常のテストにする
test("createRoot が start の中で失敗しても、次の createRoot が動く", () => {
  withApp();
  const provide = (Child: ReturnType<typeof stanza>) => folio(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { bump: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Child, {}) }) })),
      stores: [counterStore.from(state, actions)],
    };
  });
  const Boom = stanza(() => ({
    view: html(jsx("div", {})),
    connect: () => { throw new Error("connect 失敗"); },
  }));
  assert.throws(() => createRoot(provide(Boom), document.body), /connect 失敗/);
  withApp();
  track(createRoot(provide(Counter), document.body));
  assert.equal(document.querySelector("#app output")?.textContent, "0");
});

test("assert の守り:要素どうしの比較が失敗しても、短い説明の AssertionError になる(要素を奥まで文字列にしない)", () => {
  const a = Object.assign(document.createElement("p"), { id: "a", className: "x y" });
  const b = document.createElement("p");
  host().append(a, b);
  assert.equal(a, a);
  assert.deepEqual([a, b], [a, b]);
  assert.notEqual(a, b);
  for (const fail of [() => assert.equal(a, b), () => assert.deepEqual([a], [b]), () => assert.deepEqual({ el: a }, { el: b }), () => assert.notEqual(a, a), () => assert.equal(a, null)]) {
    assert.throws(fail, (error: unknown) => {
      assert.ok(error instanceof assert.AssertionError);
      assert.ok(error.message.length < 400, `説明が長すぎる(${error.message.length} 文字)`);
      assert.equal(typeof error.actual, "string");   // ノードそのものを持たせない(表示する側が辿る)
      return true;
    });
  }
  assert.throws(() => assert.equal(a, b), /<p#a\.x\.y>/);
  // ノードを含まない比較は、node:assert のまま
  assert.throws(() => assert.deepEqual({ n: 1 }, { n: 2 }), { code: "ERR_ASSERTION" });
});

