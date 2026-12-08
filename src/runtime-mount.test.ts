// mount(Stanza, element, { props, signal }) の振る舞い(RULES.md 9 章)。testing/dom.ts を最初に import する
import { assertDev, captureErrors, click, devStats, flush, host, live, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore, folio, html, Island, stanza, type LiveValue, type Props } from "./index.ts";
import { mount } from "./testing/mount.ts";
import { jsx } from "./jsx-runtime.ts";

/** 状態を持つカウンタ。定義は 1 つで、何か所に置いてもよい */
const Counter = stanza(({ useState }) => {
  const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("div", { children: [
    jsx("output", { children: state.bind.n }),
    jsx("button", { onClick: actions.inc, children: "+1" }),
  ] })) };
});

/** devStats の ID を得る。ID の取り出し方(属性)をここ 1 か所に閉じ込める */
const stanzaId = (el: Element) => el.getAttribute("data-stanza")!;

const text = (el: ParentNode, selector = "output") => el.querySelector(selector)?.textContent;

/** LiveValue の購読の数と、渡された signal を記録する */
function spyLive<T>(initial: T) {
  const v = live(initial);
  const signals: (AbortSignal | undefined)[] = [];
  return {
    ...v,
    signals,
    get: v.get,
    subscribe(listener: (value: T) => void, options?: { signal?: AbortSignal }) {
      signals.push(options?.signal);
      return v.subscribe(listener, options);
    },
  };
}

// ---- 複数の置き場所 ----

test("同じスタンザを何か所にも置け、インスタンスごとに状態が独立する", () => {
  const a = host();
  const b = host();
  track(mount(Counter, a));
  track(mount(Counter, b));
  click(a.querySelector("button")!);
  click(a.querySelector("button")!);
  click(b.querySelector("button")!);
  assert.equal(text(a), "2");
  assert.equal(text(b), "1");
});

test("同じ置き場所に 2 回 mount すると、根の要素が 2 つ並び、互いに独立している", () => {
  const place = host();
  const m1 = track(mount(Counter, place));
  const m2 = track(mount(Counter, place));
  assert.equal(place.children.length, 2);
  assert.notEqual(m1.element, m2.element);
  click(m2.element.querySelector("button")!);
  assert.equal(text(m1.element), "0");
  assert.equal(text(m2.element), "1");
});

test("mount は置き場所の既存の子を残し、根の要素を末尾に足す", () => {
  const place = host();
  place.append(Object.assign(document.createElement("p"), { id: "static", textContent: "手書き" }));
  const m = track(mount(Counter, place));
  assert.equal(place.firstElementChild?.id, "static");
  assert.equal(place.lastElementChild, m.element);
  m.stop();
  assert.equal(place.children.length, 1);
  assert.equal(place.firstElementChild?.id, "static");
});

test("mount の戻り値の element は、置き場所の子として描かれた根の要素", () => {
  const place = host();
  const m = track(mount(Counter, place));
  assert.equal(m.element.parentElement, place);
  assert.equal(m.element.tagName, "DIV");
  assert.equal(text(m.element), "0");
});

test("止めた 1 つが外れても、同じ定義の別のインスタンスは動き続ける", () => {
  const a = host();
  const b = host();
  const m1 = mount(Counter, a);
  track(mount(Counter, b));
  m1.stop();
  assert.equal(a.children.length, 0);
  click(b.querySelector("button")!);
  assert.equal(text(b), "1");
});

// ---- props:固定値 ----

const Title = stanza((_, props: Props<{ text: string; count: number }>) => ({
  view: html(jsx("h1", { children: [jsx("b", { children: props.bind.text }), jsx("i", { children: props.bind.count })] })),
}));

test("props の固定値(定数)が束縛に描かれる", () => {
  const place = host();
  track(mount(Title, place, { props: { text: "目次", count: 3 } }));
  assert.equal(text(place, "b"), "目次");
  assert.equal(text(place, "i"), "3");
});

test("同じスタンザを違う props で置くと、それぞれの値で描かれる", () => {
  const a = host();
  const b = host();
  track(mount(Title, a, { props: { text: "A", count: 1 } }));
  track(mount(Title, b, { props: { text: "B", count: 2 } }));
  assert.equal(text(a, "b"), "A");
  assert.equal(text(b, "b"), "B");
  assert.equal(text(b, "i"), "2");
});

