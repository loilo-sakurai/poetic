// 領域をまたぐ振る舞い(全体レビューで見つかった抜け)のテスト。testing/dom.ts を最初に import する。
import { assertDev, captureErrors, click, deferred, devStats, fire, flush, host, live, sheetText, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Attach, createChannel, createRoot, createStore, css, folio, html, mount, oneOf, provideStore, Slot, stanza, type Props } from "./index.ts";
import { jsx } from "./jsx-runtime.ts";

/** body に置き場所(#app)を 1 つだけ置く */
const withApp = () => document.body.replaceChildren(Object.assign(document.createElement("div"), { id: "app" }));
const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

/** fn の実行中と後に知らされた例外(throw、window の error、console.error)のメッセージを集める */
function reported(fn: () => void): string[] {
  const errors: unknown[] = [];
  const onError = (event: Event) => { errors.push((event as ErrorEvent).error ?? (event as ErrorEvent).message); event.preventDefault(); };
  window.addEventListener("error", onError);
  const captured = captureErrors();
  let thrown: unknown;
  try { fn(); } catch (error) { thrown = error; } finally { window.removeEventListener("error", onError); }
  return [thrown, ...errors, ...captured.calls.flat()].filter(Boolean).map(e => String(e instanceof Error ? e.message : e));
}

// ---- フォリオ自身の connect と style ----

test("フォリオの connect は、置いた子(根の直下と Attach)の connect の後に呼ばれる", () => {
  withApp();
  const order: string[] = [];
  const Child = (name: string) => stanza(() => ({ view: html(jsx("p", { children: name })), connect: () => { order.push(name); } }));
  const Direct = Child("direct");
  const Attached = Child("attached");
  const App = folio(() => ({
    view: html(jsx("body", { children: [jsx(Direct, {}), jsx(Attach, { to: "#app", children: jsx(Attached, {}) })] })),
    connect: () => { order.push("folio"); },
  }));
  track(createRoot(App, document.body));
  assert.equal(order.length, 3);
  assert.equal(order.at(-1), "folio");
  assert.deepEqual([...order].sort(), ["attached", "direct", "folio"]);
});

test("フォリオの connect で、use(state) が読め、use(ref) が根の直下の要素の取っ手を返す", () => {
  withApp();
  let seen: { n?: number; tag?: string; raw?: Element } = {};
  const App = folio(({ useState, useRef }) => {
    const [state] = useState({ n: 3 }, { inc: st => ({ n: st.n + 1 }) });
    const badge = useRef("span");
    return {
      view: html(jsx("body", { children: [jsx("span", { ref: badge, class: "badge", children: state.bind.n }), jsx(Attach, { to: "#app", children: jsx("i", {}) })] })),
      connect: ({ use, unsafeElement }) => {
        const raw = unsafeElement(use(badge));
        seen = { n: use(state).get().n, tag: raw.localName, raw };
      },
    };
  });
  track(createRoot(App, document.body));
  assert.equal(seen.n, 3);
  assert.equal(seen.tag, "span");
  assert.equal(seen.raw, document.querySelector(".badge"));
});

test("フォリオの use(actions) で状態を変えると、根の直下の束縛が同期で変わる", () => {
  withApp();
  let inc!: () => void;
  const App = folio(({ useState }) => {
    const [state, actions] = useState({ n: 1 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("body", { children: jsx("output", { children: state.bind.n }) })),
      connect: ({ use }) => { inc = () => use(actions).inc(); },
    };
  });
  track(createRoot(App, document.body));
  inc();
  inc();
  assert.equal(text(document.body, "output"), "3");
});

test("フォリオの style は @scope で、根(<body>)の data-stanza を起点に包まれる", () => {
  withApp();
  const before = document.adoptedStyleSheets.length;
  const App = folio(() => ({
    view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx("i", {}) }) })),
    style: css`:scope { margin: 0; }`,
  }));
  track(createRoot(App, document.body));
  const id = document.body.getAttribute("data-stanza")!;
  const rules = document.adoptedStyleSheets.slice(before).map(sheetText);
  assert.equal(rules.length, 1);
  assert.ok(rules[0]!.startsWith("@layer poetic {"), rules[0]);   // いちばん弱いレイヤーに入る
  assert.ok(rules[0]!.includes("@scope"), rules[0]);
  assert.ok(rules[0]!.includes(`[data-stanza="${id}"]`), rules[0]);
  assert.ok(rules[0]!.includes("margin"), rules[0]);
});

// ---- Slot の中身の持ち主 ----

/** 枠:自分の ref(frame)を持ち、差し込み口に class=body を付ける */
function slotPair() {
  const seen: { parent?: Element; frame?: Element; parentBody?: Element } = {};
  const Frame = stanza(({ useRef }) => {
    const root = useRef("section");
    return {
      view: html(jsx("section", { ref: root, class: "frame", children: [jsx("h2", { children: "枠" }), jsx(Slot, { class: "body" })] })),
      connect: ({ use, unsafeElement }) => { seen.frame = unsafeElement(use(root)); },
    };
  });
  const Parent = stanza(({ useRef }) => {
    // 枠の useRef と同じ番号になる(どちらも 1 つ目)
    const inner = useRef("p");
    return {
      view: html(jsx("div", { class: "parent", children: jsx(Frame, { children: jsx("p", { ref: inner, class: "inner", children: "中身" }) }) })),
      connect: ({ use, unsafeElement }) => { seen.parent = unsafeElement(use(inner)); },
    };
  });
  return { Frame, Parent, seen };
}

test("Slot:置いた側は差し込み口の中の ref を use(ref) で引け、枠は自分の ref を引く(同じ番号でも取り違えない)", () => {
  const { Parent, seen } = slotPair();
  const place = host();
  track(mount(Parent, place));
  assert.equal(seen.parent, place.querySelector(".body .inner"));
  assert.equal(seen.frame, place.querySelector(".frame"));
  assert.notEqual(seen.parent, seen.frame);
});

test("Slot:枠は、差し込み口の中の ref を use(ref) で引けない(中身は置いた側のもの)", () => {
  const Frame = stanza(({ useRef }) => {
    const mine = useRef("p");   // 枠の view には p が無い
    return {
      view: html(jsx("section", { children: jsx(Slot, {}) })),
      connect: ({ use }) => { use(mine); },
    };
  });
  const Parent = stanza(({ useRef }) => {
    const inner = useRef("p");
    return { view: html(jsx("div", { children: jsx(Frame, { children: jsx("p", { ref: inner }) }) })) };
  });
  assert.throws(() => mount(Parent, host()), /ref .* の要素が見つかりません/);
});

test("Slot:置いた側の connect が差し込み口の中身を書くと、見張りはその違反を置いた側のスタンザに数える", async () => {
  const Frame = stanza(() => ({ view: html(jsx("section", { class: "frame", children: jsx(Slot, {}) })) }));
  const Parent = stanza(({ useRef }) => {
    const inner = useRef("p");
    return {
      view: html(jsx("div", { class: "parent", children: jsx(Frame, { children: jsx("p", { ref: inner, children: "中身" }) }) })),
      connect: ({ use, unsafeElement }) => { unsafeElement(use(inner)).setAttribute("data-rogue", "1"); },
    };
  });
  const errors = captureErrors();
  const m = track(mount(Parent, host()));
  await flush();
  assertDev();
  const parentId = m.element.getAttribute("data-stanza")!;
  const frameId = m.element.querySelector(".frame")!.getAttribute("data-stanza")!;
  assert.notEqual(parentId, frameId);
  assert.equal(errors.calls.length, 1);
  assert.equal(devStats().violations[parentId], 1);
  assert.equal(devStats().violations[frameId], undefined);
});

