// ストア(createStore / folio の stores / useStore / provideStore)のテスト。
// 定義の登録はファイルの中で残り、createRoot は溜まった定義すべての useStore を検査する。
// そのため、このファイルでは使うストアを counterStore の 1 つに揃え、createRoot するフォリオは必ずそれを提供する。
// 「提供されていない」createRoot の例外は、定義が溜まる前(最初)に置く。
import { assertDev, click, devStats, flush, host, live, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Attach, createRoot, createStore, folio, html, mount, provideStore, stanza } from "./index.ts";
import { jsx } from "./jsx-runtime.ts";
import type { PropsHandle } from "./define.ts";

type Item = { id: string; text: string };
type CounterState = { n: number; items: Item[] };
const counterStore = createStore<CounterState, { bump(): void; add(id: string): void }>("counter");
type CounterApi = { get(): CounterState; subscribe(l: (v: CounterState) => void, o?: { signal?: AbortSignal }): () => void; actions: { bump(): void; add(id: string): void } };

/** 読む側:数、一覧、派生、操作を useStore から書く */
const Show = stanza(({ useStore, useEach, useDerive }) => {
  const c = useStore(counterStore);
  const rows = useEach(c, st => st.items, item => item.id);
  const view = useDerive(c, st => ({ label: `n=${st.n}`, count: st.items.length }));
  return { view: html(jsx("div", { children: [
    jsx("output", { children: c.bind.n }),
    jsx("em", { children: view.bind.label }),
    jsx("i", { children: view.bind.count }),
    jsx("button", { onClick: c.actions.bump, children: "bump" }),
    jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.text })) }),
  ] })) };
});

const texts = (root: ParentNode, sel: string) => [...root.querySelectorAll(sel)].map(el => el.textContent);
const initial = (): CounterState => ({ n: 5, items: [] });

const noStore = () => folio(() => ({ view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Show, {}) }) })) }));
const withApp = () => document.body.replaceChildren(Object.assign(document.createElement("div"), { id: "app" }));

// ---- createRoot(最初に置く:ここで落ちた後も、以降のフォリオが counterStore を提供すれば createRoot は通る) ----

test("フォリオが useStore されるストアを提供していないと、createRoot が例外になる", () => {
  withApp();
  assert.throws(() => createRoot(document.body, noStore()), /ストア counter を使っています.*提供していません/);
});

test("createRoot が提供不足で落ちても、提供するフォリオなら続けて createRoot できる", () => {
  withApp();
  const App = folio(({ useState }) => {
    const [state, actions] = useState(initial(), { bump: st => ({ ...st, n: st.n + 1 }), add: (st, id: string) => ({ ...st, items: [...st.items, { id: id + "+", text: id + "+" }] }) });
    return { view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Show, {}) }) })), stores: [counterStore.from(state, actions)] };
  });
  const root = track(createRoot(document.body, App));
  assert.equal(document.querySelector("#app output")?.textContent, "5");
  root.stop();
});

// ---- createStore の契約 ----

test("createStore は英数字とハイフン以外の名前を例外にする", () => {
  assert.throws(() => createStore("1abc"), /ストアの名前/);
  assert.throws(() => createStore("a b"), /ストアの名前/);
  assert.throws(() => createStore(""), /ストアの名前/);
  assert.doesNotThrow(() => createStore("my-store1"));
});

test("useStore に createStore の契約以外を渡すと例外になる", () => {
  const Bad = stanza(({ useStore }) => {
    useStore({} as never);
    return { view: html(jsx("div", {})) };
  });
  assert.throws(() => mount(Bad, host()), /createStore/);
});

test("同じストアを 1 つのスタンザで 2 回 useStore すると例外になる", () => {
  const Twice = stanza(({ useStore }) => {
    useStore(counterStore);
    useStore(counterStore);
    return { view: html(jsx("div", {})) };
  });
  assert.throws(() => mount(Twice, host()), /2 回 useStore/);
});

test("フォリオの stores に同じストアを 2 回書くと例外になる", () => {
  const Dup = folio(({ useState }) => {
    const [state, actions] = useState(initial(), { bump: st => st, add: (st, _id: string) => st });
    return { view: html(jsx("body", {})), stores: [counterStore.from(state, actions), counterStore.from(state, actions)] };
  });
  assert.throws(() => createRoot(document.body, Dup), /2 回書いています/);
});