test("props の関数を子が呼べる(onClick に props の関数を書ける)", () => {
  const calls: unknown[][] = [];
  const Button = stanza((_, props: Props<{ go: (n: number) => void }>) => ({ view: html(jsx("button", { onClick: props.go, children: "go" })) }));
  const place = host();
  track(mount(Button, place, { props: { go: (...args) => { calls.push(args); } } }));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(calls.length, 2);
});

test("props の関数は、置き場所ごとに別の関数が呼ばれる", () => {
  const seen: string[] = [];
  const Button = stanza((_, props: Props<{ go: () => void }>) => ({ view: html(jsx("button", { onClick: props.go })) }));
  const a = host();
  const b = host();
  track(mount(Button, a, { props: { go: () => { seen.push("a"); } } }));
  track(mount(Button, b, { props: { go: () => { seen.push("b"); } } }));
  click(b.querySelector("button")!);
  click(a.querySelector("button")!);
  assert.deepEqual(seen, ["b", "a"]);
});

test("connect の use(props) で、置いたときの固定値を読める", () => {
  let read: unknown;
  const Probe = stanza(({ useRef }, props: Props<{ label: string }>) => {
    const p = useRef("p");
    return { view: html(jsx("p", { ref: p, children: props.bind.label })), connect: ({ use }) => { read = use(props).label; } };
  });
  track(mount(Probe, host(), { props: { label: "x" } }));
  assert.equal(read, "x");
});

// ---- props:LiveValue ----

test("props の LiveValue は、いまの値で描かれ、set の通知で描き直される", () => {
  const text$ = live("初め");
  const place = host();
  track(mount(Title, place, { props: { text: text$, count: 0 } }));
  assert.equal(text(place, "b"), "初め");
  text$.set("次");
  assert.equal(text(place, "b"), "次");
  text$.set("さらに");
  assert.equal(text(place, "b"), "さらに");
});

test("LiveValue と固定値を混ぜて渡せ、LiveValue の分だけが変わる", () => {
  const count = live(1);
  const place = host();
  track(mount(Title, place, { props: { text: "固定", count } }));
  count.set(2);
  assert.equal(text(place, "b"), "固定");
  assert.equal(text(place, "i"), "2");
});

test("複数の LiveValue は、それぞれの通知で描き直される", () => {
  const t = live("a");
  const c = live(1);
  const place = host();
  track(mount(Title, place, { props: { text: t, count: c } }));
  t.set("b");
  c.set(9);
  assert.equal(text(place, "b"), "b");
  assert.equal(text(place, "i"), "9");
});

test("同じ LiveValue を渡した 2 つのインスタンスは、どちらも描き直される", () => {
  const shared = live("共有");
  const a = host();
  const b = host();
  track(mount(Title, a, { props: { text: shared, count: 0 } }));
  track(mount(Title, b, { props: { text: shared, count: 0 } }));
  shared.set("更新");
  assert.equal(text(a, "b"), "更新");
  assert.equal(text(b, "b"), "更新");
});

test("LiveValue が set されると、そのインスタンスだけが描き直され、同じ定義の別のインスタンスは描き直されない", () => {
  const t = live("a");
  const a = host();
  const b = host();
  const ma = track(mount(Title, a, { props: { text: t, count: 0 } }));
  const mb = track(mount(Title, b, { props: { text: "固定", count: 0 } }));
  assertDev();
  const id = stanzaId(ma.element);
  assert.equal(stanzaId(mb.element), id);
  const before = devStats().renders[id] ?? 0;
  t.set("b");
  assert.equal(devStats().renders[id], before + 1);
  assert.equal(text(a, "b"), "b");
  assert.equal(text(b, "b"), "固定");
});

test("LiveValue の通知で描き直しても、自分の状態は保たれる", () => {
  const label = live("L1");
  const Both = stanza(({ useState }, props: Props<{ label: string }>) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [jsx("b", { children: props.bind.label }), jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.inc })] })) };
  });
  const place = host();
  track(mount(Both, place, { props: { label } }));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  label.set("L2");
  assert.equal(text(place, "b"), "L2");
  assert.equal(text(place), "2");
});