// ---- 実行時の SVG の xlink:href の束縛 ----

test("<svg> の中は SVG の名前空間で作り、<foreignObject> の中は HTML の名前空間に戻す", () => {
  const S = stanza(() => ({ view: html(jsx("div", { children: jsx("svg", { children: jsx("foreignObject", { children: jsx("p", { children: jsx("b", { children: "x" }) }) }) }) })) }));
  const place = host();
  track(mount(S, place));
  assert.equal(place.querySelector("svg")!.namespaceURI, "http://www.w3.org/2000/svg");
  assert.equal(place.querySelector("foreignObject")!.namespaceURI, "http://www.w3.org/2000/svg");
  assert.equal(place.querySelector("p")!.namespaceURI, "http://www.w3.org/1999/xhtml");
  assert.equal(place.querySelector("b")!.namespaceURI, "http://www.w3.org/1999/xhtml");
});

const XLINK = "http://www.w3.org/1999/xlink";

function svgUse(initial: string) {
  return stanza(({ useState }) => {
    const [state, actions] = useState({ href: initial }, { set: (_st, v: { href: string }) => ({ href: v.href }) });
    return {
      view: html(jsx("div", { children: [
        jsx("svg", { children: jsx("use", { "xlink:href": state.bind.href }) }),
        jsx("button", { class: "a", onClick: actions.set.with({ href: "#b" }), children: "b" }),
        jsx("button", { class: "bad", onClick: actions.set.with({ href: "javascript:alert(1)" }), children: "bad" }),
      ] })),
    };
  });
}

/**
 * Element の属性の書き込み・削除の呼び出しを記録する(finally の restore で戻す)。
 * happy-dom は、仕様と違い SVG 要素への setAttribute("xlink:href", v) でも xlink 名前空間の属性を作る。
 * そのため結果の属性を見るだけでは、runtime が NS 版(setAttributeNS / removeAttributeNS)を使ったかを区別できない。呼び出しで確かめる。
 */
function recordAttrCalls() {
  const proto = (window as unknown as { Element: { prototype: Record<string, (...a: unknown[]) => unknown> } }).Element.prototype;
  const names = ["setAttribute", "setAttributeNS", "removeAttribute", "removeAttributeNS"] as const;
  const originals = Object.fromEntries(names.map(n => [n, proto[n]!]));
  const calls: Array<{ method: string; args: unknown[] }> = [];
  for (const n of names) {
    proto[n] = function (this: Element, ...args: unknown[]) {
      if (this.localName === "use") calls.push({ method: n, args });
      return originals[n]!.apply(this, args);
    };
  }
  return { calls, restore: () => { for (const n of names) proto[n] = originals[n]!; } };
}
const isXlinkPlain = (c: { args: unknown[] }) => String(c.args[0]).toLowerCase() === "xlink:href";

test("SVG の <use xlink:href> の束縛は、名前空間付きの属性として書かれ、変わると書き換わる", () => {
  const rec = recordAttrCalls();
  try {
    const place = host();
    track(mount(svgUse("#a"), place));
    const use = place.querySelector("use")!;
    assert.equal(use.namespaceURI, "http://www.w3.org/2000/svg");
    assert.equal(use.getAttributeNS(XLINK, "href"), "#a");
    assert.equal(use.hasAttribute("href"), false);
    click(place.querySelector("button.a")!);
    assert.equal(use.getAttributeNS(XLINK, "href"), "#b");
    const writes = rec.calls.filter(c => c.method === "setAttributeNS" && c.args[0] === XLINK);
    assert.ok(writes.length >= 1, "setAttributeNS で書かれていない");
    assert.equal(rec.calls.some(c => c.method === "setAttribute" && isXlinkPlain(c)), false, "setAttribute(\"xlink:href\") で書かれた");
  } finally { rec.restore(); }
});

test("SVG の xlink:href の束縛が許可されない URL になると、名前空間付きで属性が外れる", () => {
  const rec = recordAttrCalls();
  try {
    const place = host();
    track(mount(svgUse("#a"), place));
    const use = place.querySelector("use")!;
    click(place.querySelector("button.bad")!);
    assert.equal(use.hasAttributeNS(XLINK, "href"), false);
    assert.equal(use.hasAttribute("xlink:href"), false);
    assert.ok(rec.calls.some(c => c.method === "removeAttributeNS" && c.args[0] === XLINK && c.args[1] === "href"), "removeAttributeNS で外れていない");
    assert.equal(rec.calls.some(c => c.method === "removeAttribute" && isXlinkPlain(c)), false, "removeAttribute(\"xlink:href\") で外された");
    click(place.querySelector("button.a")!);
    assert.equal(use.getAttributeNS(XLINK, "href"), "#b");
  } finally { rec.restore(); }
});

// ---- 描き直しの最中に何度変わっても subscribe は 1 回(RULES 5.1) ----

test("描き直しの最中に状態が何度変わっても、subscribe は 1 回だけ、最後の値で呼ばれる", () => {
  const Child = stanza((_, props: Props<{ bump: () => void }>) => ({
    view: html(jsx("i", {})),
    // 親の描き直しの最中(子を置いた時)に、親の操作を 2 回呼ぶ
    connect: ({ use }) => { const p = use(props); p.bump(); p.bump(); },
  }));
  const seen: Array<{ show: boolean; n: number }> = [];
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ show: false, n: 0 }, {
      open: st => ({ ...st, show: true }),
      bump: st => ({ ...st, n: st.n + 1 }),
    });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.open, children: "open" }),
        jsx(Child, { present: state.bind.show, bump: actions.bump }),
      ] })),
      connect: ({ use }) => { use(state).subscribe(v => { seen.push({ ...v }); }); },
    };
  });
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "2");
  assert.deepEqual(seen, [{ show: true, n: 2 }]);
});

test("状態が変わった後の use(useDerive).get() は、購読していなくても今の値を返す", () => {
  let get!: () => { double: number };
  let inc!: () => void;
  const S = stanza(({ useState, useDerive }) => {
    const [state, actions] = useState({ n: 1 }, { inc: st => ({ n: st.n + 1 }) });
    const view = useDerive(state, st => ({ double: st.n * 2 }));
    return {
      view: html(jsx("p", { children: view.bind.double })),
      connect: ({ use }) => { get = () => use(view).get(); inc = () => use(actions).inc(); },
    };
  });
  const place = host();
  track(mount(S, place));
  assert.equal(get().double, 2);
  inc();
  assert.equal(get().double, 4);
  assert.equal(text(place, "p"), "4");
});

// ---- mount の props の型と、実行時の欠け ----

