// 一覧(useEach / rows.map)とキーのテスト。RULES.md 5 章「一覧」と 8 章「子の寿命と条件付きの配置」が対象。
// testing/dom.ts を最初に import する(DOM と DEV を用意する)
import { assertDev, captureErrors, click, devStats, flush, host, live, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { type StanzaComponent, Attach, Slot, createStore, folio, html, stanza, type Props } from "./index.ts";
import { createRoot, mount, provide } from "./testing/mount.ts";
import { jsx } from "./jsx-runtime.ts";
import type { ElementHandle, PlacementProps, PropsHandle } from "./define.ts";

interface Item { id: string; label: string; done: boolean }
const item = (id: string, label = id.toUpperCase(), done = false): Item => ({ id, label, done });

/** 要素の行の一覧。items を setItems で差し替える(connect で取り出す) */
function elementList(initial: Item[]) {
  const control: { set(items: Item[]): void } = { set: () => { throw new Error("まだ描かれていません"); } };
  const List = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: initial }, { set: (_st, items: Item[]) => ({ items }) });
    const rows = useEach(state, st => st.items, i => i.id);
    return {
      view: html(jsx("ul", {
        children: rows.map(row => jsx("li", {
          "data-done": row.bind.done,
          children: jsx("span", { children: row.bind.label }),
        })),
      })),
      connect: ({ use }) => { const live = use(actions); control.set = items => live.set(items); },
    };
  });
  return { List, control };
}

const lis = (root: ParentNode) => [...root.querySelectorAll("li")];
const texts = (root: ParentNode) => lis(root).map(li => li.textContent);

// ---- createRoot(useStore する mount より前に置く。ファイル末尾の注記を参照) ----

test("createRoot でも、初期の行が描かれ、項目の変化に追従する", () => {
  const { List, control } = elementList([item("a"), item("b")]);
  const App = folio(() => ({ view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(List, {}) }) })) }));
  document.body.replaceChildren(Object.assign(document.createElement("div"), { id: "app" }));
  track(createRoot(App, document.body));
  assert.deepEqual(texts(document), ["A", "B"]);
  const [a] = lis(document);
  control.set([item("c"), item("a", "A2")]);
  assert.deepEqual(texts(document), ["C", "A2"]);
  assert.equal(lis(document)[1], a);
});

test("createRoot でも、キーが空文字の行は初期の行がそのまま使い回され、重ねて置かれない", () => {
  const { List, control } = elementList([item(""), item("b")]);
  const App = folio(() => ({ view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(List, {}) }) })) }));
  document.body.replaceChildren(Object.assign(document.createElement("div"), { id: "app" }));
  track(createRoot(App, document.body));
  assert.deepEqual(lis(document).map(li => li.getAttribute("data-key")), ["", "b"]);
  const [empty] = lis(document);
  control.set([item("b"), item("", "E2")]);
  assert.deepEqual(texts(document), ["B", "E2"]);
  assert.equal(lis(document)[1], empty);
});

test("createRoot でも、present で出し入れする要素の中の一覧(file-tree の形)が、開いた後の変化に追従する", () => {
  const files = (names: string[]) => names.map(n => leaf(n, [], "/src"));
  const { Tree, control } = treeApp([leaf("src", files(["a", "b"]))]);
  const App = folio(() => ({ view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Tree, {}) }) })) }));
  document.body.replaceChildren(Object.assign(document.createElement("div"), { id: "app" }));
  track(createRoot(App, document.body));
  const src = document.querySelector("#app > ul > li")!;
  assert.equal(src.querySelector("ul"), null);
  toggle(src);
  const [a, b] = childRows(src);
  assert.deepEqual(childRows(src).map(nameOf), ["a", "b"]);
  control.set([leaf("src", files(["b", "c", "a"]))]);
  const after = childRows(src);
  assert.deepEqual(after.map(nameOf), ["b", "c", "a"]);
  assert.equal(after[0], b);
  assert.equal(after[2], a);
  toggle(src);
  assert.equal(src.querySelector("ul"), null);
});

/** present の付いた要素の中の行(要素の行 + present={row.bind.x}) */
function presentRows(initial: Array<{ id: string; open: boolean }>) {
  const control: { set(items: Array<{ id: string; open: boolean }>): void } = { set: () => { throw new Error("まだ描かれていません"); } };
  const List = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: initial }, { set: (_st, items: Array<{ id: string; open: boolean }>) => ({ items }) });
    const rows = useEach(state, st => st.items, i => i.id);
    return {
      view: html(jsx("ul", {
        children: rows.map(row => jsx("li", {
          children: jsx("p", { present: row.bind.open, children: jsx("b", { children: row.bind.id }) }),
        })),
      })),
      connect: ({ use }) => { const live = use(actions); control.set = items => live.set(items); },
    };
  });
  return { List, control };
}

const shown = (root: ParentNode) => [...root.querySelectorAll("li")].map(li => li.querySelector("b")?.textContent ?? "-");