test("props から作る useDerive が、LiveValue の通知で変わる", () => {
  const n = live(2);
  const Double = stanza(({ useDerive }, props: Props<{ n: number }>) => {
    const view = useDerive(props, p => ({ twice: p.n * 2 }));
    return { view: html(jsx("output", { children: view.bind.twice })) };
  });
  const place = host();
  track(mount(Double, place, { props: { n } }));
  assert.equal(text(place), "4");
  n.set(5);
  assert.equal(text(place), "10");
});

test("props から作る useEach が、LiveValue の通知で行を増やす", () => {
  const rows = live([{ id: "a", t: "A" }]);
  const List = stanza(({ useEach }, props: Props<{ rows: { id: string; t: string }[] }>) => {
    const r = useEach(props, p => p.rows, row => row.id);
    return { view: html(jsx("ul", { children: r.map(row => jsx("li", { children: row.bind.t })) })) };
  });
  const place = host();
  track(mount(List, place, { props: { rows } }));
  assert.equal(place.querySelectorAll("li").length, 1);
  rows.set([{ id: "a", t: "A" }, { id: "b", t: "B" }]);
  assert.deepEqual([...place.querySelectorAll("li")].map(li => li.textContent), ["A", "B"]);
  rows.set([]);
  assert.equal(place.querySelectorAll("li").length, 0);
});

test("mount した親の props の LiveValue が、子のスタンザまで伝わって描き直される", () => {
  const Parent = stanza((_, props: Props<{ label: string }>) => ({
    view: html(jsx("section", { children: jsx(Title, { text: props.bind.label, count: 0 }) })),
  }));
  const label = live("親から");
  const place = host();
  track(mount(Parent, place, { props: { label } }));
  assert.equal(text(place, "b"), "親から");
  label.set("子へ");
  assert.equal(text(place, "b"), "子へ");
});

test("props の値が input の value に束縛され、入力前なら LiveValue で書き換わる", () => {
  const v = live("初期");
  const Field = stanza((_, props: Props<{ v: string }>) => ({ view: html(jsx("input", { value: props.bind.v })) }));
  const place = host();
  track(mount(Field, place, { props: { v } }));
  const el = place.querySelector("input")!;
  assert.equal(el.value, "初期");
  v.set("後");
  assert.equal(el.value, "後");
});

// ---- props の誤用 ----

test("props を受け取らないスタンザに props を渡すと、例外になる", () => {
  assert.throws(() => mount(Counter, host(), { props: { x: 1 } as never }), /props を受け取っていないので、props は渡せません/);
});

// props の検査が、根の要素を足した後にある(runtime.ts の mount)。失敗したら要素が残る
test("props を受け取らないスタンザに props を渡して失敗しても、足した要素は残らない", () => {
  const place = host();
  assert.throws(() => mount(Counter, place, { props: { x: 1 } as never }));
  assert.equal(place.children.length, 0);
});

test("props を受け取らないスタンザに空の props を渡すのは許される", () => {
  const place = host();
  track(mount(Counter, place, { props: {} as never }));
  assert.equal(place.children.length, 1);
});

test("フォリオを mount に渡すと例外になり、何も足されない", () => {
  const Page = folio(() => ({ view: html(jsx("body", {})) }));
  const place = host();
  assert.throws(() => mount(Page as never, place), /mount できるのはスタンザです/);
  assert.equal(place.children.length, 0);
});

test("スタンザでないもの(ただの関数)を mount に渡すと例外になる", () => {
  assert.throws(() => mount((() => null) as never, host()), /スタンザではありません/);
});

// ---- stop / signal ----

test("stop すると要素が外れる", () => {
  const place = host();
  const m = mount(Counter, place);
  m.stop();
  assert.equal(place.children.length, 0);
  assert.equal(m.element.isConnected, false);
});

test("stop は 2 回呼んでも安全で、置き場所の他の要素に影響しない", () => {
  const place = host();
  const other = track(mount(Counter, place));
  const m = mount(Counter, place);
  m.stop();
  m.stop();
  assert.deepEqual([...place.children], [other.element]);
});

