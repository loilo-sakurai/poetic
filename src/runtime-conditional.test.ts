// 条件(present)・Slot・ライフサイクルのテスト。testing/dom.ts を最初に import する
import { assertDev, click, devStats, flush, host, live, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { html, stanza, Slot, type Props } from "./index.ts";
import { mount } from "./testing/mount.ts";
import { jsx } from "./jsx-runtime.ts";
import { defOf } from "./define.ts";

/** 子:数を持ち、+1 で増える。connect の signal を外から見られるようにする */
function makeCounter(log: { signals: AbortSignal[]; connects: number }) {
  return stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { class: "counter", children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { class: "inc", onClick: actions.inc, children: "+1" }),
      ] })),
      connect: ({ signal }) => { log.connects++; log.signals.push(signal); },
    };
  });
}

/** 親:開閉の状態を持ち、子を条件で置く。toggle ボタンで切り替える */
function makeToggler(initial: boolean, child: ReturnType<typeof makeCounter>, mode: "stanza" | "element") {
  return stanza(({ useState }) => {
    const [state, actions] = useState({ open: initial }, { toggle: st => ({ open: !st.open }) });
    const body = mode === "stanza"
      ? jsx(child, { present: state.bind.open })
      : jsx("section", { present: state.bind.open, class: "box", children: jsx(child, {}) });
    return { view: html(jsx("div", { children: [jsx("button", { class: "toggle", onClick: actions.toggle, children: "切替" }), body] })) };
  });
}

const out = (place: Element) => place.querySelector("output")?.textContent;

for (const mode of ["stanza", "element"] as const) {
  const label = mode === "stanza" ? "スタンザに付けた present" : "要素に付けた present";

  test(`${label}:初期値が true なら置かれ、false なら DOM にない`, () => {
    const log = { signals: [], connects: 0 };
    const child = makeCounter(log);
    const on = host();
    track(mount(makeToggler(true, child, mode), on));
    assert.equal(on.querySelectorAll(".counter").length, 1);
    const off = host();
    track(mount(makeToggler(false, child, mode), off));
    assert.equal(off.querySelectorAll(".counter").length, 0);
    assert.equal(off.querySelectorAll("output").length, 0);
    assert.equal(log.connects, 1);
  });

  test(`${label}:切り替えで DOM ごと外れ、置き直される`, () => {
    const log = { signals: [], connects: 0 };
    const place = host();
    track(mount(makeToggler(true, makeCounter(log), mode), place));
    click(place.querySelector(".toggle")!);
    assert.equal(place.querySelector(".counter"), null);
    if (mode === "element") assert.equal(place.querySelector(".box"), null);
    click(place.querySelector(".toggle")!);
    assert.equal(place.querySelectorAll(".counter").length, 1);
    if (mode === "element") assert.equal(place.querySelectorAll(".box").length, 1);
  });

  test(`${label}:外すと子の状態が捨てられ、置き直すと初期値に戻る`, () => {
    const log = { signals: [], connects: 0 };
    const place = host();
    track(mount(makeToggler(true, makeCounter(log), mode), place));
    click(place.querySelector(".inc")!);
    click(place.querySelector(".inc")!);
    assert.equal(out(place), "2");
    click(place.querySelector(".toggle")!);
    click(place.querySelector(".toggle")!);
    assert.equal(out(place), "0");
    click(place.querySelector(".inc")!);
    assert.equal(out(place), "1");
  });

  test(`${label}:外すと子の connect の signal が中断され、置き直すと新しい signal で connect が走る`, () => {
    const log = { signals: [] as AbortSignal[], connects: 0 };
    const place = host();
    track(mount(makeToggler(true, makeCounter(log), mode), place));
    assert.equal(log.connects, 1);
    assert.equal(log.signals[0]!.aborted, false);
    click(place.querySelector(".toggle")!);
    assert.equal(log.signals[0]!.aborted, true);
    click(place.querySelector(".toggle")!);
    assert.equal(log.connects, 2);
    assert.equal(log.signals[1]!.aborted, false);
    assert.notEqual(log.signals[0], log.signals[1]);
  });

  test(`${label}:外して置き直した子の signal も、親の stop で中断される`, () => {
    const log = { signals: [] as AbortSignal[], connects: 0 };
    const place = host();
    const m = track(mount(makeToggler(true, makeCounter(log), mode), place));
    click(place.querySelector(".toggle")!);
    click(place.querySelector(".toggle")!);
    assert.equal(log.signals[1]!.aborted, false);
    m.stop();
    assert.equal(log.signals[1]!.aborted, true);
  });
}