test("stores に store.from(…) 以外を並べると例外になる", () => {
  const Bad = folio(() => ({ view: html(jsx("body", {})), stores: [{} as never] }));
  assert.throws(() => createRoot(document.body, Bad), /store\.from|from\(state, actions\)/);
});

// ---- フォリオの stores に外の値(LiveValue)を渡す ----

/** 外の値を counterStore として提供し、#app に Show を置くフォリオ */
const liveApp = (state: ReturnType<typeof live<CounterState>>, actions: { bump(): void; add(id: string): void }) =>
  folio(() => ({
    view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Show, {}) }) })),
    stores: [counterStore.from(state, actions)],
  }));

test("store.from(LiveValue):useStore するスタンザが外の値を束縛し、アクションの関数で外の状態が変わる", () => {
  withApp();
  const state = live(initial());
  track(createRoot(document.body, liveApp(state, { bump: () => state.set({ ...state.get(), n: state.get().n + 1 }), add: () => {} })));
  const app = document.querySelector("#app")!;
  assert.equal(app.querySelector("output")?.textContent, "5");
  click(app.querySelector("button")!);
  assert.equal(state.get().n, 6);
  assert.equal(app.querySelector("output")?.textContent, "6");
});

test("store.from(LiveValue):外の状態を変えて通知すると、束縛・派生・一覧が描き直される。mount したスタンザも読める", () => {
  withApp();
  const state = live(initial());
  track(createRoot(document.body, liveApp(state, { bump() {}, add() {} })));
  const place = host();
  track(mount(Show, place));
  state.set({ n: 9, items: [{ id: "a", text: "A" }] });
  for (const root of [document.querySelector("#app")!, place]) {
    assert.equal(root.querySelector("output")?.textContent, "9");
    assert.equal(root.querySelector("em")?.textContent, "n=9");
    assert.deepEqual(texts(root, "li"), ["A"]);
  }
});

test("store.from(LiveValue):フォリオを stop すると提供が終わり、外の値の購読も外れる(解除関数も呼ぶ)", () => {
  withApp();
  const state = live(initial());
  let offs = 0;
  const counted = { get: () => state.get(), subscribe: (l: (v: CounterState) => void, o?: { signal?: AbortSignal }) => { const off = state.subscribe(l, o); return () => { offs++; off(); }; } };
  const App = folio(() => ({
    view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Show, {}) }) })),
    stores: [counterStore.from(counted, { bump() {}, add() {} })],
  }));
  const root = createRoot(document.body, App);
  assert.equal(offs, 0);
  root.stop();
  assert.ok(offs >= 1);
  assert.equal(document.querySelector("#app output"), null);
  assert.throws(() => mount(Show, host()), /一度提供されましたが、その提供は終わっています/);
  track(provideStore(counterStore, live(initial()), { bump() {}, add() {} }));   // 提供し直せる
});

test("store.from(LiveValue):get はメソッドとして呼ぶ(this を使う既存のオブジェクトでも動く)", () => {
  withApp();
  const model = {
    value: initial(),
    listeners: new Set<(v: CounterState) => void>(),
    get() { return this.value; },
    subscribe(l: (v: CounterState) => void) { this.listeners.add(l); return () => this.listeners.delete(l); },
  };
  track(createRoot(document.body, liveApp(model as never, { bump() {}, add() {} })));
  assert.equal(document.querySelector("#app output")?.textContent, "5");
});

test("store.from(LiveValue):状態の型やアクションの名前・引数が契約と合わなければ型エラー", () => {
  const state = live(initial());
  // @ts-expect-error 状態の型が契約と違う
  counterStore.from(live({ n: "x" }), { bump() {}, add() {} });
  // @ts-expect-error アクション add がない
  counterStore.from(state, { bump() {} });
  // @ts-expect-error add の引数は string
  counterStore.from(state, { bump() {}, add(_id: number) {} });
  counterStore.from(state, { bump() {}, add(_id: string) {} });
});

// ---- provideStore ----

test("provideStore:useStore するスタンザが値を束縛し、アクションで外の状態が変わる", () => {
  const state = live(initial());
  track(provideStore(counterStore, state, { bump: () => state.set({ ...state.get(), n: state.get().n + 1 }), add: () => {} }));
  const place = host();
  track(mount(Show, place));
  assert.equal(place.querySelector("output")?.textContent, "5");
  click(place.querySelector("button")!);
  assert.equal(state.get().n, 6);
  assert.equal(place.querySelector("output")?.textContent, "6");
});