const Labeled = stanza((_, props: Props<{ label: string; go: () => void }>) => ({
  view: html(jsx("div", { children: [jsx("b", { children: props.bind.label }), jsx("button", { onClick: props.go, children: "go" })] })),
}));

test("mount の props:足りないキー、違う型、LiveValue の型の不一致は型エラーになる", () => {
  // 型の確認だけ。この関数は呼ばない(@ts-expect-error の行は、型エラーが無くなると tsc が落ちる)
  const typeOnly = () => {
    const place = host();
    // @ts-expect-error label と go が足りない
    mount(Labeled, place, { props: {} });
    // @ts-expect-error label は string のはず
    mount(Labeled, place, { props: { label: 5, go: () => {} } });
    // @ts-expect-error LiveValue<number> は label(string)に渡せない
    mount(Labeled, place, { props: { label: live(1), go: () => {} } });
    // @ts-expect-error go は関数のはず
    mount(Labeled, place, { props: { label: "x", go: "no" } });
  };
  assert.equal(typeof typeOnly, "function");
  // 正しい形は通り、LiveValue の変更が描画に届く
  const place = host();
  const label = live("ok");
  track(mount(Labeled, place, { props: { label, go: () => {} } }));
  assert.equal(text(place, "b"), "ok");
  label.set("next");
  assert.equal(text(place, "b"), "next");
});

test("足りない関数の props は、mount かイベントのどちらかで「操作 @go がありません」と知らされる", () => {
  const place = host();
  const messages = reported(() => {
    // @ts-expect-error go が足りない
    track(mount(Labeled, place, { props: { label: "x" } }));
    const button = place.querySelector("button");
    if (button) click(button);
  });
  assert.ok(messages.some(m => /操作 @go がありません/.test(m)), `例外が知らされない: ${JSON.stringify(messages)}`);
});

// ---- useTask:replace で捨てた実行と queue の pending ----

type TaskView = { get(): { pending: boolean; error: string | null }; run(arg?: unknown): Promise<void> };

function taskStanza(mode: "replace" | "queue") {
  const gates: Array<ReturnType<typeof deferred<string>>> = [];
  const box: { task?: TaskView } = {};
  const S = stanza(({ useTask }) => {
    const task = useTask(async () => { const g = deferred<string>(); gates.push(g); return g.promise; }, { mode });
    return { view: html(jsx("p", { children: task.bind.pending })), connect: ({ use }) => { box.task = use(task); } };
  });
  return { S, gates, box };
}

test("replace:捨てた実行が最後に終わっても、新しい実行の error が保たれ、pending は全部終わってから false になる", async () => {
  const { S, gates, box } = taskStanza("replace");
  track(mount(S, host()));
  const task = box.task!;
  const first = task.run();
  const second = task.run();   // first は捨てられる
  gates[1]!.reject(new Error("boom"));
  await second;
  assert.equal(task.get().error, "boom");   // pending は、捨てた first を実行中に数えるかが RULES 4.3 に無いので確かめない
  gates[0]!.resolve("late");
  await first;
  assert.deepEqual(task.get(), { pending: false, error: "boom" });
});

test("queue:失敗しても、待っている実行が残る間は pending が true で、最後に終わると false になる", async () => {
  const { S, gates, box } = taskStanza("queue");
  track(mount(S, host()));
  const task = box.task!;
  const first = task.run();
  const second = task.run();
  await flush();
  assert.equal(gates.length, 1);   // 2 つ目は待っている
  gates[0]!.reject(new Error("first failed"));
  await first;
  assert.deepEqual(task.get(), { pending: true, error: "first failed" });
  await flush();
  assert.equal(gates.length, 2);
  gates[1]!.resolve("ok");
  await second;
  assert.deepEqual(task.get(), { pending: false, error: null });
});

// ---- 泡立たないイベント(focus / blur 以外) ----