test("親の stop で、置かれている子の signal が中断される", () => {
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const m = track(mount(makeToggler(true, makeCounter(log), "stanza"), host()));
  assert.equal(log.signals[0]!.aborted, false);
  m.stop();
  assert.equal(log.signals[0]!.aborted, true);
});

test("条件の値が変わらない再設定では、子は置き直されず、状態と要素が保たれる", () => {
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: true, other: 0 }, { bump: st => ({ ...st, other: st.other + 1 }), setOpen: st => ({ ...st, open: true }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "bump", onClick: actions.bump }),
      jsx("button", { class: "set", onClick: actions.setOpen }),
      jsx("i", { children: state.bind.other }),
      jsx(makeCounter(log), { present: state.bind.open }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector(".inc")!);
  const el = place.querySelector(".counter");
  click(place.querySelector(".bump")!);
  click(place.querySelector(".set")!);
  assert.equal(place.querySelector(".counter"), el);
  assert.equal(out(place), "1");
  assert.equal(log.connects, 1);
  assert.equal(log.signals[0]!.aborted, false);
});

test("要素に付けた present:切り替えで、位置(兄弟の順序)は元の場所に戻る", () => {
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: true }, { toggle: st => ({ open: !st.open }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "toggle", onClick: actions.toggle }),
      jsx("p", { class: "a", children: "a" }),
      jsx("p", { class: "mid", present: state.bind.open, children: "mid" }),
      jsx("p", { class: "z", children: "z" }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  const order = () => [...place.querySelectorAll("p")].map(p => p.className).join(",");
  assert.equal(order(), "a,mid,z");
  click(place.querySelector(".toggle")!);
  assert.equal(order(), "a,z");
  click(place.querySelector(".toggle")!);
  assert.equal(order(), "a,mid,z");
});

test("要素に付けた present:置いた要素の中の束縛は、置いた時点の最新の値で描かれる", () => {
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: false, text: "x" }, { open: st => ({ ...st, open: true }), edit: st => ({ ...st, text: "y" }), edit2: st => ({ ...st, text: "z" }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "open", onClick: actions.open }),
      jsx("button", { class: "edit", onClick: actions.edit }),
      jsx("button", { class: "edit2", onClick: actions.edit2 }),
      jsx("p", { present: state.bind.open, children: state.bind.text }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector(".edit")!);
  assert.equal(place.querySelector("p"), null);
  click(place.querySelector(".open")!);
  assert.equal(place.querySelector("p")?.textContent, "y");
  click(place.querySelector(".edit2")!);
  assert.equal(place.querySelector("p")?.textContent, "z");
});

test(".is() を条件にした出し分け:値が合う方だけが置かれ、切り替わると入れ替わる", () => {
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Image = stanza(() => ({ view: html(jsx("img", { class: "image" })) }));
  const Doc = makeCounter(log);
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ kind: "image" as string }, { set: (_st, { kind }: { kind: string }) => ({ kind }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "doc", onClick: actions.set.with({ kind: "doc" }) }),
      jsx("button", { class: "image", onClick: actions.set.with({ kind: "image" }) }),
      jsx(Image, { present: state.bind.kind.is("image") }),
      jsx(Doc, { present: state.bind.kind.is("image").not() }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  assert.equal(place.querySelectorAll("img.image").length, 1);
  assert.equal(place.querySelectorAll(".counter").length, 0);
  click(place.querySelector("button.doc")!);
  assert.equal(place.querySelectorAll("img.image").length, 0);
  assert.equal(place.querySelectorAll(".counter").length, 1);
  click(place.querySelector("button.image")!);
  assert.equal(place.querySelectorAll("img.image").length, 1);
  assert.equal(place.querySelectorAll(".counter").length, 0);
  assert.equal(log.signals[0]!.aborted, true);
});