test("provideStore:外の状態を変えて通知すると、束縛・派生・一覧が描き直される", () => {
  const state = live(initial());
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  const place = host();
  track(mount(Show, place));
  assert.deepEqual(texts(place, "li"), []);
  state.set({ n: 9, items: [{ id: "a", text: "A" }, { id: "b", text: "B" }] });
  assert.equal(place.querySelector("output")?.textContent, "9");
  assert.equal(place.querySelector("em")?.textContent, "n=9");
  assert.equal(place.querySelector("i")?.textContent, "2");
  assert.deepEqual(texts(place, "li"), ["A", "B"]);
});

test("provideStore:一覧の行は、キーが同じなら描き直しても同じ要素のまま並びが変わる", () => {
  const state = live<CounterState>({ n: 0, items: [{ id: "a", text: "A" }, { id: "b", text: "B" }] });
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  const place = host();
  track(mount(Show, place));
  const [a, b] = [...place.querySelectorAll("li")];
  state.set({ n: 0, items: [{ id: "b", text: "B" }, { id: "a", text: "A2" }] });
  const after = [...place.querySelectorAll("li")];
  assert.equal(after[0], b);
  assert.equal(after[1], a);
  assert.equal(a!.textContent, "A2");
});

test("provideStore:同じ値を再設定しても DOM は書き換えられない", async () => {
  const state = live(initial());
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  const place = host();
  track(mount(Show, place));
  const out = place.querySelector("output")!;
  const text = out.firstChild;
  let mutations = 0;
  const observer = new MutationObserver(list => { mutations += list.length; });
  observer.observe(place, { subtree: true, childList: true, characterData: true, attributes: true });
  state.set({ ...state.get() });
  await flush();
  observer.disconnect();
  assert.equal(mutations, 0);
  assert.equal(out.firstChild, text);
});

test("provideStore を同じストアに 2 回すると例外になり、先の提供は壊れない", () => {
  const state = live(initial());
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  assert.throws(() => provideStore(counterStore, live(initial()), { bump() {}, add() {} }), /ストア counter はもう提供されています.*provideStore/);
  const place = host();
  track(mount(Show, place));
  assert.equal(place.querySelector("output")?.textContent, "5");
});

test("provideStore の戻り値で提供をやめると、置き直す mount は例外になり、同じストアを提供し直せる", () => {
  const stop = provideStore(counterStore, live(initial()), { bump() {}, add() {} });
  stop();
  assert.throws(() => mount(Show, host()), /counter が提供されていません/);
  const state = live({ n: 42, items: [] });
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  const place = host();
  track(mount(Show, place));
  assert.equal(place.querySelector("output")?.textContent, "42");
});

test("provideStore の stop は何度呼んでも安全で、後から別の提供を巻き込まない", () => {
  const stop = provideStore(counterStore, live(initial()), { bump() {}, add() {} });
  stop();
  const state = live({ n: 3, items: [] });
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  stop();
  const place = host();
  track(mount(Show, place));
  assert.equal(place.querySelector("output")?.textContent, "3");
});

test("mount で useStore するストアが提供されていないと、置いた時点で例外になり、DOM は残らない", () => {
  const place = host();
  assert.throws(() => mount(Show, place), /ストア counter が提供されていません/);
  assert.equal(place.children.length, 0);
});

test("ボタンのアクションは、provideStore に渡した対応する関数だけを呼ぶ", () => {
  const calls: string[] = [];
  const state = live(initial());
  track(provideStore(counterStore, state, { bump: () => { calls.push("bump"); }, add: () => { calls.push("add"); } }));
  const place = host();
  track(mount(Show, place));
  click(place.querySelector("button")!);
  assert.deepEqual(calls, ["bump"]);
});

// ---- connect の use(store) ----

test("connect の use(store) は get / subscribe / actions を持ち、通知を受け、アクションを呼べる", () => {
  const state = live(initial());
  const calls: string[] = [];
  track(provideStore(counterStore, state, { bump: () => { calls.push("bump"); state.set({ ...state.get(), n: state.get().n + 1 }); }, add: (id: string) => { calls.push(`add:${id}`); } }));
  const seen: number[] = [];
  let api!: CounterApi;
  const Probe = stanza(({ useStore }) => {
    const c = useStore(counterStore);
    return {
      view: html(jsx("div", {})),
      connect: ({ use, signal }) => {
        const s = use(c);
        api = s;
        seen.push(s.get().n);
        s.subscribe(v => seen.push(v.n), { signal });
      },
    };
  });
  track(mount(Probe, host()));
  assert.equal(api.get().n, 5);
  api.actions.bump();
  api.actions.add("x");
  assert.deepEqual(calls, ["bump", "add:x"]);
  assert.deepEqual(seen, [5, 6]);
});