test("泡立たないイベント(mouseenter、pointerenter、toggle、invalid)も、その要素の操作で受けられる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ log: "" }, {
      seen: (st, v: { name: string }) => ({ log: st.log + v.name + "," }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("i", { class: "enter", onMouseEnter: actions.seen.with({ name: "mouseenter" }) }),
      jsx("i", { class: "penter", onPointerEnter: actions.seen.with({ name: "pointerenter" }) }),
      jsx("details", { class: "tg", onToggle: actions.seen.with({ name: "toggle" }) }),
      jsx("input", { class: "inv", onInvalid: actions.seen.with({ name: "invalid" }) }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  fire(place.querySelector(".enter")!, "mouseenter", { bubbles: false });
  fire(place.querySelector(".penter")!, "pointerenter", { bubbles: false });
  fire(place.querySelector(".tg")!, "toggle", { bubbles: false });
  fire(place.querySelector(".inv")!, "invalid", { bubbles: false });
  assert.equal(text(place, "output"), "mouseenter,pointerenter,toggle,invalid,");
});

// ---- 並べ替えは moveBefore があればそれを使う ----

test("一覧の並べ替えは、moveBefore がある環境ではそれで動かし、並びは同じになる", () => {
  const moves: string[] = [];
  const proto = (window as unknown as { Element: { prototype: Record<string, unknown> } }).Element.prototype;
  proto.moveBefore = function (this: Element, node: Node, child: Node | null) {
    moves.push(node.textContent ?? "");
    this.insertBefore(node, child);
  };
  try {
    let set!: (ids: string[]) => void;
    const S = stanza(({ useState, useEach }) => {
      const [state, actions] = useState({ ids: ["a", "b", "c"] }, { set: (_st, ids: string[]) => ({ ids }) });
      const rows = useEach(state, st => st.ids.map(id => ({ id })), i => i.id);
      return {
        view: html(jsx("ul", { children: rows.map(row => jsx("li", { children: row.bind.id })) })),
        connect: ({ use }) => { const a = use(actions); set = ids => a.set(ids); },
      };
    });
    const place = host();
    track(mount(S, place));
    const [a, , c] = [...place.querySelectorAll("li")];
    set(["c", "b", "a"]);
    assert.deepEqual([...place.querySelectorAll("li")].map(li => li.textContent), ["c", "b", "a"]);
    assert.equal(place.querySelectorAll("li")[0], c);
    assert.equal(place.querySelectorAll("li")[2], a);
    assert.ok(moves.length > 0, "moveBefore が使われていない");
    assert.ok(moves.every(m => ["a", "b", "c"].includes(m)), `動かした行が行ではない: ${JSON.stringify(moves)}`);
  } finally {
    delete proto.moveBefore;
  }
});

// ---- CSS のシートは同じ定義で使い回される ----

test("同じ定義の CSS は、別の経路で mount し直しても同じシートのまま(増えず、書き換わらない)", () => {
  const Frame = stanza(() => ({ view: html(jsx("section", { children: jsx(Slot, {}) })) }));
  const Owner = stanza(() => ({
    view: html(jsx("div", { children: jsx(Frame, { children: jsx("i", { class: "slotted" }) }) })),
    style: css`i { color: blue; }`,
  }));
  const Outer = stanza(() => ({ view: html(jsx("main", { children: jsx(Owner, {}) })) }));
  const before = document.adoptedStyleSheets.length;
  track(mount(Outer, host()));
  assert.equal(document.adoptedStyleSheets.length, before + 1);
  const sheet = document.adoptedStyleSheets.at(-1)!;
  const rules = () => sheetText(sheet);
  const first = rules();
  assert.ok(first.includes("[data-slot-owner="), first);   // 差し込み口の持ち主は、差し込み口の中にもスコープする
  track(mount(Owner, host()));
  assert.equal(document.adoptedStyleSheets.length, before + 1);
  assert.equal(document.adoptedStyleSheets.at(-1), sheet);
  assert.deepEqual(rules(), first);
});

// ---- 条件 × 一覧 × connect の境界 ----

/** present={open} の要素の中に一覧がある。connect で use(rows) を取り出す */
function hiddenList(open: boolean, items: string[]) {
  const box: { rows?: { element(key: string): unknown; keyOf(event: Event): string | undefined; ref(key: string, ref: unknown): unknown }; mark?: unknown } = {};
  const S = stanza(({ useState, useEach, useRef }) => {
    const mark = useRef("li");
    box.mark = mark;
    const [state] = useState({ open, items }, { noop: st => st });
    const rows = useEach(state, st => st.items.map(id => ({ id })), i => i.id);
    return {
      view: html(jsx("div", { children: jsx("section", { present: state.bind.open, children: jsx("ul", { children: rows.map(row => jsx("li", { ref: mark, children: row.bind.id })) }) }) })),
      connect: ({ use }) => { box.rows = use(rows) as never; },
    };
  });
  return { S, box };
}

test("use(rows).element は、一覧が空でも存在しないキーでも undefined を返す", () => {
  const empty = hiddenList(true, []);
  track(mount(empty.S, host()));
  assert.equal(empty.box.rows!.element("a"), undefined);
  const some = hiddenList(true, ["a"]);
  track(mount(some.S, host()));
  assert.equal(some.box.rows!.element("zz"), undefined);
  assert.ok(some.box.rows!.element("a"));
});

test("表に出ている一覧では、use(rows).ref(key, ref) は行の要素を返し、keyOf(event) は行のキーを返す", () => {
  const { S, box } = hiddenList(true, ["a", "b"]);
  const place = host();
  track(mount(S, place));
  assert.equal(box.rows!.ref("b", box.mark), box.rows!.element("b"));
  assert.equal(box.rows!.ref("zz", box.mark), undefined);
  let key: string | undefined;
  place.querySelectorAll("li")[1]!.addEventListener("click", e => { key = box.rows!.keyOf(e); });
  click(place.querySelectorAll("li")[1]!);
  assert.equal(key, "b");
});

test("present で外れている要素の中の一覧でも、use(rows).element(key) は空の一覧と同じく undefined を返す", () => {
  const { S, box } = hiddenList(false, ["a"]);
  track(mount(S, host()));
  assert.equal(box.rows!.element("a"), undefined);
});

test("present で外れている要素の中の一覧でも、use(rows).ref(key, ref) と keyOf(event) は空の一覧と同じく undefined を返す", () => {
  const { S, box } = hiddenList(false, ["a"]);
  track(mount(S, host()));
  assert.equal(box.rows!.ref("a", box.mark), undefined);
  assert.equal(box.rows!.keyOf(new Event("click")), undefined);
});

// ---- フォリオと静的な DOM、createRoot の失敗、ストアの検査の対象 ----

const Clicker = () => stanza(({ useState }) => {
  const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("p", { children: [jsx("button", { class: "clicker", onClick: actions.inc, children: "+" }), jsx("output", { class: "clicks", children: state.bind.n })] })) };
});

// ---- フォリオが静的な DOM を自分のものとして扱わない ----

/** <body> に、手書きの静的な要素(data-bind / data-on を持つ)を置く */
function staticBody() {
  document.body.replaceChildren();
  const span = Object.assign(document.createElement("span"), { textContent: "static", id: "title" });
  span.setAttribute("data-bind", "title:0.n");
  const button = Object.assign(document.createElement("button"), { textContent: "手書き", id: "legacy" });
  button.setAttribute("data-on", "click:0.inc");
  document.body.append(span, button);
  return { span, button };
}

const statefulApp = (Child?: ReturnType<typeof Clicker>) => folio(({ useState }) => {
  const [state, actions] = useState({ n: 42 }, { inc: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("body", { children: [jsx("output", { class: "n", title: state.bind.n, children: state.bind.n }), jsx("button", { class: "own", onClick: actions.inc, children: "+" }), ...(Child ? [jsx(Child, {})] : [])] })) };
});

test("フォリオは、自分が置いた <body> 直下の要素の束縛は書く(静的な要素と区別する前提の確認)", async () => {
  staticBody();
  track(createRoot(statefulApp(), document.body));
  assert.equal(text(document.body, "output.n"), "42");
  assert.equal(document.querySelector("output.n")!.getAttribute("title"), "42");
});

/** 手書きの静的な要素に書いた書式が、フォリオ自身の要素の書式と同じであること(書式が変わったらここで落ちて分かる) */
const sameFormat = (own: Element | null, attr: string, written: string) =>
  assert.ok(own?.getAttribute(attr)?.split(" ").includes(written), `内部の書式が変わった: ${attr}=${own?.getAttribute(attr)} に ${written} が無い`);

test("フォリオは、手書きの静的な要素の data-bind を自分のものとして書かない", async () => {
  const { span } = staticBody();
  track(createRoot(statefulApp(), document.body));
  sameFormat(document.querySelector("output.n"), "data-bind", span.getAttribute("data-bind")!);
  assert.equal(document.querySelector("output.n")!.getAttribute("title"), "42");
  assert.equal(span.hasAttribute("title"), false);
  assert.equal(span.textContent, "static");
});

test("フォリオは、手書きの静的な要素の data-on を自分の操作として動かさない", async () => {
  const { button } = staticBody();
  // click の委譲のリスナーが付くよう、click を持つスタンザを置く
  track(createRoot(statefulApp(Clicker()), document.body));
  sameFormat(document.querySelector("button.own"), "data-on", button.getAttribute("data-on")!);
  click(document.querySelector("button.own")!);   // 委譲のリスナーが生きていて、書式が通ることの確認
  assert.equal(text(document.body, "output.n"), "43");
  click(button);
  assert.equal(text(document.body, "output.n"), "43");
});

test("手書きの静的な要素に Knockout 風の data-bind=\"text:name\" があっても、createRoot は落ちず、その要素を書き換えない", async () => {
  document.body.replaceChildren();
  const legacy = Object.assign(document.createElement("div"), { textContent: "knockout" });
  legacy.setAttribute("data-bind", "text:name");
  document.body.append(legacy);
  track(createRoot(statefulApp(), document.body));
  assert.equal(legacy.textContent, "knockout");
  assert.deepEqual(legacy.getAttributeNames(), ["data-bind"]);
});