test(".is() を 3 つ以上並べた出し分けでは、ちょうど 1 つだけが置かれる", () => {
  const kinds = ["a", "b", "c"];
  const parts = Object.fromEntries(kinds.map(k => [k, stanza(() => ({ view: html(jsx("p", { class: `k-${k}` })) }))]));
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ kind: "a" }, { set: (_st, { kind }: { kind: string }) => ({ kind }) });
    return { view: html(jsx("div", { children: [
      ...kinds.map(k => jsx("button", { class: `go-${k}`, onClick: actions.set.with({ kind: k }) })),
      ...kinds.map(k => jsx(parts[k]!, { present: state.bind.kind.is(k) })),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  const shown = () => [...place.querySelectorAll("p")].map(p => p.className).join(",");
  assert.equal(shown(), "k-a");
  click(place.querySelector(".go-c")!);
  assert.equal(shown(), "k-c");
  click(place.querySelector(".go-b")!);
  assert.equal(shown(), "k-b");
});

test("入れ子の present:外側が外れると内側も外れ、外側を戻しても内側の条件は保たれて再評価される", () => {
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ outer: true, inner: true }, { outer: st => ({ ...st, outer: !st.outer }), inner: st => ({ ...st, inner: !st.inner }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "outer", onClick: actions.outer }),
      jsx("button", { class: "inner", onClick: actions.inner }),
      jsx("section", { class: "o", present: state.bind.outer, children: [
        jsx("p", { class: "i", present: state.bind.inner, children: "inner" }),
        jsx(makeCounter(log), {}),
      ] }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  assert.equal(place.querySelectorAll(".o .i").length, 1);
  click(place.querySelector(".inner")!);
  assert.equal(place.querySelectorAll(".i").length, 0);
  click(place.querySelector(".outer")!);
  assert.equal(place.querySelector(".o"), null);
  assert.equal(log.signals[0]!.aborted, true);
  click(place.querySelector(".outer")!);
  assert.equal(place.querySelectorAll(".o").length, 1);
  assert.equal(place.querySelectorAll(".i").length, 0, "内側は false のまま");
  click(place.querySelector(".inner")!);
  assert.equal(place.querySelectorAll(".i").length, 1);
});

test("置き直した要素の中の子スタンザは、新しい signal で動き、操作も効く", () => {
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const place = host();
  track(mount(makeToggler(true, makeCounter(log), "element"), place));
  click(place.querySelector(".toggle")!);
  click(place.querySelector(".toggle")!);
  assert.equal(log.connects, 2);
  click(place.querySelector(".inc")!);
  assert.equal(out(place), "1");
  assert.equal(log.signals[1]!.aborted, false);
});

test("入れ子の present(スタンザの中のスタンザ):中間スタンザを外して置き直すと、中間の状態が初期値に戻り、孫が再び置かれる", () => {
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Mid = stanza(({ useState }) => {
    const [state, actions] = useState({ show: true }, { hide: () => ({ show: false }) });
    return { view: html(jsx("div", { class: "mid", children: [
      jsx("button", { class: "hide", onClick: actions.hide }),
      jsx(makeCounter(log), { present: state.bind.show }),
    ] })) };
  });
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: true }, { toggle: st => ({ open: !st.open }) });
    return { view: html(jsx("div", { children: [jsx("button", { class: "toggle", onClick: actions.toggle }), jsx(Mid, { present: state.bind.open })] })) };
  });
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector(".hide")!);
  assert.equal(place.querySelectorAll(".counter").length, 0);
  assert.equal(log.signals[0]!.aborted, true);
  click(place.querySelector(".toggle")!);
  click(place.querySelector(".toggle")!);
  assert.equal(place.querySelectorAll(".counter").length, 1, "Mid の状態は初期値に戻り、孫が再び置かれる");
  assert.equal(log.connects, 2);
  assert.equal(log.signals[1]!.aborted, false);
});

test("入れ子の present(スタンザの中のスタンザ):孫を置いたまま中間を外すと、孫の signal も中断される", () => {
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Mid = stanza(() => ({ view: html(jsx("div", { class: "mid", children: jsx(makeCounter(log), {}) })) }));
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: true }, { toggle: st => ({ open: !st.open }) });
    return { view: html(jsx("div", { children: [jsx("button", { class: "toggle", onClick: actions.toggle }), jsx(Mid, { present: state.bind.open })] })) };
  });
  const place = host();
  track(mount(Parent, place));
  assert.equal(log.signals[0]!.aborted, false);
  click(place.querySelector(".toggle")!);
  assert.equal(place.querySelector(".mid"), null);
  assert.equal(log.signals[0]!.aborted, true);
  click(place.querySelector(".toggle")!);
  assert.equal(log.connects, 2);
  assert.equal(log.signals[1]!.aborted, false);
});

// ---- Slot と children ----