test("connect の use(store) の購読は、スタンザを止めた後は通知されない", () => {
  const state = live(initial());
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  const seen: number[] = [];
  const Probe = stanza(({ useStore }) => {
    const c = useStore(counterStore);
    return { view: html(jsx("div", {})), connect: ({ use, signal }) => { use(c).subscribe(v => seen.push(v.n), { signal }); } };
  });
  const m = mount(Probe, host());
  state.set({ n: 6, items: [] });
  m.stop();
  state.set({ n: 7, items: [] });
  assert.deepEqual(seen, [6]);
});

// ---- フォリオの stores ----

const Provider = (bodyChildren: () => ReturnType<typeof jsx>[], init: CounterState = initial()) => folio(({ useState }) => {
  const [state, actions] = useState(init, {
    bump: st => ({ ...st, n: st.n + 1 }),
    add: (st, id: string) => ({ ...st, items: [...st.items, { id: id + "+", text: id + "+" }] }),
  });
  return { view: html(jsx("body", { children: bodyChildren() })), stores: [counterStore.from(state, actions)] };
});

test("フォリオの stores:アクションで状態が変わり、useStore した全スタンザが描き直される", () => {
  withApp();
  const Other = stanza(({ useStore }) => {
    const c = useStore(counterStore);
    return { view: html(jsx("p", { children: c.bind.n })) };
  });
  const App = Provider(() => [jsx(Attach, { to: "#app", children: [jsx(Show, {}), jsx(Other, {})] })]);
  track(createRoot(document.body, App));
  const root = document.querySelector("#app")!;
  assert.equal(root.querySelector("output")?.textContent, "5");
  assert.equal(root.querySelector("p")?.textContent, "5");
  click(root.querySelector("button")!);
  assert.equal(root.querySelector("output")?.textContent, "6");
  assert.equal(root.querySelector("p")?.textContent, "6");
  assert.equal(root.querySelector("em")?.textContent, "n=6");
});

test("フォリオの stores:ストアのアクションに行の値を渡して呼ぶと、一覧が増える", () => {
  withApp();
  const Rows = stanza(({ useStore, useEach }) => {
    const c = useStore(counterStore);
    const rows = useEach(c, st => st.items, item => item.id);
    return { view: html(jsx("ul", { children: rows.map(row => jsx("li", { onClick: c.actions.add.with(row.bind.id), children: row.bind.text })) })) };
  });
  const App = Provider(() => [jsx(Attach, { to: "#app", children: [jsx(Show, {}), jsx(Rows, {})] })], { n: 0, items: [{ id: "a", text: "a" }] });
  track(createRoot(document.body, App));
  const root = document.querySelector("#app")!;
  assert.deepEqual(texts(root, "li"), ["a", "a"]);
  click(root.querySelectorAll("li")[1]!);
  assert.deepEqual(texts(root, "li"), ["a", "a+", "a", "a+"]);
});

test("フォリオの stores:props で子に渡したストアのアクションが、子のイベントから呼ばれる", () => {
  withApp();
  const Btn = stanza((_, props: PropsHandle<{ go: () => void }>) => ({ view: html(jsx("button", { "data-go": "", onClick: props.go })) }));
  const Middle = stanza(({ useStore }) => {
    const c = useStore(counterStore);
    return { view: html(jsx("div", { children: [jsx(Show, {}), jsx(Btn, { go: c.actions.bump })] })) };
  });
  const App = Provider(() => [jsx(Attach, { to: "#app", children: jsx(Middle, {}) })]);
  track(createRoot(document.body, App));
  click(document.querySelector("#app [data-go]")!);
  assert.equal(document.querySelector("#app output")?.textContent, "6");
});

test("フォリオの stores:ストアの値を束縛で props に渡し、子が useEach(props) で一覧にしても、createRoot で描ける", () => {
  withApp();
  const Rows = stanza(({ useEach }, props: PropsHandle<{ items: Item[]; title: string }>) => {
    const rows = useEach(props, p => p.items, item => item.id);
    return { view: html(jsx("ul", { "data-title": props.bind.title, children: rows.map(row => jsx("li", { children: row.bind.text })) })) };
  });
  const Middle = stanza(({ useStore }) => {
    const c = useStore(counterStore);
    return { view: html(jsx("div", { children: [jsx(Show, {}), jsx(Rows, { items: c.bind.items, title: "fixed" })] })) };
  });
  const App = Provider(() => [jsx(Attach, { to: "#app", children: jsx(Middle, {}) })], { n: 0, items: [{ id: "a", text: "A" }] });
  track(createRoot(document.body, App));
  const ul = document.querySelector("#app ul[data-title]")!;
  assert.equal(ul.getAttribute("data-title"), "fixed");
  assert.deepEqual(texts(ul, "li"), ["A"]);
});