for (const via of ["mount", "createRoot"] as const) {
  const place = (List: ReturnType<typeof presentRows>["List"]): ParentNode => {
    if (via === "mount") return track(mount(List, host())).element;
    const App = folio(() => ({ view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(List, {}) }) })) }));
    document.body.replaceChildren(Object.assign(document.createElement("div"), { id: "app" }));
    track(createRoot(App, document.body));
    return document.querySelector("#app")!;
  };

  test(`行の中の present={row.bind.x} が、最初の描画で反映される(${via})`, () => {
    const { List } = presentRows([{ id: "a", open: true }, { id: "b", open: false }, { id: "c", open: true }]);
    assert.deepEqual(shown(place(List)), ["a", "-", "c"]);
  });

  test(`行の中の present={row.bind.x} が、値の変化と同じ描画のうちに反映される(${via})`, () => {
    const { List, control } = presentRows([{ id: "a", open: false }, { id: "b", open: true }]);
    const root = place(List);
    control.set([{ id: "a", open: true }, { id: "b", open: false }]);
    // flush を挟まず、操作から戻った時点で揃っている
    assert.deepEqual(shown(root), ["a", "-"]);
  });

  test(`新しく加わった行の present={row.bind.x} が、その描画のうちに反映される(${via})`, () => {
    const { List, control } = presentRows([{ id: "a", open: true }]);
    const root = place(List);
    control.set([{ id: "a", open: true }, { id: "b", open: true }, { id: "c", open: false }]);
    assert.deepEqual(shown(root), ["a", "b", "-"]);
  });

  test(`present で出し入れしても、行の要素は使い回される(${via})`, () => {
    const { List, control } = presentRows([{ id: "a", open: true }, { id: "b", open: true }]);
    const root = place(List);
    const before = lis(root);
    control.set([{ id: "b", open: false }, { id: "a", open: true }]);
    assert.deepEqual(lis(root), [before[1], before[0]]);
    assert.deepEqual(shown(root), ["-", "a"]);
  });

  test(`なくなった行の present の中身は、DOM に残らない(${via})`, () => {
    const { List, control } = presentRows([{ id: "a", open: true }, { id: "b", open: true }]);
    const root = place(List);
    control.set([{ id: "b", open: true }]);
    assert.equal(root.querySelectorAll("li").length, 1);
    assert.deepEqual([...root.querySelectorAll("b")].map(b => b.textContent), ["b"]);
  });
}

// ---- 要素の行 ----

test("初期の行が、項目の順に描かれ、束縛が入る", () => {
  const { List } = elementList([item("a", "ア", true), item("b", "イ")]);
  const m = track(mount(List, host()));
  assert.deepEqual(texts(m.element), ["ア", "イ"]);
  assert.deepEqual(lis(m.element).map(li => li.getAttribute("data-done")), ["true", "false"]);
});

test("空の一覧では行がなく、後から項目を足すと行ができる", () => {
  const { List, control } = elementList([]);
  const m = track(mount(List, host()));
  assert.equal(lis(m.element).length, 0);
  control.set([item("a")]);
  assert.deepEqual(texts(m.element), ["A"]);
  control.set([]);
  assert.equal(lis(m.element).length, 0);
});

test("項目を末尾に足すと、既存の行は同じ要素のまま、新しい行だけ増える", () => {
  const { List, control } = elementList([item("a"), item("b")]);
  const m = track(mount(List, host()));
  const [a, b] = lis(m.element);
  control.set([item("a"), item("b"), item("c")]);
  const after = lis(m.element);
  assert.equal(after.length, 3);
  assert.equal(after[0], a);
  assert.equal(after[1], b);
  assert.equal(after[2]!.textContent, "C");
});

test("項目を先頭や途中に足しても、DOM の順序が項目の順序に一致する", () => {
  const { List, control } = elementList([item("b")]);
  const m = track(mount(List, host()));
  const b = lis(m.element)[0];
  control.set([item("a"), item("b"), item("c")]);
  assert.deepEqual(texts(m.element), ["A", "B", "C"]);
  assert.equal(lis(m.element)[1], b);
  control.set([item("a"), item("x"), item("b"), item("c")]);
  assert.deepEqual(texts(m.element), ["A", "X", "B", "C"]);
  assert.equal(lis(m.element)[2], b);
});

test("項目を削除すると、そのキーの行だけが外れ、残りは同じ要素のまま", () => {
  const { List, control } = elementList([item("a"), item("b"), item("c")]);
  const m = track(mount(List, host()));
  const [a, b, c] = lis(m.element);
  control.set([item("a"), item("c")]);
  assert.deepEqual(lis(m.element), [a, c]);
  assert.equal(b!.isConnected, false);
});

test("並べ替えると、同じキーの行は同じ要素のまま動く", () => {
  const { List, control } = elementList([item("a"), item("b"), item("c")]);
  const m = track(mount(List, host()));
  const [a, b, c] = lis(m.element);
  control.set([item("c"), item("a"), item("b")]);
  assert.deepEqual(lis(m.element), [c, a, b]);
  control.set([item("b"), item("c"), item("a")]);
  assert.deepEqual(lis(m.element), [b, c, a]);
  control.set([item("a"), item("b"), item("c")]);
  assert.deepEqual(lis(m.element), [a, b, c]);
});