/** 枠:Slot を持ち、自分の状態(開閉)で見出しを変える */
const makeFrame = () => stanza(({ useState }) => {
  const [state, actions] = useState({ n: 0 }, { tick: st => ({ n: st.n + 1 }) });
  return { view: html(jsx("section", { class: "frame", children: [
    jsx("button", { class: "frame-tick", onClick: actions.tick, children: state.bind.n }),
    jsx(Slot, { class: "body" }),
  ] })) };
});

test("Slot:親が渡した中身が、子の差し込み口の中に置かれる", () => {
  const Frame = makeFrame();
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Frame, { children: [jsx("p", { class: "a", children: "A" }), jsx("p", { class: "b", children: "B" })] }) })) }));
  const place = host();
  track(mount(Parent, place));
  const slot = place.querySelector(".frame .body")!;
  assert.deepEqual([...slot.children].map(c => c.className), ["a", "b"]);
  assert.equal(slot.textContent, "AB");
});

test("Slot:子要素を渡さなければ、差し込み口は空のまま置かれる", () => {
  const Frame = makeFrame();
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Frame, {}) })) }));
  const place = host();
  track(mount(Parent, place));
  const slot = place.querySelector(".frame .body")!;
  assert.ok(slot);
  assert.equal(slot.children.length, 0);
  assert.equal(slot.textContent, "");
});

test("Slot:中身の束縛と操作は置いた側(親)の状態につながり、枠の状態とは無関係に動く", () => {
  const Frame = makeFrame();
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ count: 10 }, { inc: st => ({ count: st.count + 1 }) });
    return { view: html(jsx("div", { children: jsx(Frame, { children: [
      jsx("b", { class: "v", children: state.bind.count }),
      jsx("button", { class: "inc", onClick: actions.inc, children: "+" }),
    ] }) })) };
  });
  const place = host();
  track(mount(Parent, place));
  assert.equal(place.querySelector(".body .v")?.textContent, "10");
  click(place.querySelector(".body .inc")!);
  assert.equal(place.querySelector(".body .v")?.textContent, "11");
  // 枠の状態を変えても、中身は壊れない(同じ要素のまま)
  const v = place.querySelector(".body .v");
  click(place.querySelector(".frame-tick")!);
  assert.equal(place.querySelector(".frame-tick")?.textContent, "1");
  assert.equal(place.querySelector(".body .v"), v);
  assert.equal(v?.textContent, "11");
});

test("Slot:中身に置いたスタンザが動き、その操作も効く", () => {
  const Frame = makeFrame();
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Counter = makeCounter(log);
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Frame, { children: jsx(Counter, {}) }) })) }));
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector(".body .inc")!);
  click(place.querySelector(".body .inc")!);
  assert.equal(out(place), "2");
  assert.equal(log.connects, 1);
});

test("Slot:枠を入れ子にしても、中身は書いた側のものとして動く", () => {
  const Outer = makeFrame();
  const Inner = makeFrame();
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: jsx(Outer, { children: jsx(Inner, { children: [
      jsx("i", { class: "deep", children: state.bind.n }),
      jsx("button", { class: "deep-inc", onClick: actions.inc }),
    ] }) }) })) };
  });
  const place = host();
  track(mount(Parent, place));
  assert.equal(place.querySelectorAll("[data-slot]").length, 2);
  click(place.querySelector(".deep-inc")!);
  assert.equal(place.querySelector(".deep")?.textContent, "1");
});

test("Slot:同じ枠を複数置いても、中身はそれぞれの差し込み口に入る", () => {
  const Frame = makeFrame();
  const Parent = stanza(() => ({ view: html(jsx("div", { children: [
    jsx(Frame, { children: jsx("p", { children: "one" }) }),
    jsx(Frame, { children: jsx("p", { children: "two" }) }),
  ] })) }));
  const place = host();
  track(mount(Parent, place));
  assert.deepEqual([...place.querySelectorAll(".body")].map(b => b.textContent), ["one", "two"]);
});

test("Slot のないスタンザに子要素を渡すと、描画エラーになる", () => {
  const Plain = stanza(() => ({ view: html(jsx("div", { children: "plain" })) }));
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Plain, { children: jsx("p", { children: "x" }) }) })) }));
  assert.throws(() => mount(Parent, host()), /<Slot \/> を持たないので、子要素は渡せません/);
});

test("Slot を 1 つのスタンザに 2 つ書くと、描画エラーになる", () => {
  const Twice = stanza(() => ({ view: html(jsx("div", { children: [jsx(Slot, {}), jsx(Slot, {})] })) }));
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Twice, { children: jsx("p", {}) }) })) }));
  assert.throws(() => mount(Parent, host()), /<Slot \/> は 1 つだけ/);
});