test("フォリオの use(ref) は、手書きの静的な要素の data-ref を拾わない", async () => {
  document.body.replaceChildren();
  let get!: () => Element;
  const App = folio(({ useRef }) => {
    const badge = useRef("span");
    return {
      view: html(jsx("body", { children: jsx("span", { ref: badge, class: "own-badge", children: "own" }) })),
      connect: ({ use, unsafeElement }) => { get = () => unsafeElement(use(badge)); },
    };
  });
  track(createRoot(App, document.body));
  const own = document.querySelector(".own-badge")!;
  assert.equal(get(), own);
  const stat = Object.assign(document.createElement("span"), { textContent: "static" });
  stat.setAttribute("data-ref", own.getAttribute("data-ref")!);
  document.body.prepend(stat);
  assert.equal(get(), own);
});

// ---- createRoot の巻き戻し ----

const Failing = () => stanza(() => ({ view: html(jsx("p", { class: "failing", children: "x" })), connect: () => { throw new Error("子の connect が失敗"); } }));
const failStore = createStore<{ n: number }, { bump(): void }>("integration-fail");
const Reader = () => stanza(({ useStore }) => {
  const s = useStore(failStore);
  return { view: html(jsx("p", { class: "reader", children: s.bind.n })) };
});
/** ストアを提供し、子の connect が失敗するフォリオ */
const failingApp = () => folio(({ useState }) => {
  const [state, actions] = useState({ n: 1 }, { bump: st => ({ n: st.n + 1 }) });
  return {
    view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: [jsx(Failing(), {}), jsx(Reader(), {})] }) })),
    stores: [failStore.from(state, actions)],
  };
});

test("createRoot が start の中で失敗したら、子の connect の例外がそのまま投げられる", async () => {
  withApp();
  assert.throws(() => createRoot(failingApp(), document.body), /子の connect が失敗/);
});

test("createRoot が失敗したら、置いたノードと body の data-stanza が残らない", async () => {
  withApp();
  try { createRoot(failingApp(), document.body); } catch { /* 失敗することは前のテストで確かめた */ }
  assert.equal(document.body.hasAttribute("data-stanza"), false);
  assert.equal(document.querySelector("#app")!.children.length, 0);
});

test("createRoot が失敗したら、フォリオが stores で提供したストアが解放され、同じストアを provideStore できる", async () => {
  withApp();
  try { createRoot(failingApp(), document.body); } catch { /* 失敗することは前のテストで確かめた */ }
  const state = live({ n: 9 });
  assert.doesNotThrow(() => track(provideStore(failStore, state, { bump: () => {} })));
});

test("createRoot が失敗しても、直したフォリオでもう一度 createRoot できる", async () => {
  withApp();
  try { createRoot(failingApp(), document.body); } catch { /* 失敗することは前のテストで確かめた */ }
  const Ok = folio(() => ({ view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Clicker(), {}) }) })) }));
  withApp();
  assert.doesNotThrow(() => track(createRoot(Ok, document.body)));
});

// ---- createRoot のストア検査の対象 ----

test("createRoot は、フォリオから辿ったスタンザが useStore するストアを、フォリオが提供していなければ例外にする", async () => {
  withApp();
  const App = folio(() => ({ view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Reader(), {}) }) })) }));
  assert.throws(() => createRoot(App, document.body), /ストア integration-fail を使っていますが、フォリオ .* が提供していません/);
});

test("mount して止めた useStore のスタンザがあっても、そのストアと無関係なフォリオの createRoot は通る", async () => {
  const state = live({ n: 1 });
  const off = provideStore(failStore, state, { bump: () => {} });
  const m = mount(Reader(), host());
  m.stop();
  off();
  withApp();
  const Unrelated = folio(() => ({ view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Clicker(), {}) }) })) }));
  assert.doesNotThrow(() => track(createRoot(Unrelated, document.body)));
});

// ---- フォリオを止めた後の、mount 済みの useStore のスタンザ ----

const sharedStore = createStore<{ n: number }, { bump(): void }>("integration-shared");
const sharedChannel = createChannel("shared", { mode: oneOf(["list", "grid"], { default: "list" }) });
const Shown = () => stanza(({ useStore }) => {
  const s = useStore(sharedStore);
  return { view: html(jsx("div", { children: [jsx("output", { class: "shown", children: s.bind.n }), jsx("button", { class: "bump", onClick: s.actions.bump })] })) };
});
const sharedApp = (start: number) => folio(({ useState }) => {
  const [state, actions] = useState({ n: start }, { bump: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Clicker(), {}) }) })), stores: [sharedStore.from(state, actions)] };
});

test("フォリオとスタンザの mount が共存している間は、mount したスタンザがフォリオのストアを読み、操作できる", async () => {
  withApp();
  track(createRoot(sharedApp(2), document.body));
  const place = host();
  track(mount(Shown(), place));
  click(place.querySelector(".bump")!);
  assert.equal(text(place, ".shown"), "3");
});

// ---- ストアの提供が終わったら、読んでいる mount の単位を止めて外す(RULES.md 9 章) ----

/** ストアを読まないスタンザ(.plain の中で数える) */
const Plain = () => stanza(({ useState }) => {
  const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("p", { class: "plain", children: [jsx("button", { class: "plain-inc", onClick: actions.inc }), jsx("output", { class: "plain-n", children: state.bind.n })] })) };
});
/** connect の signal を外に出す、ストアを読むスタンザ */
const Watched = (signals: AbortSignal[], onAbort?: () => void) => stanza(({ useStore }) => {
  const s = useStore(sharedStore);
  return {
    view: html(jsx("div", { class: "watched", children: s.bind.n })),
    connect: ({ signal }) => { signals.push(signal); if (onAbort) signal.addEventListener("abort", onAbort, { once: true }); },
  };
});

test("フォリオを stop すると、mount 済みでそのストアを読むスタンザは止まり、DOM から外れる(その mount の stop() と同じ結果)", async () => {
  withApp();
  const signals: AbortSignal[] = [];
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  const shown = track(mount(Shown(), place));
  const watched = track(mount(Watched(signals), place));
  assert.equal(place.children.length, 2);
  first.stop();
  assert.equal(place.children.length, 0);
  assert.equal(shown.element.isConnected, false);
  assert.equal(watched.element.isConnected, false);
  assert.equal(signals[0]!.aborted, true);
  // 外れた要素のボタンを押しても、何も起きない(例外にもならない)
  const messages = reported(() => click(shown.element.querySelector(".bump")!));
  assert.deepEqual(messages, []);
});

test("フォリオを stop しても、そのストアを読まない mount はそのまま動き続ける", async () => {
  withApp();
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  track(mount(Shown(), place));
  const plain = track(mount(Plain(), place));
  first.stop();
  assert.equal(place.querySelector(".shown"), null);
  assert.equal(plain.element.isConnected, true);
  click(place.querySelector(".plain-inc")!);
  assert.equal(text(place, ".plain-n"), "1");
});

test("ストアを読むのが入れ子の子スタンザでも、いちばん外の mount の単位がまるごと外れる", async () => {
  withApp();
  const Inner = Shown();
  const Middle = stanza(() => ({ view: html(jsx("section", { class: "middle", children: jsx(Inner, {}) })) }));
  const Outer = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("article", { class: "outer", children: [jsx("button", { class: "outer-inc", onClick: actions.inc }), jsx("output", { class: "outer-n", children: state.bind.n }), jsx(Middle, {})] })) };
  });
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  const outer = track(mount(Outer, place));
  assert.equal(text(place, ".shown"), "2");
  first.stop();
  assert.equal(place.children.length, 0);
  // 外の単位ごと止まっている(外れた木の中のボタンも、もう動かない)
  click(outer.element.querySelector(".outer-inc")!);
  assert.equal(text(outer.element, ".outer-n"), "0");
});