test("フォリオの stores:提供中は provideStore で同じストアを提供できない", () => {
  withApp();
  track(createRoot(document.body, Provider(() => [jsx(Attach, { to: "#app", children: jsx(Show, {}) })])));
  assert.throws(() => provideStore(counterStore, live(initial()), { bump() {}, add() {} }), /ストア counter はもう提供されています.*フォリオ/);
});

test("フォリオを stop すると提供が外れ、mount は例外になる", () => {
  withApp();
  const root = track(createRoot(document.body, Provider(() => [jsx(Attach, { to: "#app", children: jsx(Show, {}) })])));
  root.stop();
  assert.throws(() => mount(Show, host()), /counter が提供されていません/);
});

test("フォリオを stop した後に、同じストアを provideStore で提供し直せる", () => {
  withApp();
  const root = track(createRoot(document.body, Provider(() => [jsx(Attach, { to: "#app", children: jsx(Show, {}) })])));
  root.stop();
  const state = live({ n: 77, items: [] });
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  const place = host();
  track(mount(Show, place));
  assert.equal(place.querySelector("output")?.textContent, "77");
});

test("フォリオを stop した後に、新しいフォリオが同じストアを提供し直せ、状態は新しい初期値になる", () => {
  withApp();
  const first = track(createRoot(document.body, Provider(() => [jsx(Attach, { to: "#app", children: jsx(Show, {}) })], { n: 1, items: [] })));
  click(document.querySelector("#app button")!);
  assert.equal(document.querySelector("#app output")?.textContent, "2");
  first.stop();
  withApp();
  track(createRoot(document.body, Provider(() => [jsx(Attach, { to: "#app", children: jsx(Show, {}) })], { n: 100, items: [] })));
  assert.equal(document.querySelector("#app output")?.textContent, "100");
});

/** subscribe の購読数を数えられる LiveValue */
const counted = <T,>(initialValue: T) => {
  const inner = live(initialValue);
  let subs = 0;
  return {
    ...inner,
    subs: () => subs,
    subscribe(listener: (v: T) => void, options?: { signal?: AbortSignal }) {
      subs++;
      let done = false;
      const off = inner.subscribe(listener, options);
      const release = () => { if (!done) { done = true; subs--; } off(); };
      options?.signal?.addEventListener("abort", release, { once: true });
      return release;
    },
  };
};

test("useStore したスタンザを止めると、ストアの購読が外れて購読数が mount 前に戻る", () => {
  const state = counted(initial());
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  const before = state.subs();
  const m = mount(Show, host());
  assert.ok(state.subs() > before);
  m.stop();
  assert.equal(state.subs(), before);
});

test("止めた useStore スタンザは、ストアの通知があっても描き直されない", () => {
  const state = live(initial());
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  const m = track(mount(Show, host()));
  assertDev();
  const total = () => Object.values(devStats().renders).reduce((a, b) => a + b, 0);
  const start = total();
  state.set({ n: 6, items: [] });
  assert.ok(total() > start);
  m.stop();
  const after = total();
  state.set({ n: 7, items: [] });
  assert.equal(total(), after);
});

test("ストアが変わっても、useStore していない親(フォリオ)の要素は書き換えられない", async () => {
  withApp();
  const App = Provider(() => [jsx("footer", { children: "static" }), jsx(Attach, { to: "#app", children: jsx(Show, {}) })]);
  track(createRoot(document.body, App));
  const footer = document.querySelector("footer")!;
  const text = footer.firstChild;
  let mutations = 0;
  const observer = new MutationObserver(list => { mutations += list.length; });
  observer.observe(footer, { subtree: true, childList: true, characterData: true, attributes: true });
  click(document.querySelector("#app button")!);
  await flush();
  observer.disconnect();
  assert.equal(document.querySelector("#app output")?.textContent, "6");
  assert.equal(mutations, 0);
  assert.equal(footer.firstChild, text);
});