test("Slot を条件で出し入れする要素の中に書くと、描画エラーになる", () => {
  const Bad = stanza(({ useState }) => {
    const [state] = useState({ open: true }, {});
    return { view: html(jsx("div", { children: jsx("section", { present: state.bind.open, children: jsx(Slot, {}) }) })) };
  });
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Bad, { children: jsx("p", {}) }) })) }));
  assert.throws(() => mount(Parent, host()), /条件で出し入れする要素の中に Slot は置けません/);
});

test("Slot を置いたスタンザの子要素の中に書くと、描画エラーになる(差し込み口は先へ渡せない)", () => {
  const Frame = makeFrame();
  const Forward = stanza(() => ({ view: html(jsx("div", { children: jsx(Frame, { children: jsx(Slot, {}) }) })) }));
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Forward, { children: jsx("p", {}) }) })) }));
  assert.throws(() => mount(Parent, host()), /Slot は書けません/);
});

test("Slot に class 以外を書くと、描画エラーになる", () => {
  const Bad = stanza(() => ({ view: html(jsx("div", { children: jsx(Slot, { id: "x" } as never) })) }));
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Bad, { children: jsx("p", {}) }) })) }));
  assert.throws(() => mount(Parent, host()), /Slot に書けるのは class/);
});

test("Slot を一覧の行の中に書くと、描画エラーになる", () => {
  const Bad = stanza(({ useState, useEach }) => {
    const [state] = useState({ rows: [{ id: "a" }] }, {});
    const rows = useEach(state, st => st.rows, r => r.id);
    return { view: html(jsx("ul", { children: rows.map(() => jsx("li", { children: jsx(Slot, {}) })) })) };
  });
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Bad, { children: jsx("p", {}) }) })) }));
  assert.throws(() => mount(Parent, host()), /一覧の行の中に Slot は置けません/);
});

// ---- children を渡したスタンザの条件つき ----

test("children を渡したスタンザも条件つきで置け、外すと中身に置いたスタンザの signal も中断される", () => {
  const Frame = makeFrame();
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Counter = makeCounter(log);
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: true, label: "L" }, { toggle: st => ({ ...st, open: !st.open }), relabel: st => ({ ...st, label: "M" }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "toggle", onClick: actions.toggle }),
      jsx("button", { class: "relabel", onClick: actions.relabel }),
      jsx(Frame, { present: state.bind.open, children: [jsx("em", { children: state.bind.label }), jsx(Counter, {})] }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector(".inc")!);
  assert.equal(out(place), "1");
  click(place.querySelector(".toggle")!);
  assert.equal(place.querySelector(".frame"), null);
  assert.equal(log.signals[0]!.aborted, true);
  click(place.querySelector(".relabel")!);
  click(place.querySelector(".toggle")!);
  assert.equal(place.querySelector(".body em")?.textContent, "M", "外している間に変えた値で描かれる");
  assert.equal(out(place), "0", "中身のスタンザも初期値から");
  assert.equal(log.connects, 2);
  click(place.querySelector(".inc")!);
  assert.equal(out(place), "1");
});

test("children を渡した条件つきスタンザの中身に、条件つきの要素があっても、置いた後に動く", () => {
  const Frame = makeFrame();
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: false, tip: false }, { open: st => ({ ...st, open: true }), tip: st => ({ ...st, tip: !st.tip }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "open", onClick: actions.open }),
      jsx(Frame, { present: state.bind.open, children: [
        jsx("button", { class: "tip", onClick: actions.tip }),
        jsx("span", { class: "tipbox", present: state.bind.tip, children: "tip" }),
      ] }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector(".open")!);
  assert.equal(place.querySelector(".tipbox"), null);
  click(place.querySelector(".tip")!);
  assert.equal(place.querySelector(".tipbox")?.textContent, "tip");
  click(place.querySelector(".tip")!);
  assert.equal(place.querySelector(".tipbox"), null);
});

test("スタンザに付けた present:外している間に変わった props は、置き直したとき最新の値で描かれる", () => {
  const Child = stanza((_, props: Props<{ label: string }>) => ({ view: html(jsx("p", { class: "child", children: props.bind.label })) }));
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: true, label: "a" }, { toggle: st => ({ ...st, open: !st.open }), rename: st => ({ ...st, label: "b" }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "toggle", onClick: actions.toggle }),
      jsx("button", { class: "rename", onClick: actions.rename }),
      jsx(Child, { present: state.bind.open, label: state.bind.label }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  click(place.querySelector(".toggle")!);
  click(place.querySelector(".rename")!);
  click(place.querySelector(".toggle")!);
  assert.equal(place.querySelector(".child")?.textContent, "b");
});

