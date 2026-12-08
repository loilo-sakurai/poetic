// イベントの委譲と操作(onClick などの宣言したイベントが、どの操作にどんな引数で届くか)
import { click, fire, host, input, live, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Slot, createStore, html, stanza, type Props } from "./index.ts";
import { mount, provide } from "./testing/mount.ts";
import { jsx } from "./jsx-runtime.ts";

/** 押された回数を数えるボタン */
const Count = () => stanza(({ useState }) => {
  const [state, actions] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.hit })] })) };
});
const out = (root: ParentNode) => root.querySelector("output")!.textContent;

test("onClick:クリックでアクションが呼ばれ、押した回数だけ状態が進む", () => {
  const place = host();
  track(mount(Count(), place));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(out(place), "2");
});

test("操作の付いていない要素のクリックでは、何も呼ばれない", () => {
  const place = host();
  track(mount(Count(), place));
  click(place.querySelector("output")!);
  click(place.querySelector("div")!);
  assert.equal(out(place), "0");
});

test("子孫の要素で起きたイベントは、祖先の onClick に届く", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("section", { onClick: actions.hit, children: [
      jsx("output", { children: state.bind.n }),
      jsx("p", { children: jsx("span", { children: jsx("b", { children: "深い" }) }) }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("b")!);
  assert.equal(out(place), "1");
  click(place.querySelector("span")!);
  assert.equal(out(place), "2");
});

test("同じ種類のイベントが入れ子にあるときは、内側だけが呼ばれ、外側は呼ばれない", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ outer: 0, inner: 0 }, {
      hitOuter: st => ({ ...st, outer: st.outer + 1 }),
      hitInner: st => ({ ...st, inner: st.inner + 1 }),
    });
    return { view: html(jsx("div", { onClick: actions.hitOuter, children: [
      jsx("output", { "data-k": "outer", children: state.bind.outer }),
      jsx("output", { "data-k": "inner", children: state.bind.inner }),
      jsx("button", { onClick: actions.hitInner, children: jsx("i", { children: "x" }) }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const read = (k: string) => place.querySelector(`output[data-k=${k}]`)!.textContent;
  click(place.querySelector("i")!);
  assert.deepEqual([read("outer"), read("inner")], ["0", "1"]);
  // 内側の外(外側の div の上)なら外側が呼ばれる
  click(place.querySelector("output")!);
  assert.deepEqual([read("outer"), read("inner")], ["1", "1"]);
});

test(".with(束縛):引数はイベントの時点の値で渡る(描いたときの値ではない)", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ id: "a", seen: "" }, {
      pick: (st, id: string) => ({ ...st, seen: id }),
      rename: st => ({ ...st, id: "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.seen }),
      jsx("button", { "data-k": "pick", onClick: actions.pick.with(state.bind.id) }),
      jsx("button", { "data-k": "rename", onClick: actions.rename }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const press = (k: string) => click(place.querySelector(`button[data-k=${k}]`)!);
  press("pick");
  assert.equal(out(place), "a");
  press("rename");
  press("pick");
  assert.equal(out(place), "b");
});

test(".with({ 名前付き }):束縛と定数が混ざった引数が、イベントの時点の値で 1 つの値として渡る", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ id: "a", log: "" }, {
      open: (st, arg: { id: string; mode: string; count: number }) => ({ ...st, log: `${arg.id}/${arg.mode}/${arg.count}` }),
      rename: st => ({ ...st, id: "z" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("button", { "data-k": "open", onClick: actions.open.with({ id: state.bind.id, mode: "pin", count: 2 }) }),
      jsx("button", { "data-k": "rename", onClick: actions.rename }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button[data-k=open]")!);
  assert.equal(out(place), "a/pin/2");
  click(place.querySelector("button[data-k=rename]")!);
  click(place.querySelector("button[data-k=open]")!);
  assert.equal(out(place), "z/pin/2");
});

test(".with に派生の値(useDerive)を渡すと、イベントの時点の派生の値が届く", () => {
  const S = stanza(({ useState, useDerive }) => {
    const [state, actions] = useState({ n: 1, got: 0 }, {
      take: (st, v: number) => ({ ...st, got: v }),
      bump: st => ({ ...st, n: st.n + 1 }),
    });
    const view = useDerive(state, st => ({ double: st.n * 2 }));
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.got }),
      jsx("button", { "data-k": "take", onClick: actions.take.with(view.bind.double) }),
      jsx("button", { "data-k": "bump", onClick: actions.bump }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button[data-k=bump]")!);
  click(place.querySelector("button[data-k=bump]")!);
  click(place.querySelector("button[data-k=take]")!);
  assert.equal(out(place), "6");
});

test("泡立たないイベント(focus、blur)も、要素そのものと、その要素にだけ付けた操作で受けられる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ log: "" }, {
      on: st => ({ log: st.log + "f" }),
      off: st => ({ log: st.log + "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("input", { onFocus: actions.on, onBlur: actions.off }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("input")!;
  fire(el, "focus", { bubbles: false });
  fire(el, "blur", { bubbles: false });
  fire(el, "focus", { bubbles: false });
  assert.equal(out(place), "fbf");
});

test("操作のない要素の focus では何も呼ばれず、操作の付いた要素の focus だけが呼ばれる", () => {
  // 子孫の focus が祖先の onFocus に届くかは仕様にない(実装は届く)ので、ここでは固定しない
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("input", { "data-k": "a", onFocus: actions.hit }),
      jsx("input", { "data-k": "b" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  fire(place.querySelector("input[data-k=b]")!, "focus", { bubbles: false });
  assert.equal(out(place), "0");
  fire(place.querySelector("input[data-k=a]")!, "focus", { bubbles: false });
  assert.equal(out(place), "1");
});

test("click 以外の種類(input、change、keydown、submit、dblclick)も、それぞれの操作に届く", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ log: "" }, {
      i: st => ({ log: st.log + "i" }),
      c: st => ({ log: st.log + "c" }),
      k: st => ({ log: st.log + "k" }),
      s: st => ({ log: st.log + "s" }),
      d: st => ({ log: st.log + "d" }),
    });
    // form を根にしない(happy-dom の form は Proxy で、根の要素の同一性が合わず操作が届かない。実ブラウザの問題ではない)
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("form", { onSubmit: actions.s, children: [
        jsx("input", { onInput: actions.i, onChange: actions.c, onKeyDown: actions.k }),
        jsx("button", { onDblClick: actions.d }),
      ] }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("input")!;
  input(el, "x");
  fire(el, "change");
  fire(el, "keydown", { key: "Enter" });
  fire(place.querySelector("button")!, "dblclick");
  fire(place.querySelector("form")!, "submit");
  assert.equal(out(place), "ickds");
});

test("イベントの種類ごとに別の操作:keydown は click の操作を呼ばず、click は keydown の操作を呼ばない", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ c: 0, k: 0 }, {
      c: st => ({ ...st, c: st.c + 1 }),
      k: st => ({ ...st, k: st.k + 1 }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { "data-k": "c", children: state.bind.c }),
      jsx("output", { "data-k": "k", children: state.bind.k }),
      jsx("button", { onClick: actions.c, onKeyDown: actions.k }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const read = (k: string) => place.querySelector(`output[data-k=${k}]`)!.textContent;
  fire(place.querySelector("button")!, "keydown", { key: "a" });
  assert.deepEqual([read("c"), read("k")], ["0", "1"]);
  click(place.querySelector("button")!);
  assert.deepEqual([read("c"), read("k")], ["1", "1"]);
});

test("props で受け取った関数をイベントに書ける。mount の props の関数がそのまま呼ばれる", () => {
  const S = stanza((_, props: Props<{ select: () => void }>) => ({ view: html(jsx("button", { onClick: props.select })) }));
  const place = host();
  let called = 0;
  track(mount(S, place, { props: { select: () => { called++; } } }));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(called, 2);
});

test("props の関数に .with(props.bind.x) を書くと、イベントの時点の props の値が渡る", () => {
  const S = stanza((_, props: Props<{ path: string; select: (path: string) => void }>) => ({
    view: html(jsx("button", { onClick: props.select.with(props.bind.path) })),
  }));
  const place = host();
  const path = live("a/b");
  const seen: string[] = [];
  track(mount(S, place, { props: { path, select: (p: string) => { seen.push(p); } } }));
  click(place.querySelector("button")!);
  path.set("c");
  click(place.querySelector("button")!);
  assert.deepEqual(seen, ["a/b", "c"]);
});

test("ストアのアクション(useStore の actions)をイベントに書け、.with の引数も渡る", () => {
  const store = createStore<{ n: number }, { bump(): void; set(v: number): void }>("events-store");
  const S = stanza(({ useStore, useState }) => {
    const s = useStore(store);
    // .with に渡す束縛を作るためだけの局所の状態(アクションは持たない)
    const [local] = useState({ v: 7 }, {});
    return { view: html(jsx("div", { children: [
      jsx("output", { children: s.bind.n }),
      jsx("button", { "data-k": "bump", onClick: s.actions.bump }),
      jsx("button", { "data-k": "set", onClick: s.actions.set.with(local.bind.v) }),
    ] })) };
  });
  const state = live({ n: 0 });
  track(provide(store, state, {
    bump: () => state.set({ n: state.get().n + 1 }),
    set: (v: number) => state.set({ n: v }),
  }));
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button[data-k=bump]")!);
  click(place.querySelector("button[data-k=bump]")!);
  assert.equal(out(place), "2");
  click(place.querySelector("button[data-k=set]")!);
  assert.equal(out(place), "7");
});

test("入れ子のスタンザ:内側の要素のイベントは内側のインスタンスの操作に届き、外側の状態は変わらない", () => {
  const Inner = Count();
  const Outer = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { "data-k": "outer", onClick: actions.hit, children: [
      jsx("output", { "data-k": "outer", children: state.bind.n }),
      jsx(Inner, {}),
    ] })) };
  });
  const place = host();
  track(mount(Outer, place));
  const outer = place.querySelector("output[data-k=outer]")!;
  const inner = place.querySelector("div[data-k=outer] output:not([data-k])")!;
  click(place.querySelector("button")!);
  assert.equal(inner.textContent, "1");
  // 内側のボタンで探索が止まるので外側は呼ばれない。持ち主を誤ると外側の同名の hit が呼ばれて 1 になる
  assert.equal(outer.textContent, "0");
});

test("入れ子のスタンザ:内側の操作のない要素から泡立った外側の onClick は、外側のインスタンスで解決される", () => {
  const Inner = Count();
  const Outer = stanza(({ useState }) => {
    // 内側と同じ名前 hit を持つが、外側のインスタンスの状態を変える
    const [state, actions] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { onClick: actions.hit, children: [
      jsx("output", { "data-k": "outer", children: state.bind.n }),
      jsx(Inner, {}),
    ] })) };
  });
  const place = host();
  track(mount(Outer, place));
  const outer = place.querySelector("output[data-k=outer]")!;
  const inner = place.querySelector("output:not([data-k])")!;
  click(inner);   // 内側の output は操作がない。祖先の外側の div に届く
  assert.deepEqual([outer.textContent, inner.textContent], ["1", "0"]);
});

test(".with に is(…) / not() の束縛を渡すと、イベントの時点の比較の結果(真偽値)が届く", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ mode: "a", is: "", no: "" }, {
      take: (st, arg: { is: boolean; no: boolean }) => ({ ...st, is: String(arg.is), no: String(arg.no) }),
      flip: st => ({ ...st, mode: "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { "data-k": "is", children: state.bind.is }),
      jsx("output", { "data-k": "no", children: state.bind.no }),
      jsx("button", { "data-k": "take", onClick: actions.take.with({ is: state.bind.mode.is("a"), no: state.bind.mode.not() }) }),
      jsx("button", { "data-k": "flip", onClick: actions.flip }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const read = (k: string) => place.querySelector(`output[data-k=${k}]`)!.textContent;
  click(place.querySelector("button[data-k=take]")!);
  assert.deepEqual([read("is"), read("no")], ["true", "false"]);
  click(place.querySelector("button[data-k=flip]")!);
  click(place.querySelector("button[data-k=take]")!);
  assert.deepEqual([read("is"), read("no")], ["false", "false"]);
});

test(".with に actions.x.with(state.bind.mode.is(\"a\")) の単独の is(…) を渡すと、真偽値が届く", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ mode: "a", seen: "" }, {
      take: (st, v: boolean) => ({ ...st, seen: String(v) }),
      flip: st => ({ ...st, mode: "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.seen }),
      jsx("button", { "data-k": "take", onClick: actions.take.with(state.bind.mode.is("a")) }),
      jsx("button", { "data-k": "flip", onClick: actions.flip }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button[data-k=take]")!);
  assert.equal(out(place), "true");
  click(place.querySelector("button[data-k=flip]")!);
  click(place.querySelector("button[data-k=take]")!);
  assert.equal(out(place), "false");
});

test("同じスタンザを何か所に置いても、押したインスタンスだけが変わる", () => {
  const S = Count();
  const a = host();
  const b = host();
  track(mount(S, a));
  track(mount(S, b));
  click(b.querySelector("button")!);
  click(b.querySelector("button")!);
  click(a.querySelector("button")!);
  assert.deepEqual([out(a), out(b)], ["1", "2"]);
});

test("親が子に渡した操作(props の関数)は、子の要素のイベントで親のアクションが呼ばれる", () => {
  const Child = stanza((_, props: Props<{ go: () => void }>) => ({ view: html(jsx("button", { onClick: props.go })) }));
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx(Child, { go: actions.hit })] })) };
  });
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector("button")!);
  assert.equal(out(place), "1");
});