test("ストアが変わっても、useStore していない兄弟のスタンザは描き直されない", async () => {
  const state = live(initial());
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  const Quiet = stanza(() => ({ view: html(jsx("div", { children: jsx("span", { children: "quiet" }) })) }));
  const a = host();
  const b = host();
  track(mount(Show, a));
  assertDev();
  const beforeQuiet = { ...devStats().renders };
  track(mount(Quiet, b));
  const quietIds = Object.keys(devStats().renders).filter(id => devStats().renders[id] !== beforeQuiet[id]);
  assert.equal(quietIds.length, 1);
  const quietId = quietIds[0]!;
  const quietRenders = devStats().renders[quietId];
  const showRenders = Object.values(devStats().renders).reduce((x, y) => x + y, 0) - quietRenders!;
  const span = b.querySelector("span")!;
  state.set({ n: 9, items: [] });
  await flush();
  assert.equal(a.querySelector("output")?.textContent, "9");
  const showAfter = Object.values(devStats().renders).reduce((x, y) => x + y, 0) - devStats().renders[quietId]!;
  assert.ok(showAfter > showRenders, "useStore している側は描き直される");
  assert.equal(devStats().renders[quietId], quietRenders);
  assert.equal(b.querySelector("span"), span);
});

test("provideStore:別々に mount した複数のスタンザが、同じ状態の通知で描き直される", () => {
  const state = live(initial());
  track(provideStore(counterStore, state, { bump() {}, add() {} }));
  const a = host();
  const b = host();
  track(mount(Show, a));
  track(mount(Show, b));
  state.set({ n: 8, items: [] });
  assert.equal(a.querySelector("output")?.textContent, "8");
  assert.equal(b.querySelector("output")?.textContent, "8");
});

test("フォリオがストアを提供している間に、mount で置いたスタンザも useStore できる", () => {
  withApp();
  track(createRoot(document.body, Provider(() => [jsx(Attach, { to: "#app", children: jsx(Show, {}) })])));
  const place = host();
  track(mount(Show, place));
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("output")?.textContent, "6");
  assert.equal(document.querySelector("#app output")?.textContent, "6");
});

test("useStore の束縛は、属性・present・not・with の引数でも、通知で描き直される", () => {
  const state = live<CounterState>({ n: 1, items: [] });
  const seen: string[] = [];
  track(provideStore(counterStore, state, { bump() {}, add: (id: string) => { seen.push(id); } }));
  const Multi = stanza(({ useStore, useDerive }) => {
    const c = useStore(counterStore);
    const d = useDerive(c, st => ({ id: String(st.n) }));
    return { view: html(jsx("div", { children: [
      jsx("p", { "data-attr": c.bind.n }),
      jsx("b", { present: c.bind.n.is(2), children: "two" }),
      jsx("u", { present: c.bind.n.is(2).not(), children: "not-two" }),
      jsx("button", { onClick: c.actions.add.with(d.bind.id), children: "go" }),
    ] })) };
  });
  const place = host();
  track(mount(Multi, place));
  assert.equal(place.querySelector("p")?.getAttribute("data-attr"), "1");
  assert.ok(!place.querySelector("b"));
  assert.ok(place.querySelector("u"));
  state.set({ n: 2, items: [] });
  assert.equal(place.querySelector("p")?.getAttribute("data-attr"), "2");
  assert.ok(place.querySelector("b"));
  assert.ok(!place.querySelector("u"));
  click(place.querySelector("button")!);
  assert.deepEqual(seen, ["2"]);
});

test("createRoot の検査は、フォリオが提供しなくても先に provideStore で提供されているストアなら通る(実装の現状を固定)", () => {
  withApp();
  track(provideStore(counterStore, live(initial()), { bump() {}, add() {} }));
  const root = track(createRoot(document.body, noStore()));
  assert.equal(document.querySelector("#app output")?.textContent, "5");
  root.stop();
});

test("フォリオ自身が useStore しても、自分の stores を読める", () => {
  withApp();
  const App = folio(({ useState, useStore }) => {
    const [state, actions] = useState(initial(), { bump: st => ({ ...st, n: st.n + 1 }), add: (st, _id: string) => st });
    const c = useStore(counterStore);
    return { view: html(jsx("body", { children: jsx("output", { "data-self": "", children: c.bind.n }) })), stores: [counterStore.from(state, actions)] };
  });
  track(createRoot(document.body, App));
  assert.equal(document.querySelector("[data-self]")?.textContent, "5");
});