// ---- children に一覧 ----

test("children に置いた一覧は、置いた側の状態で描かれ、条件つきで置き直した後も動く", () => {
  const Frame = makeFrame();
  const Parent = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ open: true, rows: [{ id: "a" }, { id: "b" }] }, {
      toggle: st => ({ ...st, open: !st.open }),
      add: st => ({ ...st, rows: [...st.rows, { id: String.fromCharCode(97 + st.rows.length) }] }),
    });
    const rows = useEach(state, st => st.rows, r => r.id);
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "toggle", onClick: actions.toggle }),
      jsx("button", { class: "add", onClick: actions.add }),
      jsx(Frame, { present: state.bind.open, children: jsx("ul", { children: rows.map(r => jsx("li", { children: r.bind.id })) }) }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  const items = () => [...place.querySelectorAll(".body li")].map(l => l.textContent).join(",");
  assert.equal(items(), "a,b");
  click(place.querySelector(".add")!);
  assert.equal(items(), "a,b,c");
  click(place.querySelector(".toggle")!);
  assert.equal(items(), "");
  click(place.querySelector(".toggle")!);
  assert.equal(items(), "a,b,c");
  click(place.querySelector(".add")!);
  assert.equal(items(), "a,b,c,d");
});

// ---- 描き直しの差分、子から親への伝え方 ----

test("親が描き直しても、渡す値が変わらない子は描き直されず、DOM も同一のまま", () => {
  const Child = stanza((_, props: Props<{ label: string }>) => ({ view: html(jsx("p", { class: "child", children: props.bind.label })) }));
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ label: "x", other: 0 }, { bump: st => ({ ...st, other: st.other + 1 }), rename: st => ({ ...st, label: "y" }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "bump", onClick: actions.bump }),
      jsx("button", { class: "rename", onClick: actions.rename }),
      jsx("i", { children: state.bind.other }),
      jsx(Child, { label: state.bind.label }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  assertDev();
  const el = place.querySelector(".child")!;
  const id = el.getAttribute("data-stanza")!;
  const before = devStats().renders[id] ?? 0;
  click(place.querySelector(".bump")!);
  click(place.querySelector(".bump")!);
  assert.equal(place.querySelector("i")?.textContent, "2");
  assert.equal(devStats().renders[id] ?? 0, before, "渡す値が同じなら子は描き直さない");
  assert.equal(place.querySelector(".child"), el);
  click(place.querySelector(".rename")!);
  assert.equal(el.textContent, "y");
  assert.equal(devStats().renders[id] ?? 0, before + 1, "値が変われば 1 回だけ描き直す");
  assert.equal(place.querySelector(".child"), el);
});

test("子から親へは props の関数で伝わり、親の状態が変わって子の表示にも返る", () => {
  const Child = stanza((_, props: Props<{ value: number; set: (a: { n: number }) => void }>) => ({
    view: html(jsx("div", { children: [
      jsx("output", { children: props.bind.value }),
      jsx("button", { class: "ten", onClick: props.set.with({ n: 10 }) }),
    ] })),
  }));
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ v: 1 }, { set: (_st, { n }: { n: number }) => ({ v: n }) });
    return { view: html(jsx("div", { children: [jsx("i", { class: "parent", children: state.bind.v }), jsx(Child, { value: state.bind.v, set: actions.set })] })) };
  });
  const place = host();
  track(mount(Parent, place));
  assert.equal(out(place), "1");
  click(place.querySelector(".ten")!);
  assert.equal(place.querySelector(".parent")?.textContent, "10");
  assert.equal(out(place), "10");
});

test("子の状態が変わっても、親は描き直されない(子から親へは props の関数でしか伝わらない)", () => {
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Parent = stanza(({ useState }) => {
    const [state] = useState({ n: 0 }, {});
    return { view: html(jsx("div", { children: [jsx("i", { class: "p", children: state.bind.n }), jsx(makeCounter(log), {})] })) };
  });
  const place = host();
  track(mount(Parent, place));
  assertDev();
  const parentId = place.firstElementChild!.getAttribute("data-stanza")!;
  const before = devStats().renders[parentId] ?? 0;
  click(place.querySelector(".inc")!);
  assert.equal(out(place), "1");
  assert.equal(devStats().renders[parentId] ?? 0, before);
});