test("ストアを読むのが、後から足した一覧の行のスタンザでも、mount の単位がまるごと外れる", async () => {
  withApp();
  const Row = stanza(({ useStore }) => {
    const s = useStore(sharedStore);
    return { view: html(jsx("li", { class: "row", children: s.bind.n })) };
  });
  const List = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: [] as { id: string }[] }, { add: st => ({ items: [...st.items, { id: `k${st.items.length}` }] }) });
    const rows = useEach(state, st => st.items, item => item.id);
    return { view: html(jsx("div", { class: "list", children: [jsx("button", { class: "add", onClick: actions.add }), jsx("ul", { children: rows.map(() => jsx(Row, {})) })] })) };
  });
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  const other = host();
  track(mount(List, place));
  track(mount(List, other));   // 行のないほうは、ストアを読むインスタンスを持たない
  click(place.querySelector(".add")!);
  assert.equal(text(place, ".row"), "2");
  first.stop();
  assert.equal(place.children.length, 0);
  assert.equal(other.children.length, 1);
});

test("ストアを読むのが、present で後から起動したスタンザでも、mount の単位がまるごと外れる", async () => {
  withApp();
  const Inner = Shown();
  const Gate = stanza(({ useState }) => {
    const [state, actions] = useState({ open: false }, { open: () => ({ open: true }) });
    return { view: html(jsx("div", { class: "gate", children: [jsx("button", { class: "open", onClick: actions.open }), jsx(Inner, { present: state.bind.open })] })) };
  });
  const first = track(createRoot(sharedApp(2), document.body));
  const opened = host();
  const closed = host();
  track(mount(Gate, opened));
  track(mount(Gate, closed));
  click(opened.querySelector(".open")!);
  assert.equal(text(opened, ".shown"), "2");
  first.stop();
  assert.equal(opened.children.length, 0);
  assert.equal(closed.children.length, 1);   // 開いていないほうは、まだ読んでいない
});

test("provideStore の戻り値を呼ぶと、そのストアを読む mount は外れ、読まない mount は残る", async () => {
  const state = live({ n: 5 });
  const off = track(provideStore(sharedStore, state, { bump: () => state.set({ n: state.get().n + 1 }) }));
  const place = host();
  const shown = track(mount(Shown(), place));
  const plain = track(mount(Plain(), place));
  click(place.querySelector(".bump")!);
  assert.equal(text(place, ".shown"), "6");
  off();
  assert.equal(shown.element.isConnected, false);
  assert.equal(plain.element.isConnected, true);
  // 外れた後で元の状態が変わっても、描き直さない
  state.set({ n: 99 });
  assert.equal(text(shown.element, ".shown"), "6");
});

test("provideStore のストアをフォリオの木の中のスタンザが読んでいるとき、提供が終わるとフォリオごと止まる", async () => {
  withApp();
  const state = live({ n: 5 });
  const off = track(provideStore(sharedStore, state, { bump: () => {} }));
  const App = () => folio(({ useState }) => {
    const [st] = useState({ mode: "grid" as "list" | "grid" }, {});
    return {
      view: html(jsx("body", { children: [jsx(Plain(), {}), jsx(Attach, { to: "#app", children: jsx("section", { children: jsx(Shown(), {}) }) })] })),
      channels: [sharedChannel.from(st, v => ({ mode: v.mode }))],
    };
  });
  const root = track(createRoot(App(), document.body));
  const plain = track(mount(Plain(), host()));
  assert.equal(text(document.body, "#app .shown"), "5");
  off();
  assert.equal(document.body.hasAttribute("data-stanza"), false);
  assert.equal(document.querySelector("#app")!.children.length, 0);
  assert.equal(document.querySelectorAll(".plain").length, 1);   // フォリオが置いた分は外れ、別に mount した分は残る
  assert.equal(plain.element.isConnected, true);
  assert.equal(document.documentElement.hasAttribute("data-shared-mode"), false);
  assert.doesNotThrow(() => root.stop());
  // ルートが空いたので、提供し直せば、もう一度 createRoot できる
  track(provideStore(sharedStore, live({ n: 8 }), { bump: () => {} }));
  track(createRoot(App(), document.body));
  assert.equal(text(document.body, "#app .shown"), "8");
});

test("フォリオの木の中でそのフォリオのストアを読むスタンザは、フォリオの stop で従来どおり止まる(二重に止めても壊れない)", async () => {
  withApp();
  const signals: AbortSignal[] = [];
  const App = folio(({ useState }) => {
    const [state, actions] = useState({ n: 1 }, { bump: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Watched(signals), {}) }) })), stores: [sharedStore.from(state, actions)] };
  });
  const root = track(createRoot(App, document.body));
  const messages = reported(() => { root.stop(); root.stop(); });
  assert.deepEqual(messages, []);
  assert.equal(signals[0]!.aborted, true);
  assert.equal(document.querySelector("#app")!.children.length, 0);
  assert.equal(document.body.hasAttribute("data-stanza"), false);
});

test("提供が終わって止まった mount の stop() を、後からもう一度呼んでも壊れない。先に stop した mount があっても、提供の終了は壊れない", async () => {
  withApp();
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  const early = mount(Shown(), place);
  const late = mount(Shown(), place);
  early.stop();
  const messages = reported(() => {
    first.stop();
    late.stop();
    late.stop();
    early.stop();
    first.stop();
  });
  assert.deepEqual(messages, []);
  assert.equal(place.children.length, 0);
});

test("止まる単位の後片付け(abort のリスナー)が投げても、ほかの単位は止まって外れる", async () => {
  withApp();
  const signals: AbortSignal[] = [];
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  // abort のリスナーの例外は、EventTarget が 1 つずつ受けて、捕まえられない例外として知らせる。テストの間だけ自前で受ける
  const saved = process.listeners("uncaughtException");
  const uncaught: unknown[] = [];
  process.removeAllListeners("uncaughtException");
  process.on("uncaughtException", error => { uncaught.push(error); });
  try {
    const a = track(mount(Watched(signals, () => { throw new Error("後片付けが失敗"); }), place));
    const b = track(mount(Shown(), place));
    const c = track(mount(Watched(signals), place));
    first.stop();
    assert.equal(a.element.isConnected, false);
    assert.equal(b.element.isConnected, false);
    assert.equal(c.element.isConnected, false);
    assert.deepEqual(signals.map(s => s.aborted), [true, true]);
    await flush();
  } finally {
    process.removeAllListeners("uncaughtException");
    for (const listener of saved) process.on("uncaughtException", listener);
  }
  assert.deepEqual(uncaught.map(e => (e as Error).message), ["後片付けが失敗"]);
  // 提供し直して、新しく置ける
  track(createRoot(sharedApp(7), document.body));
  track(mount(Shown(), place));
  assert.equal(text(place, ".shown"), "7");
});