test("追加・削除・並べ替えが同時に起きても、順序と同一性が揃う", () => {
  const { List, control } = elementList([item("a"), item("b"), item("c"), item("d")]);
  const m = track(mount(List, host()));
  const [a, b, c, d] = lis(m.element);
  control.set([item("d"), item("e"), item("b"), item("f"), item("a")]);
  const after = lis(m.element);
  assert.deepEqual(texts(m.element), ["D", "E", "B", "F", "A"]);
  assert.equal(after[0], d);
  assert.equal(after[2], b);
  assert.equal(after[4], a);
  assert.equal(c!.isConnected, false);
});

test("外した行のキーを後から戻すと、新しい要素ができる", () => {
  const { List, control } = elementList([item("a"), item("b")]);
  const m = track(mount(List, host()));
  const b = lis(m.element)[1];
  control.set([item("a")]);
  control.set([item("a"), item("b")]);
  assert.notEqual(lis(m.element)[1], b);
  assert.equal(lis(m.element)[1]!.textContent, "B");
});

test("同じ値の再設定で、行の要素は変わらない", () => {
  const { List, control } = elementList([item("a"), item("b")]);
  const m = track(mount(List, host()));
  const before = lis(m.element);
  control.set([item("a"), item("b")]);
  assert.deepEqual(lis(m.element), before);
  assert.deepEqual(texts(m.element), ["A", "B"]);
});

test("行の中の束縛(row.bind.x)が、項目の変化で更新される", () => {
  const { List, control } = elementList([item("a", "ア"), item("b", "イ")]);
  const m = track(mount(List, host()));
  const [a, b] = lis(m.element);
  control.set([item("a", "ア2", true), item("b", "イ")]);
  assert.equal(a!.textContent, "ア2");
  assert.equal(a!.getAttribute("data-done"), "true");
  assert.equal(b!.textContent, "イ");
  assert.equal(b!.getAttribute("data-done"), "false");
});

test("並べ替えと同時に値が変わっても、束縛は正しい行に入る", () => {
  const { List, control } = elementList([item("a", "ア"), item("b", "イ")]);
  const m = track(mount(List, host()));
  const [a, b] = lis(m.element);
  control.set([item("b", "イ2"), item("a", "ア2")]);
  assert.deepEqual(lis(m.element), [b, a]);
  assert.deepEqual(texts(m.element), ["イ2", "ア2"]);
});

test("行の中の入力欄の値は、並べ替えても保たれる", () => {
  const control = { set: (_ids: string[]) => {} };
  const Fields = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: [item("a"), item("b")] }, { set: (_st, items: Item[]) => ({ items }) });
    const rows = useEach(state, st => st.items, i => i.id);
    return {
      view: html(jsx("div", { children: rows.map(row => jsx("label", { children: jsx("input", { name: row.bind.id }) })) })),
      connect: ({ use }) => { const live = use(actions); control.set = ids => live.set(ids.map(id => item(id))); },
    };
  });
  const m = track(mount(Fields, host()));
  const inputs = [...m.element.querySelectorAll("input")];
  inputs[0]!.value = "typed-a";
  inputs[1]!.value = "typed-b";
  control.set(["b", "a"]);
  const after = [...m.element.querySelectorAll("input")];
  assert.deepEqual(after, [inputs[1], inputs[0]]);
  assert.deepEqual(after.map(i => i.value), ["typed-b", "typed-a"]);
});

test("キーが重複すると、描くときに例外になる", () => {
  const { List } = elementList([item("a"), item("a")]);
  assert.throws(() => mount(List, host()), /一覧のキー a が重複しています/);
});

test("更新で重複したキーが入ると、例外になる", () => {
  const { List, control } = elementList([item("a")]);
  track(mount(List, host()));
  assert.throws(() => control.set([item("a"), item("b"), item("b")]), /一覧のキー b が重複しています/);
});

// ---- 行がスタンザ ----

interface RowCalls { picked: string[]; started: Record<string, number>; aborted: string[]; incs: Record<string, () => void> }

/** 行がスタンザの一覧。行は自前の状態(n)を持ち、props の label と id を受ける */
function stanzaList(initial: Item[]) {
  const calls: RowCalls = { picked: [], started: {}, aborted: [], incs: {} };
  const control: { set(items: Item[]): void } = { set: () => { throw new Error("まだ描かれていません"); } };
  const Row = stanza(({ useState }, props: Props<{ id: string; label: string; pick: (id: string) => void }>) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("li", {
        children: [
          jsx("b", { children: props.bind.label }),
          jsx("output", { children: state.bind.n }),
          jsx("button", { "data-role": "inc", onClick: actions.inc, children: "+" }),
          jsx("button", { "data-role": "pick", onClick: props.pick.with(props.bind.id), children: "pick" }),
        ],
      })),
      connect: ({ signal, use }) => {
        const id = use(props).id;
        calls.incs[id] = () => use(actions).inc();
        calls.started[id] = (calls.started[id] ?? 0) + 1;
        signal.addEventListener("abort", () => calls.aborted.push(id));
      },
    };
  });
  const List = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: initial }, {
      set: (_st, items: Item[]) => ({ items }),
      pick: (st, id: string) => { calls.picked.push(id); return st; },
    });
    const rows = useEach(state, st => st.items, i => i.id);
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx(Row, { id: row.bind.id, label: row.bind.label, pick: actions.pick })) })),
      connect: ({ use }) => { const live = use(actions); control.set = items => live.set(items); },
    };
  });
  return { List, Row, control, calls };
}