test("stop した後は、LiveValue が変わっても何も描かれず、例外にもならない", () => {
  const t = live("a");
  const place = host();
  const m = mount(Title, place, { props: { text: t, count: 0 } });
  const el = m.element;
  m.stop();
  t.set("b");
  assert.equal(text(el, "b"), "a");
  assert.equal(place.children.length, 0);
});

test("stop すると、LiveValue の subscribe に渡した signal が中断される", () => {
  const t = spyLive("a");
  const m = mount(Title, host(), { props: { text: t, count: 0 } });
  assert.equal(t.signals.length, 1);
  assert.ok(t.signals[0]);
  assert.equal(t.signals[0].aborted, false);
  m.stop();
  assert.equal(t.signals[0].aborted, true);
});

test("LiveValue ごとに購読が 1 つで、stop で全部の signal が中断される", () => {
  const t = spyLive("a");
  const c = spyLive(1);
  const m = mount(Title, host(), { props: { text: t, count: c } });
  assert.equal(t.signals.length, 1);
  assert.equal(c.signals.length, 1);
  m.stop();
  assert.ok([...t.signals, ...c.signals].every(s => s?.aborted));
});

test("stop すると、LiveValue の購読が解除される(live の購読者が残らない)", () => {
  // subscribe に渡された signal で解除する LiveValue を作り、解除の後は通知が届かないことを見る
  const listeners = new Set<(value: string) => void>();
  const v: LiveValue<string> = {
    get: () => "x",
    subscribe(listener: (value: string) => void, options?: { signal?: AbortSignal }) {
      listeners.add(listener);
      options?.signal?.addEventListener("abort", () => listeners.delete(listener), { once: true });
      return () => listeners.delete(listener);
    },
  };
  const m = mount(Title, host(), { props: { text: v, count: 0 } });
  assert.equal(listeners.size, 1);
  m.stop();
  assert.equal(listeners.size, 0);
});

test("options.signal を中断すると、要素が外れ、LiveValue の購読が解除される", () => {
  const ac = new AbortController();
  const t = spyLive("a");
  const place = host();
  track(mount(Title, place, { props: { text: t, count: 0 }, signal: ac.signal }));
  assert.equal(place.children.length, 1);
  ac.abort();
  assert.equal(place.children.length, 0);
  assert.equal(t.signals[0]?.aborted, true);
});

test("中断済みの signal で mount すると、置き場所に残らない", () => {
  const ac = new AbortController();
  ac.abort();
  const place = host();
  const m = mount(Counter, place, { signal: ac.signal });
  assert.equal(place.children.length, 0);
  assert.equal(m.element.isConnected, false);
});

test("options.signal の中断は、同じ定義の別のインスタンスに影響しない", () => {
  const ac = new AbortController();
  const a = host();
  const b = host();
  track(mount(Counter, a, { signal: ac.signal }));
  track(mount(Counter, b));
  ac.abort();
  assert.equal(a.children.length, 0);
  click(b.querySelector("button")!);
  assert.equal(text(b), "1");
});

test("止めた後は、根の要素を置き直してイベントを送っても、状態も DOM も変わらない", () => {
  const place = host();
  const m = mount(Counter, place);
  m.stop();
  place.append(m.element);   // 文書に戻して、委譲のリスナーにイベントが届く状態にする
  click(m.element.querySelector("button")!);
  assert.equal(text(m.element), "0");
});

test("止めた置き場所に、同じスタンザをもう一度 mount できる", () => {
  const place = host();
  const m1 = mount(Counter, place);
  click(m1.element.querySelector("button")!);
  m1.stop();
  const m2 = track(mount(Counter, place));
  assert.equal(text(m2.element), "0");
  assert.equal(place.children.length, 1);
});

test("stop すると connect に渡した signal が中断され、片付けを書ける", () => {
  const log: string[] = [];
  const Probe = stanza(({ useRef }) => {
    const p = useRef("p");
    return { view: html(jsx("p", { ref: p })), connect: ({ signal }) => { log.push("connect"); signal.addEventListener("abort", () => log.push("abort")); } };
  });
  const m = mount(Probe, host());
  assert.deepEqual(log, ["connect"]);
  m.stop();
  assert.deepEqual(log, ["connect", "abort"]);
});

// ---- 起動の失敗 ----