test("stop の後で、別のフォリオが同じストアを提供し直すと、新しく mount したスタンザが新しい値を読み、操作できる(前の mount は外れたまま)", async () => {
  withApp();
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  const old = track(mount(Shown(), place));
  first.stop();
  track(createRoot(sharedApp(10), document.body));
  assert.equal(old.element.isConnected, false);
  assert.equal(place.children.length, 0);
  track(mount(Shown(), place));
  assert.equal(text(place, ".shown"), "10");
  click(place.querySelector(".bump")!);
  assert.equal(text(place, ".shown"), "11");
  assert.equal(text(old.element, ".shown"), "2");
});

test("フォリオの stop の後で、provideStore が同じストアを提供し直し、新しく mount できる。その提供を終えると、また外れる", async () => {
  withApp();
  track(createRoot(sharedApp(2), document.body)).stop();
  const state = live({ n: 30 });
  const off = track(provideStore(sharedStore, state, { bump: () => state.set({ n: state.get().n + 1 }) }));
  const place = host();
  track(mount(Shown(), place));
  click(place.querySelector(".bump")!);
  assert.equal(text(place, ".shown"), "31");
  off();
  assert.equal(place.children.length, 0);
  assert.throws(() => mount(Shown(), place), /ストア integration-shared が提供されていません。一度提供されましたが、その提供は終わっています/);
  assert.equal(place.children.length, 0);
});

test("mount したスタンザの操作の中からフォリオを stop しても、その場で外れ、例外にならない", async () => {
  withApp();
  let stopRoot = () => {};
  const Closer = stanza(({ useStore }) => {
    const s = useStore(sharedStore);
    return {
      view: html(jsx("div", { class: "closer", children: [jsx("output", { children: s.bind.n }), jsx("button", { class: "close" })] })),
      connect: ({ signal }) => { document.addEventListener("click", event => { if ((event.target as Element).matches(".close")) stopRoot(); }, { signal }); },
    };
  });
  const root = track(createRoot(sharedApp(2), document.body));
  stopRoot = () => root.stop();
  const place = host();
  track(mount(Closer, place));
  const messages = reported(() => click(place.querySelector(".close")!));
  assert.deepEqual(messages, []);
  assert.equal(place.children.length, 0);
});

// ---- 単位が起動や描き直しの途中で止まる場合(レビューの指摘) ----

/** ストアを読み、connect の中でその提供を終わらせるスタンザ */
const Quitter = (off: () => void) => stanza(({ useStore }) => {
  const s = useStore(sharedStore);
  return { view: html(jsx("div", { class: "quitter", children: s.bind.n })), connect: () => { off(); } };
});

test("createRoot の起動中に、木の中のスタンザが読むストアの提供が終わったら、置いたものを外し、ルートを空ける", async () => {
  withApp();
  let off = () => {};
  const stop = track(provideStore(sharedStore, live({ n: 5 }), { bump: () => {} }));
  off = stop;
  const signals: AbortSignal[] = [];
  let connected = 0;
  const App = folio(({ useState }) => {
    const [st] = useState({ mode: "grid" as "list" | "grid" }, {});
    return {
      view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: [jsx(Quitter(() => off()), {}), jsx(Watched(signals), {})] }) })),
      channels: [sharedChannel.from(st, v => ({ mode: v.mode }))],
      connect: () => { connected++; },
    };
  });
  let root: { stop(): void } | undefined;
  const messages = reported(() => { root = track(createRoot(App, document.body)); });
  assert.deepEqual(messages, []);
  assert.equal(document.body.hasAttribute("data-stanza"), false);
  assert.equal(document.querySelector("#app")!.children.length, 0);
  assert.equal(document.documentElement.hasAttribute("data-shared-mode"), false);
  assert.equal(connected, 0);   // 止まったフォリオの connect は呼ばない
  for (const signal of signals) assert.equal(signal.aborted, true);
  assert.doesNotThrow(() => root!.stop());
  // ルートが空いているので、もう一度 createRoot できる
  const Next = folio(() => ({ view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: jsx(Plain(), {}) }) })) }));
  track(createRoot(Next, document.body));
  assert.equal(document.querySelectorAll("#app .plain").length, 1);
});

test("mount の起動中に、そのスタンザが読むストアの提供が終わったら、置いた要素を外す", async () => {
  let off = () => {};
  off = track(provideStore(sharedStore, live({ n: 5 }), { bump: () => {} }));
  const place = host();
  let mounted: { element: Element; stop(): void } | undefined;
  const messages = reported(() => { mounted = track(mount(Quitter(() => off()), place)); });
  assert.deepEqual(messages, []);
  assert.equal(place.children.length, 0);
  assert.equal(mounted!.element.isConnected, false);
  assert.doesNotThrow(() => mounted!.stop());
});

test("mount の起動中に、入れ子の子が読むストアの提供が終わっても、いちばん外の要素を外す", async () => {
  let off = () => {};
  off = track(provideStore(sharedStore, live({ n: 5 }), { bump: () => {} }));
  const Inner = Quitter(() => off());
  const Outer = stanza(() => ({ view: html(jsx("section", { class: "outer", children: jsx(Inner, {}) })) }));
  const place = host();
  const mounted = track(mount(Outer, place));
  assert.equal(place.children.length, 0);
  assert.equal(mounted.element.isConnected, false);
});

for (const how of ["スタンザに present", "要素に present"] as const) {
  test(`フォリオの描き直しの途中(${how} で置いた子の connect)でフォリオが止まったら、チャネルの値を <html> に書き戻さない`, async () => {
    withApp();
    let off = () => {};
    off = track(provideStore(sharedStore, live({ n: 5 }), { bump: () => {} }));
    const Inner = Quitter(() => off());
    const App = folio(({ useState }) => {
      const [st, actions] = useState({ mode: "grid" as "list" | "grid", open: false }, { open: s => ({ ...s, open: true }) });
      const child = how === "スタンザに present" ? jsx(Inner, { present: st.bind.open }) : jsx("section", { present: st.bind.open, children: jsx(Inner, {}) });
      return {
        view: html(jsx("body", { children: jsx(Attach, { to: "#app", children: [jsx("button", { class: "open", onClick: actions.open }), child] }) })),
        channels: [sharedChannel.from(st, v => ({ mode: v.mode }))],
      };
    });
    const root = track(createRoot(App, document.body));
    assertDev();
    assert.equal(document.documentElement.getAttribute("data-shared-mode"), "grid");
    const messages = reported(() => click(document.querySelector("#app .open")!));
    assert.deepEqual(messages, []);
    assert.equal(document.body.hasAttribute("data-stanza"), false);
    assert.equal(document.querySelector("#app")!.children.length, 0);
    assert.equal(document.documentElement.hasAttribute("data-shared-mode"), false);
    await flush();
    assert.deepEqual(devStats().violations, {});
    assert.doesNotThrow(() => root.stop());
  });
}

// ---- 単位を引き継ぐ場所(present の付いた要素の中、present で置いたスタンザの差し込み口の中) ----