/** 行のスタンザの「定義全体」の描き直しの回数(行ごとではない)。公開の手段がないので、行要素の data-stanza 属性(内部の書式)から ID を読む。ここだけが依存する */
const rowStanzaRenders = (li: Element) => devStats().renders[li.getAttribute("data-stanza")!] ?? 0;
const outputs = (root: ParentNode) => lis(root).map(li => li.querySelector("output")!.textContent);
const buttonOf = (li: Element, role: string) => li.querySelector(`button[data-role="${role}"]`)!;

test("行がスタンザなら、行ごとにインスタンスができ、状態は行ごとに独立する", () => {
  const { List } = stanzaList([item("a"), item("b"), item("c")]);
  const m = track(mount(List, host()));
  const rows = lis(m.element);
  assert.deepEqual(rows.map(li => li.querySelector("b")!.textContent), ["A", "B", "C"]);
  click(buttonOf(rows[1]!, "inc"));
  click(buttonOf(rows[1]!, "inc"));
  click(buttonOf(rows[2]!, "inc"));
  assert.deepEqual(outputs(m.element), ["0", "2", "1"]);
});

test("行のスタンザの状態は、並べ替えで保たれる", () => {
  const { List, control } = stanzaList([item("a"), item("b"), item("c")]);
  const m = track(mount(List, host()));
  const rows = lis(m.element);
  click(buttonOf(rows[0]!, "inc"));
  click(buttonOf(rows[2]!, "inc"));
  click(buttonOf(rows[2]!, "inc"));
  control.set([item("c"), item("a"), item("b")]);
  assert.deepEqual(lis(m.element), [rows[2], rows[0], rows[1]]);
  assert.deepEqual(outputs(m.element), ["2", "1", "0"]);
  // 動いた後も、行は自分の状態を更新できる
  click(buttonOf(rows[2]!, "inc"));
  assert.deepEqual(outputs(m.element), ["3", "1", "0"]);
});

test("行のスタンザの connect は、行ごとに 1 回だけ動き、並べ替えでやり直さない", () => {
  const { List, control, calls } = stanzaList([item("a"), item("b")]);
  track(mount(List, host()));
  assert.deepEqual(calls.started, { a: 1, b: 1 });
  control.set([item("b"), item("a"), item("c")]);
  assert.deepEqual(calls.started, { a: 1, b: 1, c: 1 });
  assert.deepEqual(calls.aborted, []);
});

test("行の props の束縛が変わると、行の表示が更新され、行の状態は保たれる", () => {
  const { List, control } = stanzaList([item("a", "ア"), item("b", "イ")]);
  const m = track(mount(List, host()));
  click(buttonOf(lis(m.element)[0]!, "inc"));
  control.set([item("a", "ア2"), item("b", "イ")]);
  assert.deepEqual(lis(m.element).map(li => li.querySelector("b")!.textContent), ["ア2", "イ"]);
  assert.deepEqual(outputs(m.element), ["1", "0"]);
});

test("props が変わった行だけ描き直され、変わらない行は描き直されない", () => {
  const { List, control } = stanzaList([item("a", "ア"), item("b", "イ"), item("c", "ウ")]);
  const m = track(mount(List, host()));
  assertDev();
  const before = rowStanzaRenders(lis(m.element)[0]!);
  control.set([item("a", "ア"), item("b", "イ2"), item("c", "ウ")]);
  assert.equal(rowStanzaRenders(lis(m.element)[0]!) - before, 1);
  assert.deepEqual(lis(m.element).map(li => li.querySelector("b")!.textContent), ["ア", "イ2", "ウ"]);
  // 何も変わらなければ描き直さない
  control.set([item("a", "ア"), item("b", "イ2"), item("c", "ウ")]);
  assert.equal(rowStanzaRenders(lis(m.element)[0]!) - before, 1);
});

test("行がなくなると、その行の connect の signal が中断され、他の行は中断されない", () => {
  const { List, control, calls } = stanzaList([item("a"), item("b"), item("c")]);
  const m = track(mount(List, host()));
  const removed = lis(m.element)[1]!;
  control.set([item("a"), item("c")]);
  assert.deepEqual(calls.aborted, ["b"]);
  assert.equal(removed.isConnected, false);
  assert.equal(lis(m.element).length, 2);
});

test("外れた行の状態操作は、もう描き直しも表示の変更も起こさない", () => {
  const { List, control, calls } = stanzaList([item("a"), item("b")]);
  const m = track(mount(List, host()));
  assertDev();
  const removed = lis(m.element)[1]!;
  control.set([item("a")]);
  const before = rowStanzaRenders(removed);
  calls.incs.b!();
  assert.equal(rowStanzaRenders(removed), before);
  assert.equal(removed.querySelector("output")!.textContent, "0");
  // 残った行は動く
  calls.incs.a!();
  assert.deepEqual(outputs(m.element), ["1"]);
});

test("空にすると全行の signal が中断され、後から同じキーを足すと新しいインスタンスになる", () => {
  const { List, control, calls } = stanzaList([item("a"), item("b")]);
  const m = track(mount(List, host()));
  click(buttonOf(lis(m.element)[0]!, "inc"));
  control.set([]);
  assert.deepEqual(calls.aborted.sort(), ["a", "b"]);
  assert.equal(lis(m.element).length, 0);
  control.set([item("a")]);
  assert.deepEqual(calls.started, { a: 2, b: 1 });
  assert.deepEqual(outputs(m.element), ["0"]);
});