test("present に束縛した値が props 経由でも動く(親から受け取った真偽で子の中の要素を出し入れする)", () => {
  const Child = stanza((_, props: Props<{ shown: boolean }>) => ({ view: html(jsx("div", { children: jsx("p", { class: "p", present: props.bind.shown, children: "hi" }) })) }));
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ shown: true }, { toggle: st => ({ shown: !st.shown }) });
    return { view: html(jsx("div", { children: [jsx("button", { class: "t", onClick: actions.toggle }), jsx(Child, { shown: state.bind.shown })] })) };
  });
  const place = host();
  track(mount(Parent, place));
  assert.equal(place.querySelectorAll(".p").length, 1);
  click(place.querySelector(".t")!);
  assert.equal(place.querySelectorAll(".p").length, 0);
  click(place.querySelector(".t")!);
  assert.equal(place.querySelectorAll(".p").length, 1);
});

test("mount を止めた後は、props の LiveValue が変わっても子の置き直しも connect も起きない", async () => {
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Child = makeCounter(log);
  const Parent = stanza((_, props: Props<{ open: boolean }>) => ({ view: html(jsx("div", { children: jsx(Child, { present: props.bind.open }) })) }));
  const open = live(false);
  const place = host();
  const m = track(mount(Parent, place, { props: { open } }));
  assert.equal(log.connects, 0);
  m.stop();
  open.set(true);
  await flush();
  assert.equal(place.children.length, 0);
  assert.equal(log.connects, 0);
});

// ---- Slot の中身に置いた条件つきスタンザ ----

test("Slot の中身に present 付きのスタンザを置くと、枠は残ったまま出し入れでき、状態と signal も追従する", () => {
  const Frame = makeFrame();
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Counter = makeCounter(log);
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: true }, { toggle: st => ({ open: !st.open }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "toggle", onClick: actions.toggle }),
      jsx(Frame, { children: jsx(Counter, { present: state.bind.open }) }),
    ] })) };
  });
  const place = host();
  track(mount(Parent, place));
  const frame = place.querySelector(".frame");
  click(place.querySelector(".body .inc")!);
  assert.equal(out(place), "1");
  click(place.querySelector(".toggle")!);
  assert.equal(place.querySelector(".body .counter"), null);
  assert.equal(place.querySelector(".frame"), frame, "枠は置かれたまま");
  assert.equal(log.signals[0]!.aborted, true);
  click(place.querySelector(".toggle")!);
  assert.equal(place.querySelectorAll(".body .counter").length, 1);
  assert.equal(out(place), "0");
  assert.equal(log.connects, 2);
  assert.equal(log.signals[1]!.aborted, false);
});

test("親の stop で、差し込み口の中身に置いたスタンザの signal が中断される", () => {
  const Frame = makeFrame();
  const log = { signals: [] as AbortSignal[], connects: 0 };
  const Counter = makeCounter(log);
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Frame, { children: jsx(Counter, {}) }) })) }));
  const m = track(mount(Parent, host()));
  assert.equal(log.signals[0]!.aborted, false);
  m.stop();
  assert.equal(log.signals[0]!.aborted, true);
});

test("一覧の行のスタンザに子要素を渡すと、描画エラーになる", () => {
  const Frame = makeFrame();
  const Parent = stanza(({ useState, useEach }) => {
    const [state] = useState({ rows: [{ id: "a" }] }, {});
    const rows = useEach(state, st => st.rows, r => r.id);
    return { view: html(jsx("div", { children: rows.map(() => jsx(Frame, { children: jsx("p", { children: "x" }) })) })) };
  });
  assert.throws(() => mount(Parent, host()), /一覧の行のスタンザに子要素は渡せません/);
});

// ---- 束縛の present(…):null / undefined でない間だけ置き、null を外した束縛を渡す ----

type Doc = { id: string; title: string };

/** 子:文書を null なしで受け取る */
const DocView = stanza((_, props: Props<{ doc: Doc }>) => ({
  view: html(jsx("article", { class: "doc", children: jsx("h2", { children: props.bind.doc.bind.title }) })),
}));