test("Slot の中身の要素のイベントは、置いた側のアクションに届く。枠自身の要素は枠のアクションに届く", () => {
  const Frame = stanza(({ useState }) => {
    const [state, actions] = useState({ toggles: 0 }, { toggle: st => ({ toggles: st.toggles + 1 }) });
    return { view: html(jsx("section", { children: [
      jsx("output", { "data-k": "frame", children: state.bind.toggles }),
      jsx("button", { "data-k": "frame", onClick: actions.toggle }),
      jsx(Slot, { class: "body" }),
    ] })) };
  });
  const Page = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: jsx(Frame, { children: [
      jsx("output", { "data-k": "page", children: state.bind.n }),
      jsx("button", { "data-k": "page", onClick: actions.hit }),
    ] }) })) };
  });
  const place = host();
  track(mount(Page, place));
  const read = (k: string) => place.querySelector(`output[data-k=${k}]`)!.textContent;
  click(place.querySelector("button[data-k=page]")!);
  click(place.querySelector("button[data-k=page]")!);
  assert.deepEqual([read("page"), read("frame")], ["2", "0"]);
  click(place.querySelector("button[data-k=frame]")!);
  assert.deepEqual([read("page"), read("frame")], ["2", "1"]);
});

test("stop したスタンザの要素では、もう操作は呼ばれない(外した要素を文書に戻しても同じ)", () => {
  let hits = 0;
  const S = stanza((_, props: Props<{ go: () => void }>) => ({ view: html(jsx("button", { onClick: props.go })) }));
  const place = host();
  const m = mount(S, place, { props: { go: () => { hits++; } } });
  const button = m.element;   // 根の要素がボタン
  click(button);
  assert.equal(hits, 1);
  m.stop();
  click(button);
  place.append(button);
  click(button);
  assert.equal(hits, 1);
});