const needStore = createStore<{ n: number }, { go(): void }>("mount-test-missing");
const NeedsStore = stanza(({ useStore }) => {
  const s = useStore(needStore);
  return { view: html(jsx("output", { children: s.bind.n })) };
});

test("ストアが提供されていないスタンザを mount すると、例外が投げ直され、足した要素が外れる", () => {
  const place = host();
  assert.throws(() => mount(NeedsStore, place), /提供されていません/);
  assert.equal(place.children.length, 0);
});

test("connect が例外を投げると、mount は投げ直し、要素が外れ、signal が中断される", () => {
  let aborted = false;
  const Bad = stanza(({ useRef }) => {
    const p = useRef("p");
    return { view: html(jsx("p", { ref: p })), connect: ({ signal }) => { signal.addEventListener("abort", () => { aborted = true; }); throw new Error("起動失敗"); } };
  });
  const place = host();
  assert.throws(() => mount(Bad, place), /起動失敗/);
  assert.equal(place.children.length, 0);
  assert.equal(aborted, true);
});

test("起動に失敗した mount の LiveValue の購読は解除される", () => {
  const t = spyLive("a");
  const Bad = stanza(({ useRef }, props: Props<{ text: string }>) => {
    const p = useRef("p");
    return { view: html(jsx("p", { ref: p, children: props.bind.text })), connect: () => { throw new Error("起動失敗"); } };
  });
  assert.throws(() => mount(Bad, host(), { props: { text: t } }), /起動失敗/);
  assert.equal(t.signals[0]?.aborted, true);
});

test("起動に失敗した後でも、同じ置き場所に別の mount ができる", () => {
  const place = host();
  assert.throws(() => mount(NeedsStore, place), /提供されていません/);
  const m = track(mount(Counter, place));
  assert.equal(place.children.length, 1);
  assert.equal(text(m.element), "0");
});

// ---- 島の中への mount (W8 の回帰) ----

/** 島 (<div data-island>) を持つスタンザの、島の要素を取り出す */
const withIsland = () => {
  let island: Element | undefined;
  const Host = stanza(({ useRef }) => {
    const body = useRef(Island);
    // IslandElement は HTMLElement から一部のメソッドを除いた型で Element に直接は代入できないため、二重に型を変える
    return { view: html(jsx("div", { children: jsx(Island, { ref: body }) })), connect: ({ use }) => { island = use(body) as unknown as Element; } };
  });
  const place = host();
  const m = track(mount(Host, place));
  return { island: island!, place, hostMounted: m };
};

test("島の中の要素に mount したスタンザは、束縛とイベントが動く", () => {
  const { island } = withIsland();
  const m = track(mount(Counter, island));
  assert.equal(m.element.parentElement, island);
  assert.equal(text(m.element), "0");
  click(m.element.querySelector("button")!);
  click(m.element.querySelector("button")!);
  assert.equal(text(m.element), "2");
});

test("島の中に mount した複数のスタンザは、独立して動く", () => {
  const { island } = withIsland();
  const m1 = track(mount(Counter, island));
  const m2 = track(mount(Counter, island));
  click(m2.element.querySelector("button")!);
  assert.equal(text(m1.element), "0");
  assert.equal(text(m2.element), "1");
});

test("島の中に mount したスタンザの一覧が動く(追加・並べ替え・削除)", () => {
  const ListView = stanza(({ useEach, useState }) => {
    const [state, actions] = useState({ items: [{ id: "a" }, { id: "b" }] }, { rev: st => ({ items: [...st.items].reverse() }), add: st => ({ items: [...st.items, { id: "c" }] }), clear: () => ({ items: [] as { id: string }[] }) });
    const rows = useEach(state, st => st.items, item => item.id);
    return { view: html(jsx("div", { children: [
      jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.id })) }),
      jsx("button", { class: "rev", onClick: actions.rev }),
      jsx("button", { class: "add", onClick: actions.add }),
      jsx("button", { class: "clear", onClick: actions.clear }),
    ] })) };
  });
  const { island } = withIsland();
  const m = track(mount(ListView, island));
  const items = () => [...m.element.querySelectorAll("li")].map(li => li.textContent);
  assert.deepEqual(items(), ["a", "b"]);
  click(m.element.querySelector(".rev")!);
  assert.deepEqual(items(), ["b", "a"]);
  click(m.element.querySelector(".add")!);
  assert.deepEqual(items(), ["b", "a", "c"]);
  click(m.element.querySelector(".clear")!);
  assert.deepEqual(items(), []);
});