test("止めると、全行の signal が中断される", () => {
  const { List, calls } = stanzaList([item("a"), item("b")]);
  const m = mount(List, host());
  m.stop();
  assert.deepEqual(calls.aborted.sort(), ["a", "b"]);
});

test("onClick={props.pick.with(props.bind.id)} は、押した行のキーで呼ばれる", () => {
  const { List, control, calls } = stanzaList([item("a"), item("b"), item("c")]);
  const m = track(mount(List, host()));
  click(buttonOf(lis(m.element)[1]!, "pick"));
  assert.deepEqual(calls.picked, ["b"]);
  // 並べ替え・追加の後も、行の要素に対応するキーで呼ばれる
  control.set([item("c"), item("z"), item("b"), item("a")]);
  click(buttonOf(lis(m.element)[0]!, "pick"));
  click(buttonOf(lis(m.element)[1]!, "pick"));
  click(buttonOf(lis(m.element)[3]!, "pick"));
  assert.deepEqual(calls.picked, ["b", "c", "z", "a"]);
});

test("要素の行の onClick={actions.x.with(row.bind.id)} は、押した行の値で呼ばれる", () => {
  const picked: string[] = [];
  const control = { set: (_items: Item[]) => {} };
  const Picker = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: [item("a"), item("b"), item("c")] }, {
      set: (_st, items: Item[]) => ({ items }),
      pick: (st, id: string) => { picked.push(id); return st; },
    });
    const rows = useEach(state, st => st.items, i => i.id);
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: jsx("button", { onClick: actions.pick.with(row.bind.id), children: row.bind.label }) })) })),
      connect: ({ use }) => { const live = use(actions); control.set = items => live.set(items); },
    };
  });
  const m = track(mount(Picker, host()));
  click(m.element.querySelectorAll("button")[2]!);
  click(m.element.querySelectorAll("button")[0]!);
  assert.deepEqual(picked, ["c", "a"]);
  control.set([item("c"), item("a"), item("b")]);
  click(m.element.querySelectorAll("button")[1]!);
  assert.deepEqual(picked, ["c", "a", "a"]);
});

test("行のスタンザにも、キーの重複は例外になる", () => {
  const { List } = stanzaList([item("a"), item("a")]);
  assert.throws(() => mount(List, host()), /一覧のキー a が重複しています/);
});

test("行のスタンザに子要素は渡せない", () => {
  // Slot を持つ行でも、一覧の行には子要素を渡せない(Slot がないための例外と取り違えない)
  const Row = stanza(() => ({ view: html(jsx("li", { children: jsx(Slot, {}) })) }));
  const Bad = stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [item("a")] }, { noop: st => st });
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(() => jsx(Row, { children: jsx("i", {}) })) })) };
  });
  assert.throws(() => mount(Bad, host()), /一覧の行のスタンザに子要素は渡せません/);
});

test("行のスタンザに row.value を渡すと、項目の参照が同じなら描き直さず、作り直した項目だけ描き直す", () => {
  const Row = stanza((_tools, props: Props<{ item: Item }>) => ({
    view: html(jsx("li", { children: props.bind.item.bind.label })),
  }));
  const control = { set: (_items: Item[]) => {} };
  const List = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: [item("a"), item("b"), item("c")] }, { set: (_st, items: Item[]) => ({ items }) });
    const rows = useEach(state, st => st.items, i => i.id);
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx(Row, { item: row.value })) })),
      connect: ({ use }) => { const live = use(actions); control.set = items => live.set(items); },
    };
  });
  const m = track(mount(List, host()));
  assertDev();
  const [a, b, c] = [...lis(m.element)];
  const total = () => rowStanzaRenders(lis(m.element)[0]!);
  const base = total();
  const current = [item("a"), item("b"), item("c")];
  control.set(current);
  // 値が同じでも参照が違えば作り直し:3 行とも描き直される
  assert.equal(total() - base, 3);
  const same = [...current];
  control.set(same);
  assert.equal(total() - base, 3, "参照が同じなら描き直さない");
  control.set([same[0]!, { ...same[1]!, label: "B2" }, same[2]!]);
  assert.equal(total() - base, 4, "作り直した項目だけ描き直す");
  assert.deepEqual(lis(m.element), [a, b, c]);
  assert.deepEqual(texts(m.element), ["A", "B2", "C"]);
});