test("ストアを読むのが、present の付いた要素の中で後から起動したスタンザでも、mount の単位がまるごと外れる", async () => {
  withApp();
  const Inner = Shown();
  const Gate = stanza(({ useState }) => {
    const [state, actions] = useState({ open: false }, { open: () => ({ open: true }) });
    return { view: html(jsx("div", { class: "gate", children: [jsx("button", { class: "open", onClick: actions.open }), jsx("section", { present: state.bind.open, children: jsx(Inner, {}) })] })) };
  });
  const first = track(createRoot(sharedApp(2), document.body));
  const opened = host();
  const closed = host();
  track(mount(Gate, opened));
  track(mount(Gate, closed));
  click(opened.querySelector(".open")!);
  assert.equal(text(opened, ".shown"), "2");
  first.stop();
  assert.equal(opened.children.length, 0);
  assert.equal(closed.children.length, 1);
});

test("ストアを読むのが、present で置いたスタンザの差し込み口の中のスタンザでも、mount の単位がまるごと外れる", async () => {
  withApp();
  const Inner = Shown();
  const Frame = stanza(() => ({ view: html(jsx("section", { class: "frame", children: jsx(Slot, {}) })) }));
  const Gate = stanza(({ useState }) => {
    const [state, actions] = useState({ open: false }, { open: () => ({ open: true }) });
    return { view: html(jsx("div", { class: "gate", children: [jsx("button", { class: "open", onClick: actions.open }), jsx(Frame, { present: state.bind.open, children: jsx(Inner, {}) })] })) };
  });
  const first = track(createRoot(sharedApp(2), document.body));
  const opened = host();
  const closed = host();
  track(mount(Gate, opened));
  track(mount(Gate, closed));
  click(opened.querySelector(".open")!);
  assert.equal(text(opened, ".frame .shown"), "2");
  first.stop();
  assert.equal(opened.children.length, 0);
  assert.equal(closed.children.length, 1);
});

// ---- 提供が終わった時点でまだ読んでいなかった mount ----

test("ストアを読んでいた行を外した後なら、提供が終わっても mount は残る(外した行はもう読む側に数えない)", async () => {
  const off = provideStore(sharedStore, live({ n: 3 }), { bump: () => {} });
  track(off);
  const Row = stanza(({ useStore }) => {
    const s = useStore(sharedStore);
    return { view: html(jsx("li", { class: "row", children: s.bind.n })) };
  });
  const List = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: [{ id: "a" }] }, { clear: () => ({ items: [] as { id: string }[] }) });
    const rows = useEach(state, st => st.items, item => item.id);
    return { view: html(jsx("div", { class: "list", children: [jsx("button", { class: "clear", onClick: actions.clear }), jsx("ul", { children: rows.map(() => jsx(Row, {})) })] })) };
  });
  const place = host();
  const mounted = track(mount(List, place));
  assert.equal(text(place, ".row"), "3");
  click(place.querySelector(".clear")!);
  assert.equal(place.querySelectorAll(".row").length, 0);
  off();
  assert.equal(mounted.element.isConnected, true);
  assert.equal(place.children.length, 1);
});

test("提供が終わった時点で読むインスタンスのない mount は残り、後でそのストアを読む行を足すと、提供が終わったことを案内する例外になる", async () => {
  withApp();
  const Row = stanza(({ useStore }) => {
    const s = useStore(sharedStore);
    return { view: html(jsx("li", { class: "row", children: s.bind.n })) };
  });
  const List = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ items: [] as { id: string }[] }, { add: st => ({ items: [...st.items, { id: `k${st.items.length}` }] }) });
    const rows = useEach(state, st => st.items, item => item.id);
    return { view: html(jsx("div", { class: "list", children: [jsx("button", { class: "add", onClick: actions.add }), jsx("ul", { children: rows.map(() => jsx(Row, {})) })] })) };
  });
  const first = track(createRoot(sharedApp(2), document.body));
  const place = host();
  const mounted = track(mount(List, place));
  first.stop();
  assert.equal(mounted.element.isConnected, true);
  const messages = reported(() => click(place.querySelector(".add")!));
  assert.equal(messages.length, 1);
  assert.match(messages[0]!, /ストア integration-shared が提供されていません。一度提供されましたが、その提供は終わっています.*提供し直し/);
  // 一度も提供されていないストアは、従来の文面のまま
  const never = createStore<{ n: number }, {}>("integration-never");
  const Lone = stanza(({ useStore }) => ({ view: html(jsx("p", { children: useStore(never).bind.n })) }));
  assert.throws(() => mount(Lone, host()), /ストア integration-never が提供されていません。フォリオの stores に/);
  // 提供し直せば、残っていた mount で行を足せる
  track(provideStore(sharedStore, live({ n: 7 }), { bump: () => {} }));
  const again = reported(() => click(place.querySelector(".add")!));
  assert.deepEqual(again, []);
  assert.equal([...place.querySelectorAll(".row")].at(-1)!.textContent, "7");
});

// 単位が止まった後は、同じ描き直しで続けて置くはずだった子を起動しない(起動すると、提供の終わったストアを読んで例外になる)
for (const how of ["present の付いた 1 つの要素の中に並べる", "present の付いた要素を 2 つ並べる", "present の付いたスタンザを 2 つ並べる", "present で置いたスタンザの差し込み口の中に並べる", "一覧の行に並べる"] as const) {
  test(`描き直しで置いた子の connect が単位を止めたら、続きの子は起動せず、例外にならずに外れる(${how})`, async () => {
    let off = () => {};
    off = track(provideStore(sharedStore, live({ n: 5 }), { bump: () => {} }));
    const First = Quitter(() => off());
    const Second = Shown();
    const Frame = stanza(() => ({ view: html(jsx("section", { class: "frame", children: jsx(Slot, {}) })) }));
    const Gate = stanza(({ useState, useEach }) => {
      const [state, actions] = useState({ open: false, items: [] as { id: string }[] }, { open: () => ({ open: true, items: [{ id: "a" }, { id: "b" }] }) });
      const rows = useEach(state, st => st.items, item => item.id);
      const open = state.bind.open;
      const content =
        how === "present の付いた 1 つの要素の中に並べる" ? [jsx("section", { present: open, children: [jsx(First, {}), jsx(Second, {})] })]
        : how === "present の付いた要素を 2 つ並べる" ? [jsx("section", { present: open, children: jsx(First, {}) }), jsx("section", { present: open, children: jsx(Second, {}) })]
        : how === "present の付いたスタンザを 2 つ並べる" ? [jsx(First, { present: open }), jsx(Second, { present: open })]
        : how === "present で置いたスタンザの差し込み口の中に並べる" ? [jsx(Frame, { present: open, children: [jsx(First, {}), jsx(Second, {})] })]
        : [jsx("ul", { children: rows.map(() => jsx(First, {})) })];
      return { view: html(jsx("div", { class: "gate", children: [jsx("button", { class: "open", onClick: actions.open }), ...content] })) };
    });
    const place = host();
    const mounted = track(mount(Gate, place));
    const messages = reported(() => click(place.querySelector(".open")!));
    assert.deepEqual(messages, []);
    assert.equal(place.children.length, 0);
    assert.equal(mounted.element.isConnected, false);
  });
}