test("島の中に mount したスタンザに props の LiveValue を渡すと、描き直される", () => {
  const { island } = withIsland();
  const t = live("島");
  const m = track(mount(Title, island, { props: { text: t, count: 1 } }));
  assert.equal(text(m.element, "b"), "島");
  t.set("島 2");
  assert.equal(text(m.element, "b"), "島 2");
});

test("島の中の mount を止めると、島の要素は残り、中の根だけが外れる", () => {
  const { island, place } = withIsland();
  const m = mount(Counter, island);
  m.stop();
  assert.equal(island.children.length, 0);
  assert.equal(island.isConnected, true);
  assert.equal(place.querySelector("[data-island]"), island);
});

test("島の中に mount したスタンザの操作が、島の外のスタンザの状態を巻き込まない", () => {
  const { island, place } = withIsland();
  const outside = track(mount(Counter, place));
  const inside = track(mount(Counter, island));
  click(inside.element.querySelector("button")!);
  assert.equal(text(inside.element), "1");
  assert.equal(text(outside.element), "0");
});

// 島を持つスタンザを止めたとき、島の中に mount した内側を止めるかは仕様が決まっていないので、テストにしない

test("置き場所の要素や兄弟に外から書き込んでも、開発時の見張りは何も言わない", async () => {
  const place = host();
  const sibling = document.createElement("p");
  place.append(sibling);
  const errors = captureErrors();
  const m = track(mount(Counter, place));
  assertDev();
  place.setAttribute("data-legacy", "1");
  sibling.textContent = "既存のコードが書いた";
  sibling.setAttribute("data-legacy", "1");
  await flush();
  assert.equal(errors.calls.length, 0);
  assert.equal(devStats().violations[stanzaId(m.element)] ?? 0, 0);
});

test("mount した根の中への外からの書き込みは、開発時の見張りが検出する", async () => {
  const place = host();
  const errors = captureErrors();
  const m = track(mount(Counter, place));
  assertDev();
  m.element.setAttribute("data-rogue", "1");
  await flush();
  assert.equal(errors.calls.length, 1);
  assert.equal(devStats().violations[stanzaId(m.element)], 1);
});

test("島の中に mount したスタンザを操作しても、開発時の見張りは誤検知しない", async () => {
  const { island } = withIsland();
  const errors = captureErrors();
  const m = track(mount(Counter, island));
  assertDev();
  click(m.element.querySelector("button")!);
  click(m.element.querySelector("button")!);
  await flush();
  assert.equal(text(m.element), "2");
  assert.equal(errors.calls.length, 0);
  assert.equal(devStats().violations[stanzaId(m.element)] ?? 0, 0);
});

test("島の中に mount したスタンザの中への外からの書き込みは、開発時の見張りが検出する", async () => {
  const { island } = withIsland();
  const Rogue = stanza(({ useRef }) => {
    const p = useRef("p");
    return { view: html(jsx("p", { ref: p, children: "x" })), connect: ({ use, unsafeElement }) => { unsafeElement(use(p)).setAttribute("data-rogue", "1"); } };
  });
  const errors = captureErrors();
  const m = track(mount(Rogue, island));
  assertDev();
  await flush();
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-rogue/);
  assert.equal(devStats().violations[stanzaId(m.element)], 1);
});

test("定義関数が例外を投げるスタンザは、何度 mount しても同じ例外になる(未完成の定義で置かれない)", () => {
  const Bad = stanza(() => { throw new Error("壊れた定義"); });
  const place = host();
  assert.throws(() => mount(Bad, place), /壊れた定義/);
  assert.throws(() => mount(Bad, place), /壊れた定義/);
  assert.equal(place.children.length, 0);
  // 壊れた定義の後でも、ほかのスタンザは置ける
  const Ok = stanza(() => ({ view: html(jsx("p", { class: "ok", children: "ok" })) }));
  track(mount(Ok, place));
  assert.equal(place.querySelector(".ok")!.textContent, "ok");
});