test("1 つのスタンザに一覧が 2 つあっても、それぞれ自分の項目で描かれ、独立して更新される", () => {
  const control = { setFirst: (_items: Item[]) => {}, setSecond: (_items: Item[]) => {} };
  const Two = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ first: [item("a"), item("b")], second: [item("x"), item("y"), item("z")] }, {
      setFirst: (st, first: Item[]) => ({ ...st, first }),
      setSecond: (st, second: Item[]) => ({ ...st, second }),
    });
    const firstRows = useEach(state, st => st.first, i => i.id);
    const secondRows = useEach(state, st => st.second, i => i.id);
    return {
      view: html(jsx("div", { children: [
        jsx("ul", { "data-list": "first", children: firstRows.map(row => jsx("li", { children: row.bind.label })) }),
        jsx("ol", { "data-list": "second", children: secondRows.map(row => jsx("li", { children: row.bind.label })) }),
      ] })),
      connect: ({ use }) => { const live = use(actions); control.setFirst = items => live.setFirst(items); control.setSecond = items => live.setSecond(items); },
    };
  });
  const m = track(mount(Two, host()));
  const first = () => m.element.querySelector('[data-list="first"]')!;
  const second = () => m.element.querySelector('[data-list="second"]')!;
  assert.deepEqual(texts(first()), ["A", "B"]);
  assert.deepEqual(texts(second()), ["X", "Y", "Z"]);
  const [a] = lis(first());
  const [x, y, z] = lis(second());
  control.setSecond([item("z"), item("x"), item("w")]);
  assert.deepEqual(texts(first()), ["A", "B"]);
  assert.deepEqual(texts(second()), ["Z", "X", "W"]);
  assert.equal(lis(second())[0], z);
  assert.equal(lis(second())[1], x);
  assert.equal(y!.isConnected, false);
  control.setFirst([item("c"), item("a", "A2")]);
  assert.deepEqual(texts(first()), ["C", "A2"]);
  assert.equal(lis(first())[1], a);
  assert.deepEqual(texts(second()), ["Z", "X", "W"]);
});

// ---- present の中の一覧(file-tree の形)と再帰 ----

interface Node { path: string; name: string; children: Node[] }
// 自分自身を置く再帰のスタンザは推論が循環するので、型を明示する(item は row.value の束縛を受ける)
type TreeNodeComponent = StanzaComponent<PlacementProps<PropsHandle<{ item: Node }>>, { item: Node }>;
const leaf = (name: string, children: Node[] = [], parent = ""): Node => ({ path: `${parent}/${name}`, name, children });

function treeApp(initial: Node[]) {
  const control = { set: (_tree: Node[]) => {} };
  const TreeNode: TreeNodeComponent = stanza(({ useState, useEach }, props: Props<{ item: Node }>) => {
    const [state, actions] = useState({ open: false }, { toggle: st => ({ open: !st.open }) });
    const children = useEach(props, p => p.item.children, c => c.path);
    return {
      view: html(jsx("li", {
        children: [
          jsx("button", { "data-role": "toggle", onClick: actions.toggle, children: "toggle" }),
          jsx("span", { children: props.bind.item.bind.name }),
          jsx("ul", { present: state.bind.open, children: children.map(row => jsx(TreeNode, { item: row.value })) }),
        ],
      })),
    };
  });
  const Tree = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ tree: initial }, { set: (_st, tree: Node[]) => ({ tree }) });
    const top = useEach(state, st => st.tree, n => n.path);
    return {
      view: html(jsx("ul", { "data-top": "", children: top.map(row => jsx(TreeNode, { item: row.value })) })),
      connect: ({ use }) => { const live = use(actions); control.set = tree => live.set(tree); },
    };
  });
  return { Tree, control };
}

const nameOf = (li: Element) => li.querySelector(":scope > span")!.textContent;
const toggle = (li: Element) => click(li.querySelector(":scope > button")!);
const childRows = (li: Element) => [...li.querySelectorAll(":scope > ul > li")];

test("present の中の一覧は、開くまで DOM になく、開くと行が描かれ、閉じると消える", () => {
  const { Tree } = treeApp([leaf("src", [leaf("a.ts", [], "/src"), leaf("b.ts", [], "/src")])]);
  const m = track(mount(Tree, host()));
  const [src] = m.element.querySelectorAll(":scope > li");
  assert.equal(src!.querySelector("ul"), null);
  toggle(src!);
  assert.deepEqual(childRows(src!).map(nameOf), ["a.ts", "b.ts"]);
  toggle(src!);
  assert.equal(src!.querySelector("ul"), null);
});

test("閉じて開き直すと、子の行は初期状態から作り直される", () => {
  const { Tree } = treeApp([leaf("src", [leaf("lib", [leaf("x.ts", [], "/src/lib")], "/src")])]);
  const m = track(mount(Tree, host()));
  const src = m.element.querySelector(":scope > li")!;
  toggle(src);
  const lib = childRows(src)[0]!;
  toggle(lib);
  assert.equal(childRows(lib).length, 1);
  toggle(src);
  toggle(src);
  const libAgain = childRows(src)[0]!;
  assert.notEqual(libAgain, lib);
  assert.equal(libAgain.querySelector("ul"), null);
});

test("開いている間に項目が変わると、present の中の一覧が追従する", () => {
  const files = (names: string[]) => names.map(n => leaf(n, [], "/src"));
  const { Tree, control } = treeApp([leaf("src", files(["a", "b"]))]);
  const m = track(mount(Tree, host()));
  const src = m.element.querySelector(":scope > li")!;
  toggle(src);
  const [a, b] = childRows(src);
  control.set([leaf("src", files(["b", "c", "a"]))]);
  const after = childRows(src);
  assert.deepEqual(after.map(nameOf), ["b", "c", "a"]);
  assert.equal(after[0], b);
  assert.equal(after[2], a);
});