/** 親:選んでいる文書(null か undefined もありうる)を持ち、present(…) で DocView を置く */
function makePicker(initial: Doc | null | undefined, mode: "stanza" | "element") {
  return stanza(({ useState }) => {
    const [state, actions] = useState({ doc: initial }, {
      pick: st => ({ doc: { id: "b", title: "選んだ" } }),
      rename: st => ({ doc: st.doc && { ...st.doc, title: st.doc.title + "!" } }),
      clear: () => ({ doc: null }),
      unset: () => ({ doc: undefined }),
    });
    return {
      view: html(jsx("div", { children: [
        jsx("button", { class: "pick", onClick: actions.pick }),
        jsx("button", { class: "rename", onClick: actions.rename }),
        jsx("button", { class: "clear", onClick: actions.clear }),
        jsx("button", { class: "unset", onClick: actions.unset }),
        jsx("p", { class: "empty", present: state.bind.doc.is(null), children: "なし" }),
        mode === "stanza"
          ? state.bind.doc.present(doc => jsx(DocView, { doc }))
          : state.bind.doc.present(doc => jsx("section", { class: "doc", children: jsx("h2", { children: doc.bind.title }) })),
      ] })),
    };
  });
}

for (const mode of ["stanza", "element"] as const) {
  const label = mode === "stanza" ? "束縛の present(…) でスタンザを置く" : "束縛の present(…) で要素を置く";
  const title = (place: Element) => place.querySelector(".doc h2")?.textContent;

  test(`${label}:値があれば置き、null / undefined なら DOM にない`, () => {
    const on = host();
    track(mount(makePicker({ id: "a", title: "最初" }, mode), on));
    assert.equal(title(on), "最初");
    for (const empty of [null, undefined]) {
      const off = host();
      track(mount(makePicker(empty, mode), off));
      assert.equal(off.querySelector(".doc"), null, String(empty));
    }
  });

  test(`${label}:値が入ると置かれ、変わると描き直し、null / undefined になると外れる`, () => {
    const place = host();
    track(mount(makePicker(null, mode), place));
    assert.equal(place.querySelector(".empty")?.textContent, "なし");
    click(place.querySelector(".pick")!);
    assert.equal(title(place), "選んだ");
    click(place.querySelector(".rename")!);
    assert.equal(title(place), "選んだ!");
    click(place.querySelector(".clear")!);
    assert.equal(place.querySelector(".doc"), null);
    click(place.querySelector(".pick")!);
    assert.equal(title(place), "選んだ");
    click(place.querySelector(".unset")!);
    assert.equal(place.querySelector(".doc"), null);
  });
}

test("束縛の present(…) は 0、空文字、false では外さない(null / undefined だけを見る)", () => {
  const Show = stanza(({ useState }) => {
    const [state, actions] = useState({ v: 0 as number | string | boolean | null }, { str: () => ({ v: "" }), no: () => ({ v: false }), off: () => ({ v: null }) });
    return { view: html(jsx("div", { children: [
      jsx("button", { class: "str", onClick: actions.str }), jsx("button", { class: "no", onClick: actions.no }), jsx("button", { class: "off", onClick: actions.off }),
      state.bind.v.present(() => jsx("i", { class: "shown" })),
    ] })) };
  });
  const place = host();
  track(mount(Show, place));
  assert.ok(place.querySelector(".shown"));
  click(place.querySelector(".str")!);
  assert.ok(place.querySelector(".shown"));
  click(place.querySelector(".no")!);
  assert.ok(place.querySelector(".shown"));
  click(place.querySelector(".off")!);
  assert.equal(place.querySelector(".shown"), null);
});

test("束縛の present(…) の誤用:比べた束縛、要素でもスタンザでもない戻り値、present 属性との重ねがけは例外", () => {
  let ran = false;
  defOf(stanza(({ useState }) => {
    ran = true;
    const [state] = useState({ doc: null as Doc | null, open: true }, {});
    assert.throws(() => state.bind.doc.is(null).present(() => jsx("p", {})), /present\(…\) は束縛そのものに付けます/);
    for (const bad of [() => "text", () => [jsx("p", {})], () => null]) {
      assert.throws(() => state.bind.doc.present(bad as never), /要素かスタンザを 1 つ返します/);
    }
    assert.throws(() => state.bind.doc.present(() => jsx("p", { present: state.bind.open })), /present 属性は付けられません/);
    assert.throws(() => state.bind.doc.present(() => jsx(DocView, { doc: null as never, present: state.bind.open })), /present 属性は付けられません/);
    assert.throws(() => state.bind.doc.present("x" as never), /関数を渡します/);
    return { view: html(jsx("p", {})) };
  }));
  assert.equal(ran, true);
});