test("stop しても、同じ定義を置いた別のインスタンスのイベントは動き続ける", () => {
  const S = Count();
  const a = host();
  const b = host();
  const ma = mount(S, a);
  track(mount(S, b));
  ma.stop();
  click(b.querySelector("button")!);
  assert.equal(out(b), "1");
});

test("同じ種類のリスナーは、何度 mount しても 1 回だけ働く(1 回のクリックで 1 回だけ呼ばれる)", () => {
  const S = Count();
  const places = [host(), host(), host()];
  for (const p of places) track(mount(S, p));
  // 別の定義を置いても、同じ click の委譲は増えない
  const Other = Count();
  const extra = host();
  track(mount(Other, extra));
  click(places[1]!.querySelector("button")!);
  click(extra.querySelector("button")!);
  assert.deepEqual([...places, extra].map(out), ["0", "1", "0", "1"]);
});

test("stop の後に同じ定義を置き直しても、新しいインスタンスで操作が 1 回だけ呼ばれる", () => {
  const S = Count();
  const first = mount(S, host());
  first.stop();
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(out(place), "1");
});

test("1 つの要素に複数の種類を付けても、1 つのイベントが呼ぶのは、その種類の操作だけ", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ log: "" }, {
      a: st => ({ log: st.log + "a" }),
      b: st => ({ log: st.log + "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("button", { onClick: actions.a, onFocus: actions.b }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("button")!;
  fire(el, "focus", { bubbles: false });
  click(el);
  fire(el, "focus", { bubbles: false });
  assert.equal(out(place), "bab");
});

test("1 つの操作の中で状態を 2 回変えても、イベントから戻った時点で DOM は最後の状態に揃っている(同期)", () => {
  const store = createStore<{ n: number }, { twice(): void }>("events-twice");
  const S = stanza(({ useStore }) => {
    const s = useStore(store);
    return { view: html(jsx("div", { children: [
      jsx("output", { children: s.bind.n }),
      jsx("button", { onClick: s.actions.twice }),
    ] })) };
  });
  const state = live({ n: 0 });
  track(provide(store, state, {
    twice: () => { state.set({ n: state.get().n + 1 }); state.set({ n: state.get().n + 1 }); },
  }));
  const place = host();
  track(mount(S, place));
  place.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  assert.equal(out(place), "2");
});

// listening はファイル内で溜まるので、他のテストが使わない種類(contextmenu)にしている
test("present の分岐の中にしか無い種類のイベントにも、委譲が付く(表示してから contextmenu すると届く)", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ open: false, n: 0 }, {
      show: st => ({ ...st, open: true }),
      dbl: st => ({ ...st, n: st.n + 1 }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("button", { "data-k": "show", onClick: actions.show }),
      jsx("p", { present: state.bind.open, children: jsx("button", { "data-k": "ctx", onContextMenu: actions.dbl }) }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button[data-k=show]")!);
  fire(place.querySelector("button[data-k=ctx]")!, "contextmenu");
  assert.equal(out(place), "1");
});

test("同じスタンザに useState が 2 つあり同じ名前のアクションを持っても、イベントはそれぞれの状態のアクションに届く", () => {
  const S = stanza(({ useState }) => {
    const [a, actA] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    const [b, actB] = useState({ n: 100 }, { hit: st => ({ n: st.n + 10 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { "data-k": "a", children: a.bind.n }),
      jsx("output", { "data-k": "b", children: b.bind.n }),
      jsx("button", { "data-k": "a", onClick: actA.hit }),
      jsx("button", { "data-k": "b", onClick: actB.hit }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const read = (k: string) => place.querySelector(`output[data-k=${k}]`)!.textContent;
  click(place.querySelector("button[data-k=a]")!);
  assert.deepEqual([read("a"), read("b")], ["1", "100"]);
  click(place.querySelector("button[data-k=b]")!);
  assert.deepEqual([read("a"), read("b")], ["1", "110"]);
});

/** run の間に委譲のリスナーで起きた例外(投げ直し、window の error、console.error)を、メッセージの文字列で集める */
function errorsWhile(run: () => void): string[] {
  const errors: unknown[] = [];
  const onError = (event: Event) => { errors.push((event as ErrorEvent).error ?? event); event.preventDefault(); };
  const original = console.error;
  console.error = (...args: unknown[]) => { errors.push(args[0]); };
  window.addEventListener("error", onError);
  try { run(); } catch (error) { errors.push(error); }
  finally { window.removeEventListener("error", onError); console.error = original; }
  return errors.map(e => e instanceof Error ? e.message : String(e));
}

test("onScroll を使っても、ページ本体のスクロール(target が document / window)で例外にならず、操作も呼ばれない", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("div", { "data-k": "pane", onScroll: actions.hit }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  assert.deepEqual(errorsWhile(() => fire(document, "scroll", { bubbles: false })), []);
  assert.deepEqual(errorsWhile(() => fire(window, "scroll", { bubbles: false })), []);
  assert.equal(out(place), "0");
  fire(place.querySelector("[data-k=pane]")!, "scroll", { bubbles: false });
  assert.equal(out(place), "1");
});

test("target が Text ノードの click は親の要素の操作を呼び、document の click は例外にならない", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("button", { onClick: actions.hit, children: "押す" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const text = place.querySelector("button")!.firstChild!;
  assert.equal(text.nodeType, Node.TEXT_NODE);
  assert.deepEqual(errorsWhile(() => click(text)), []);
  assert.equal(out(place), "1");
  assert.deepEqual(errorsWhile(() => fire(document, "click")), []);
  assert.equal(out(place), "1");
});

test("一覧の行のスタンザにしか無い種類のイベントにも、委譲が付く(行のスタンザの auxclick が届く)", () => {
  const Row = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { hit: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("li", { onAuxClick: actions.hit, children: state.bind.n })) };
  });
  const List = stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [{ id: "a" }] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(() => jsx(Row, {})) })) };
  });
  const place = host();
  track(mount(List, place));
  const li = place.querySelector("li")!;
  fire(li, "auxclick");
  assert.equal(li.textContent, "1");
});

test("名前が前方で重なる種類(focus と focusin)は取り違えない。focus は onFocus だけを、focusin は onFocusIn だけを呼ぶ", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ log: "" }, {
      inn: st => ({ log: st.log + "i" }),
      foc: st => ({ log: st.log + "f" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("input", { onFocusIn: actions.inn, onFocus: actions.foc }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("input")!;
  fire(el, "focus", { bubbles: false });
  fire(el, "focusin");
  assert.equal(out(place), "fi");
});