test("閉じている間に項目が変わっても、開いたときに最新の項目が描かれる", () => {
  const files = (names: string[]) => names.map(n => leaf(n, [], "/src"));
  const { Tree, control } = treeApp([leaf("src", files(["a"]))]);
  const m = track(mount(Tree, host()));
  const src = m.element.querySelector(":scope > li")!;
  control.set([leaf("src", files(["x", "y"]))]);
  toggle(src);
  assert.deepEqual(childRows(src).map(nameOf), ["x", "y"]);
});

test("再帰:行のスタンザが自分自身の一覧を置け、深さごとに状態が独立する", () => {
  const deep = leaf("root", [leaf("m", [leaf("n", [], "/root/m")], "/root"), leaf("k", [], "/root")]);
  const { Tree } = treeApp([deep]);
  const m = track(mount(Tree, host()));
  const root = m.element.querySelector(":scope > li")!;
  toggle(root);
  const [mid, k] = childRows(root);
  toggle(mid!);
  assert.deepEqual(childRows(mid!).map(nameOf), ["n"]);
  assert.equal(k!.querySelector("ul"), null);
});

test("木から行がなくなると、深い子孫の connect も中断される", () => {
  const aborted: string[] = [];
  const control = { set: (_tree: Node[]) => {} };
  const TreeNode: TreeNodeComponent = stanza(({ useState, useEach }, props: Props<{ item: Node }>) => {
    const [state, actions] = useState({ open: true }, { toggle: st => ({ open: !st.open }) });
    const children = useEach(props, p => p.item.children, c => c.path);
    return {
      view: html(jsx("li", {
        children: [
          jsx("span", { children: props.bind.item.bind.name }),
          jsx("ul", { present: state.bind.open, children: children.map(row => jsx(TreeNode, { item: row.value })) }),
        ],
      })),
      connect: ({ signal, use }) => {
        const key = use(props).item.path;
        signal.addEventListener("abort", () => aborted.push(key));
      },
    };
  });
  const Tree = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ tree: [leaf("p", [leaf("q", [leaf("r", [], "/p/q")], "/p")])] }, { set: (_st, tree: Node[]) => ({ tree }) });
    const top = useEach(state, st => st.tree, n => n.path);
    return {
      view: html(jsx("ul", { children: top.map(row => jsx(TreeNode, { item: row.value })) })),
      connect: ({ use }) => { const live = use(actions); control.set = tree => live.set(tree); },
    };
  });
  const m = track(mount(Tree, host()));
  assert.equal(m.element.querySelectorAll("li").length, 3);
  control.set([]);
  assert.deepEqual(aborted.sort(), ["/p", "/p/q", "/p/q/r"]);
  assert.equal(m.element.querySelectorAll("li").length, 0);
});

// ---- props を元にした一覧 ----

test("props から作る一覧(useEach(props, …))が、mount の props の変化に追従する", () => {
  const Rows = stanza(({ useEach }, props: Props<{ items: Item[] }>) => {
    const rows = useEach(props, p => p.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.label })) })) };
  });
  const items = live([item("a"), item("b")]);
  const m = track(mount(Rows, host(), { props: { items } }));
  const [a] = lis(m.element);
  assert.deepEqual(texts(m.element), ["A", "B"]);
  items.set([item("b"), item("a", "A2"), item("c")]);
  assert.deepEqual(texts(m.element), ["B", "A2", "C"]);
  assert.equal(lis(m.element)[1], a);
});

test("props の一覧が空でも描け、定数の props からも一覧を作れる", () => {
  const Rows = stanza(({ useEach }, props: Props<{ items: Item[] }>) => {
    const rows = useEach(props, p => p.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.label })) })) };
  });
  const empty = track(mount(Rows, host(), { props: { items: [] } }));
  assert.equal(lis(empty.element).length, 0);
  const fixed = track(mount(Rows, host(), { props: { items: [item("a"), item("b")] } }));
  assert.deepEqual(texts(fixed.element), ["A", "B"]);
});

test("props から作る一覧のキーが重複すると、例外になる", () => {
  const Rows = stanza(({ useEach }, props: Props<{ items: Item[] }>) => {
    const rows = useEach(props, p => p.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.label })) })) };
  });
  assert.throws(() => mount(Rows, host(), { props: { items: [item("a"), item("a")] } }), /一覧のキー a が重複しています/);
});

test("同じスタンザを 2 か所に mount しても、一覧は互いに独立する", () => {
  const { List, control } = elementList([item("a")]);
  const one = track(mount(List, host()));
  const two = track(mount(List, host()));
  assert.deepEqual(texts(one.element), ["A"]);
  assert.deepEqual(texts(two.element), ["A"]);
  // control は後から connect した方(two)を指す
  control.set([item("a"), item("b")]);
  assert.deepEqual(texts(one.element), ["A"]);
  assert.deepEqual(texts(two.element), ["A", "B"]);
});

test("止めた後は、一覧の操作で DOM が変わらない", () => {
  const { List, control } = elementList([item("a")]);
  const m = mount(List, host());
  const root = m.element;
  m.stop();
  try { control.set([item("a"), item("b")]); } catch { /* 例外にするかどうかは仕様にない。DOM が変わらないことだけを見る */ }
  assert.equal(root.querySelectorAll("li").length, 1);
});

test("一覧の行の focus={row.bind.x} は、後から複製した行では動き、最初の描画にある行では動かない", () => {
  const Focus = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: [item("a", "A", true)] }, { set: (_st, items: Item[]) => ({ items }) });
    const rows = useEach(state, st => st.items, i => i.id);
    return {
      view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: jsx("input", { "data-id": row.bind.id, focus: row.bind.done })})) })),
      connect: ({ use }) => { control.set = items => use(actions).set(items); },
    };
  });
  const control: { set(items: Item[]): void } = { set: () => {} };
  const m = track(mount(Focus, host()));
  const input = (id: string) => m.element.querySelector(`input[data-id="${id}"]`) as HTMLElement;
  // 最初の描画では、done が true でも動かさない
  assert.notEqual(document.activeElement, input("a"));
  // 後から複製した行(done が true)では動く
  control.set([item("a", "A", true), item("b", "B", true)]);
  assert.equal(document.activeElement, input("b"));
  // 既存の行が false から true になっても動く
  control.set([item("a", "A", false), item("b", "B", true), item("c", "C", false)]);
  assert.equal(document.activeElement, input("b"));
  control.set([item("a", "A", true), item("b", "B", true), item("c", "C", false)]);
  assert.equal(document.activeElement, input("a"));
});

// ---- 以下は useStore する mount を含む。定義の登録は戻らないので、createRoot のテストより後ろに置く ----

test("ストアから作る一覧(useEach(store, …))が、ストアの状態の変化に追従する", () => {
  const listStore = createStore<{ items: Item[] }, Record<string, never>>("list");
  const state = live({ items: [item("a"), item("b")] });
  track(provide(listStore, state, {}));
  const Rows = stanza(({ useStore, useEach }) => {
    const store = useStore(listStore);
    const rows = useEach(store, st => st.items, i => i.id);
    return { view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.label })) })) };
  });
  const m = track(mount(Rows, host()));
  const [a] = lis(m.element);
  assert.deepEqual(texts(m.element), ["A", "B"]);
  state.set({ items: [item("c"), item("a", "A2")] });
  assert.deepEqual(texts(m.element), ["C", "A2"]);
  assert.equal(lis(m.element)[1], a);
});

test("一覧の描き直しで console.error が出ない(開発時の見張りに違反がない)", async () => {
  const errors = captureErrors();
  const { List, control } = elementList([item("a"), item("b")]);
  track(mount(List, host()));
  assertDev();
  control.set([item("b"), item("c")]);
  await flush();
  assert.deepEqual(errors.calls, []);
});

test("1 つの useEach の map を 2 か所に書くと、例外で知らせて useEach を 2 つ宣言するよう案内する", () => {
  const Twice = stanza(({ useState, useEach }) => {
    const [state] = useState({ items: [item("a")] }, {});
    const rows = useEach(state, st => st.items, i => i.id);
    return { view: html(jsx("div", { children: [
      jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.label })) }),
      jsx("ol", { children: rows.map(row => jsx("li", { children: row.bind.label })) }),
    ] })) };
  });
  assert.throws(() => mount(Twice, host()), /map は 1 か所にだけ書きます.*useEach を 2 つ宣言します/);
});

test("同じ元とキーで useEach を 2 つ宣言すれば、同じ一覧を 2 か所に描け、どちらも変化に追従し、行の要素はそれぞれの一覧の行を返す", () => {
  type Handle = ElementHandle | undefined;
  const control: { set(items: Item[]): void; elements(key: string): [Handle, Handle] } = {
    set: () => { throw new Error("まだ描かれていません"); },
    elements: () => { throw new Error("まだ描かれていません"); },
  };
  const Two = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: [item("a"), item("b")] }, { set: (_st, items: Item[]) => ({ items }) });
    const tabs = useEach(state, st => st.items, i => i.id);
    const panels = useEach(state, st => st.items, i => i.id);
    return {
      view: html(jsx("div", { children: [
        jsx("ul", { children: tabs.map(row => jsx("li", { children: row.bind.label })) }),
        jsx("ol", { children: panels.map(row => jsx("li", { children: row.bind.label })) }),
      ] })),
      connect: ({ use }) => {
        const live = use(actions), t = use(tabs), p = use(panels);
        control.set = items => live.set(items);
        control.elements = key => [t.element(key), p.element(key)];
      },
    };
  });
  const m = track(mount(Two, host()));
  const ul = m.element.querySelector("ul")!, ol = m.element.querySelector("ol")!;
  assert.deepEqual([texts(ul), texts(ol)], [["A", "B"], ["A", "B"]]);
  const [ulB, olB] = [lis(ul)[1], lis(ol)[1]];
  control.set([item("b", "B2"), item("c")]);
  assert.deepEqual([texts(ul), texts(ol)], [["B2", "C"], ["B2", "C"]]);
  assert.equal(lis(ul)[0], ulB);
  assert.equal(lis(ol)[0], olB);
  const [te, pe] = control.elements("c");
  // 行の要素の取っ手は、それぞれ自分の一覧の行を指す
  const [ulC, olC] = [lis(ul)[1]!, lis(ol)[1]!];
  assert.ok(te!.contains(ulC) && !te!.contains(olC));
  assert.ok(pe!.contains(olC) && !pe!.contains(ulC));
});
