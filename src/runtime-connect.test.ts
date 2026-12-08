// connect・ref の取っ手・開発時の見張り(RULES.md 8 章、runtime.ts の connectInstance / 見張り)
// testing/dom.ts を最初に import する(DOM と DEV を用意する)
import { assertDev, captureErrors, click, devStats, flush, host, input, live, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Attach, Island, createChannel, folio, html, oneOf, stanza, type Props, type ElementHandle, type InputHandle, type IslandElement, type SelectHandle, type DialogHandle, type TextFieldHandle } from "./index.ts";
import { createRoot, mount } from "./testing/mount.ts";
import { jsx } from "./jsx-runtime.ts";

const totalViolations = (): number => Object.values(devStats().violations).reduce((a, b) => a + b, 0);
const idOf = (m: { element: Element }): string => m.element.getAttribute("data-stanza")!;

// ---- connect の呼ばれ方 ----

/** 状態が 3 の <output> と、+1 ボタン。connect の呼ばれた回数と、その時点の表示を記録する */
function recording() {
  const log = { calls: 0, textAtConnect: "", signal: undefined as AbortSignal | undefined };
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 3 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.inc, children: "+" })] })),
      connect: ({ signal, unsafeElement, use }) => {
        log.calls++;
        log.signal = signal;
        log.textAtConnect = document.querySelector("output")?.textContent ?? "";
        void unsafeElement;
        void use;
      },
    };
  });
  return { S, log };
}

test("connect は mount の中で 1 回呼ばれ、mount の前には呼ばれない", () => {
  const { S, log } = recording();
  const place = host();
  assert.equal(log.calls, 0);
  track(mount(S, place));
  assert.equal(log.calls, 1);
  assert.equal(log.textAtConnect, "3");
});

test("connect は最初の描画の後に呼ばれる(テンプレートに焼かれない props の値が、もう束縛されている)", () => {
  const seen: { text: string; renders: number | undefined } = { text: "", renders: undefined };
  const S = stanza((_, props: Props<{ title: string }>) => ({
    view: html(jsx("h1", { children: props.bind.title })),
    connect: () => {
      const h1 = document.querySelector("h1")!;
      seen.text = h1.textContent ?? "";
      seen.renders = devStats().renders[h1.getAttribute("data-stanza")!];
    },
  }));
  track(mount(S, host(), { props: { title: live("X") } }));
  assertDev();
  assert.equal(seen.text, "X");
  assert.equal(seen.renders, 1);
});

test("connect は 1 回だけ呼ばれ、描き直しでは呼び直されない", () => {
  const { S, log } = recording();
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("output")?.textContent, "5");
  assert.equal(log.calls, 1);
});

test("同じ定義を 2 か所に mount すると、インスタンスごとに connect が呼ばれる", () => {
  const { S, log } = recording();
  track(mount(S, host()));
  track(mount(S, host()));
  assert.equal(log.calls, 2);
});

test("connect に渡る signal は、stop で中断される", () => {
  const { S, log } = recording();
  const mounted = mount(S, host());
  assert.equal(log.signal!.aborted, false);
  mounted.stop();
  assert.equal(log.signal!.aborted, true);
});

test("親子では、子の connect が先に呼ばれ、親の connect が後に呼ばれる", () => {
  const order: string[] = [];
  const Child = stanza(() => ({
    view: html(jsx("span", { children: "c" })),
    connect: () => { order.push("child"); },
  }));
  const Parent = stanza(() => ({
    view: html(jsx("div", { children: jsx(Child, {}) })),
    connect: () => { order.push("parent"); },
  }));
  track(mount(Parent, host()));
  assert.deepEqual(order, ["child", "parent"]);
});

test("親の connect が動く時点で、子の connect はもう終わっている", () => {
  let parentSawChildConnected = false;
  let childConnected = false;
  const Child = stanza(() => ({
    view: html(jsx("span", { children: "子" })),
    connect: () => { childConnected = true; },
  }));
  const Parent = stanza(() => ({
    view: html(jsx("div", { children: jsx(Child, {}) })),
    connect: () => { parentSawChildConnected = childConnected; },
  }));
  track(mount(Parent, host()));
  assert.equal(parentSawChildConnected, true);
});

test("条件で置く子は、条件が true になったときに connect され、false で signal が中断される", () => {
  const log: string[] = [];
  let childSignal: AbortSignal | undefined;
  const Child = stanza(() => ({
    view: html(jsx("span", { children: "c" })),
    connect: ({ signal }) => { log.push("child"); childSignal = signal; },
  }));
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: false }, { toggle: st => ({ open: !st.open }) });
    return {
      view: html(jsx("div", { children: [jsx("button", { onClick: actions.toggle }), jsx(Child, { present: state.bind.open })] })),
      connect: () => { log.push("parent"); },
    };
  });
  const place = host();
  track(mount(Parent, place));
  assert.deepEqual(log, ["parent"]);
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["parent", "child"]);
  assert.equal(childSignal!.aborted, false);
  click(place.querySelector("button")!);
  assert.equal(childSignal!.aborted, true);
  assert.equal(place.querySelector("span"), null);
});

test("connect が投げると mount が同じ例外を投げ、置いた要素は外れ、signal は中断される", () => {
  let signal: AbortSignal | undefined;
  const Bad = stanza(() => ({
    view: html(jsx("p", { children: "x" })),
    connect: ({ signal: s }) => { signal = s; throw new Error("connect の失敗"); },
  }));
  const place = host();
  assert.throws(() => mount(Bad, place), /connect の失敗/);
  assert.equal(place.children.length, 0);
  assert.equal(signal!.aborted, true);
});

test("use はハンドルでない値を TypeError にする", () => {
  const S = stanza(() => ({
    view: html(jsx("p", {})),
    connect: ({ use }) => { use({} as never); },
  }));
  assert.throws(() => mount(S, host()), /use に渡せない値/);
});

// ---- 要素の取っ手 ----

test("取っ手の addEventListener はリスナーを付け、signal を中断すると外れる", () => {
  const abort = new AbortController();
  let count = 0;
  const S = stanza(({ useRef }) => {
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b, children: "b" })),
      connect: ({ use }) => { use(b).addEventListener("click", () => { count++; }, { signal: abort.signal }); },
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(count, 1);
  abort.abort();
  click(place.querySelector("button")!);
  assert.equal(count, 1);
});

test("connect の signal で付けたリスナーは、stop の後は動かない", () => {
  let count = 0;
  const S = stanza(({ useRef }) => {
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use, signal }) => { use(b).addEventListener("click", () => { count++; }, { signal }); },
    };
  });
  const mounted = mount(S, host());
  const button = mounted.element as HTMLElement;
  click(button);
  assert.equal(count, 1);
  mounted.stop();
  click(button);
  assert.equal(count, 1);
});

test("取っ手の addEventListener は、signal がないと例外にする(options 自体がない場合も)", () => {
  const S = stanza(({ useRef }) => {
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use }) => { (use(b) as unknown as { addEventListener(t: string, l: () => void, o?: unknown): void }).addEventListener("click", () => {}, {}); },
    };
  });
  assert.throws(() => mount(S, host()), /addEventListener には connect の signal を渡します/);
  const T = stanza(({ useRef }) => {
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use }) => { (use(b) as unknown as { addEventListener(t: string, l: () => void): void }).addEventListener("click", () => {}); },
    };
  });
  assert.throws(() => mount(T, host()), /addEventListener には connect の signal を渡します/);
});

test("取っ手は見た目を書く口(textContent、setAttribute、classList、querySelector、parentElement)を持たない", () => {
  let handle: Record<string, unknown> | undefined;
  const S = stanza(({ useRef }) => {
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use }) => { handle = use(b) as unknown as Record<string, unknown>; },
    };
  });
  track(mount(S, host()));
  for (const name of ["textContent", "innerHTML", "setAttribute", "classList", "querySelector", "parentElement", "style", "remove", "append"]) {
    assert.equal(name in handle!, false, name);
  }
  for (const name of ["addEventListener", "focus", "blur", "scrollIntoView", "getBoundingClientRect", "setPointerCapture", "releasePointerCapture", "hasPointerCapture", "contains"]) {
    assert.equal(typeof handle![name], "function", name);
  }
});

test("同じ ref を何度 use しても、同じ取っ手が返る", () => {
  const seen: unknown[] = [];
  const S = stanza(({ useRef }) => {
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use }) => { seen.push(use(b), use(b)); },
    };
  });
  track(mount(S, host()));
  assert.equal(seen[0], seen[1]);
});

test("取っ手の focus と blur は、要素のフォーカスを動かす", () => {
  let handle: ElementHandle | undefined;
  const S = stanza(({ useRef }) => {
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b, children: "b" })),
      connect: ({ use }) => { handle = use(b); },
    };
  });
  const mounted = track(mount(S, host()));
  handle!.focus();
  assert.equal(document.activeElement, mounted.element);
  handle!.blur();
  assert.notEqual(document.activeElement, mounted.element);
});

test("取っ手の contains は、要素・取っ手・イベントの target の包含を判定し、null は false", () => {
  let outer: ElementHandle | undefined;
  let inner: ElementHandle | undefined;
  let rawInner: HTMLElement | undefined;
  let nullResult = true;
  const S = stanza(({ useRef }) => {
    const a = useRef("div");
    const b = useRef("span");
    return {
      view: html(jsx("div", { ref: a, children: [jsx("span", { ref: b, children: "x" }), jsx("p", { children: "y" })] })),
      connect: ({ use, unsafeElement }) => {
        outer = use(a);
        inner = use(b);
        rawInner = unsafeElement(inner);
        nullResult = outer.contains(null);
      },
    };
  });
  const mounted = track(mount(S, host()));
  assert.equal(outer!.contains(inner!), true);
  assert.equal(inner!.contains(outer!), false);
  assert.equal(outer!.contains(rawInner!), true);
  assert.equal(outer!.contains(mounted.element.querySelector("p")), true);
  assert.equal(inner!.contains(mounted.element.querySelector("p")), false);
  assert.equal(outer!.contains(outer!), true, "自分自身を含む");
  assert.equal(nullResult, false);
  assert.throws(() => outer!.contains({} as never), /要素の取っ手ではありません/);
});

test("input の取っ手は value を読み書きでき、書いた値は要素に出る", () => {
  let handle: InputHandle | undefined;
  const S = stanza(({ useRef }) => {
    const f = useRef("input");
    return {
      view: html(jsx("input", { ref: f, type: "text" })),
      connect: ({ use }) => { handle = use(f); },
    };
  });
  const mounted = track(mount(S, host()));
  const el = mounted.element as HTMLInputElement;
  handle!.value = "abc";
  assert.equal(el.value, "abc");
  el.value = "xyz";
  assert.equal(handle!.value, "xyz");
});

test("input の取っ手は checked を読み書きできる", () => {
  let handle: InputHandle | undefined;
  const S = stanza(({ useRef }) => {
    const f = useRef("input");
    return {
      view: html(jsx("input", { ref: f, type: "checkbox" })),
      connect: ({ use }) => { handle = use(f); },
    };
  });
  const mounted = track(mount(S, host()));
  const el = mounted.element as HTMLInputElement;
  assert.equal(handle!.checked, false);
  handle!.checked = true;
  assert.equal(el.checked, true);
  el.checked = false;
  assert.equal(handle!.checked, false);
});

test("input の取っ手は select() と setSelectionRange() を持ち、selectionStart / End は読むだけ", () => {
  let handle: InputHandle | undefined;
  const S = stanza(({ useRef }) => {
    const f = useRef("input");
    return {
      view: html(jsx("input", { ref: f, type: "text" })),
      connect: ({ use }) => { handle = use(f); handle.value = "hello"; },
    };
  });
  track(mount(S, host()));
  handle!.setSelectionRange(1, 3);
  assert.equal(handle!.selectionStart, 1);
  assert.equal(handle!.selectionEnd, 3);
  handle!.select();
  assert.equal(handle!.selectionStart, 0);
  assert.equal(handle!.selectionEnd, 5);
  assert.throws(() => { (handle as unknown as { selectionStart: number }).selectionStart = 2; }, TypeError);
  assert.throws(() => { (handle as unknown as { selectionEnd: number }).selectionEnd = 2; }, TypeError);
});

test("textarea の取っ手は value を読み書きでき、checked は持たない", () => {
  let handle: TextFieldHandle | undefined;
  const S = stanza(({ useRef }) => {
    const f = useRef("textarea");
    return {
      view: html(jsx("textarea", { ref: f, children: "はじめ" })),
      connect: ({ use }) => { handle = use(f); },
    };
  });
  const mounted = track(mount(S, host()));
  const el = mounted.element as HTMLTextAreaElement;
  assert.equal(handle!.value, "はじめ");
  handle!.value = "あと";
  assert.equal(el.value, "あと");
  assert.equal("checked" in handle!, false);
  assert.equal(typeof handle!.select, "function");
});

test("div の取っ手は value を持たない", () => {
  let handle: Record<string, unknown> | undefined;
  const S = stanza(({ useRef }) => {
    const f = useRef("div");
    return {
      view: html(jsx("div", { ref: f })),
      connect: ({ use }) => { handle = use(f) as unknown as Record<string, unknown>; },
    };
  });
  track(mount(S, host()));
  for (const name of ["value", "checked", "select", "setSelectionRange", "showModal", "open"]) assert.equal(name in handle!, false, name);
});

// happy-dom は <select>.closest(...) が自分自身に当たらないので、select をスタンザの根にせず div で包む(ブラウザでは根でも動く)
test("select の取っ手は value を読み書きできる", () => {
  let handle: SelectHandle | undefined;
  const S = stanza(({ useRef }) => {
    const f = useRef("select");
    return {
      view: html(jsx("div", { children: jsx("select", { ref: f, children: [jsx("option", { value: "a", children: "A" }), jsx("option", { value: "b", children: "B" })] }) })),
      connect: ({ use }) => { handle = use(f); },
    };
  });
  const mounted = track(mount(S, host()));
  const el = mounted.element.querySelector("select")!;
  assert.equal(handle!.value, "a");
  handle!.value = "b";
  assert.equal(el.value, "b");
  assert.equal("selectionStart" in handle!, false);
});

test("dialog の取っ手は showModal / close ができ、open は読むだけ", () => {
  let handle: DialogHandle | undefined;
  const S = stanza(({ useRef }) => {
    const f = useRef("dialog");
    return {
      view: html(jsx("dialog", { ref: f, children: "d" })),
      connect: ({ use }) => { handle = use(f); },
    };
  });
  const mounted = track(mount(S, host()));
  const el = mounted.element as HTMLDialogElement;
  assert.equal(handle!.open, false);
  handle!.showModal();
  assert.equal(handle!.open, true);
  assert.equal(el.hasAttribute("open"), true);
  handle!.close();
  assert.equal(handle!.open, false);
  assert.throws(() => { (handle as unknown as { open: boolean }).open = true; }, TypeError);
});

test("dialog の close(returnValue) は returnValue を要素に残す", () => {
  let handle: DialogHandle | undefined;
  const S = stanza(({ useRef }) => {
    const f = useRef("dialog");
    return {
      view: html(jsx("dialog", { ref: f })),
      connect: ({ use }) => { handle = use(f); },
    };
  });
  const mounted = track(mount(S, host()));
  handle!.showModal();
  handle!.close("done");
  assert.equal((mounted.element as HTMLDialogElement).returnValue, "done");
});

test("取っ手の getBoundingClientRect は、要素の矩形を返す(レイアウトがないので値は検証しない)", () => {
  let handle: ElementHandle | undefined;
  const S = stanza(({ useRef }) => {
    const f = useRef("div");
    return {
      view: html(jsx("div", { ref: f })),
      connect: ({ use }) => { handle = use(f); },
    };
  });
  track(mount(S, host()));
  const rect = handle!.getBoundingClientRect();
  assert.equal(typeof rect.width, "number");
  assert.equal(typeof rect.height, "number");
});

test("取っ手の scrollIntoView と pointer capture 系は、要素の同じ名前の操作に引数と戻り値をそのまま渡す", () => {
  const calls: Array<[string, unknown[]]> = [];
  let handle: ElementHandle | undefined;
  const S = stanza(({ useRef }) => {
    const f = useRef("div");
    return {
      view: html(jsx("div", { ref: f })),
      connect: ({ use, unsafeElement }) => {
        handle = use(f);
        const el = unsafeElement(handle) as unknown as Record<string, unknown>;
        el.scrollIntoView = (...args: unknown[]) => { calls.push(["scrollIntoView", args]); };
        el.setPointerCapture = (...args: unknown[]) => { calls.push(["setPointerCapture", args]); };
        el.releasePointerCapture = (...args: unknown[]) => { calls.push(["releasePointerCapture", args]); };
        el.hasPointerCapture = (...args: unknown[]) => { calls.push(["hasPointerCapture", args]); return true; };
      },
    };
  });
  track(mount(S, host()));
  handle!.scrollIntoView({ block: "center" });
  handle!.setPointerCapture(7);
  handle!.releasePointerCapture(8);
  assert.equal(handle!.hasPointerCapture(9), true);
  assert.deepEqual(calls, [
    ["scrollIntoView", [{ block: "center" }]],
    ["setPointerCapture", [7]],
    ["releasePointerCapture", [8]],
    ["hasPointerCapture", [9]],
  ]);
});

// ---- ref の誤用 ----

test("ref のタグと要素が違うと、描画の時点で例外になる", () => {
  const S = stanza(({ useRef }) => {
    const b = useRef("button");
    return { view: html(jsx("div", { children: jsx("input", { ref: b }) })) };
  });
  assert.throws(() => mount(S, host()), /ref 0 は <button> のはずですが <input> に付いています/);
});

test("ref を宣言しても、view のどの要素にも付けていなければ、use で例外になる", () => {
  const S = stanza(({ useRef }) => {
    const unused = useRef("button");
    return {
      view: html(jsx("div", { children: "x" })),
      connect: ({ use }) => { use(unused); },
    };
  });
  const place = host();
  assert.throws(() => mount(S, place), /ref 0 の要素が見つかりません/);
  assert.equal(place.children.length, 0);
});

test("条件で外れている要素の ref を use すると、要素が見つからない例外になる", () => {
  const S = stanza(({ useRef, useState }) => {
    const b = useRef("button");
    const [state] = useState({ shown: false }, {});
    return {
      view: html(jsx("div", { children: jsx("button", { ref: b, present: state.bind.shown }) })),
      connect: ({ use }) => { use(b); },
    };
  });
  assert.throws(() => mount(S, host()), /の要素が見つかりません/);
});

test("子のスタンザの中の要素は、同じ番号の ref があっても、親の ref として引けない", () => {
  // 子の ref も 0 番なので、子の span にも data-ref="0" が付く。親の ref 0 はどこにも付いていない
  const Child = stanza(({ useRef }) => {
    const s = useRef("span");
    return { view: html(jsx("span", { ref: s, children: "c" })) };
  });
  const Parent = stanza(({ useRef }) => {
    const s = useRef("span");
    return {
      view: html(jsx("div", { children: jsx(Child, {}) })),
      connect: ({ use }) => { use(s); },
    };
  });
  assert.throws(() => mount(Parent, host()), /ref 0 の要素が見つかりません/);
});

test("親が同じ番号の ref を自分の要素に付けていれば、子の要素ではなく親の要素の取っ手が返る", () => {
  let childHandle: ElementHandle | undefined;
  let parentHandle: InputHandle | undefined;
  const Child = stanza(({ useRef }) => {
    const s = useRef("span");
    return {
      view: html(jsx("span", { ref: s, children: "c" })),
      connect: ({ use }) => { childHandle = use(s); },
    };
  });
  const Parent = stanza(({ useRef }) => {
    const f = useRef("input");
    return {
      // 子を先に置く: 絞り込みがないと、子の span が先に当たる
      view: html(jsx("div", { children: [jsx(Child, {}), jsx("input", { ref: f })] })),
      connect: ({ use }) => { parentHandle = use(f) as InputHandle; },
    };
  });
  const mounted = track(mount(Parent, host()));
  parentHandle!.value = "親";
  assert.equal((mounted.element.querySelector("input") as HTMLInputElement).value, "親");
  assert.equal(parentHandle!.contains(childHandle!), false);
})

/** 一覧:行ごとに <li><input ref=field /><button ref=del /></li>。島の行版は別に作る */
function listStanza() {
  const probe: { rows?: import("./index.ts").RowsLive; field?: import("./define.ts").RefHandle<"input">; del?: import("./define.ts").RefHandle<"button">; actions?: { set(items: { id: string; label: string }[]): void }; head?: ElementHandle } = {};
  const S = stanza(({ useState, useEach, useRef }) => {
    const [state, actions] = useState({ items: [{ id: "a", label: "A" }, { id: "b", label: "B" }] as { id: string; label: string }[] }, {
      set: (_st, items: { id: string; label: string }[]) => ({ items }),
    });
    const rows = useEach(state, st => st.items, item => item.id);
    const field = useRef("input");
    const del = useRef("button");
    const head = useRef("h1");
    probe.field = field;
    probe.del = del;
    return {
      view: html(jsx("div", { children: [
        jsx("h1", { ref: head, children: "見出し" }),
        jsx("ul", { children: rows.map(row => jsx("li", { children: [jsx("input", { ref: field }), jsx("button", { ref: del, children: row.bind.label })] })) }),
      ] })),
      connect: ({ use }) => {
        probe.rows = use(rows);
        probe.actions = use(actions);
        probe.head = use(head);
      },
    };
  });
  return { S, probe };
}

test("一覧の行の中の ref を use(ref) で引くと、use(rows).ref を案内する例外になる", () => {
  const S = stanza(({ useState, useEach, useRef }) => {
    const [state] = useState({ items: [{ id: "a" }] }, {});
    const rows = useEach(state, st => st.items, item => item.id);
    const field = useRef("input");
    return {
      view: html(jsx("ul", { children: rows.map(() => jsx("li", { children: jsx("input", { ref: field }) })) })),
      connect: ({ use }) => { use(field); },
    };
  });
  assert.throws(() => mount(S, host()), /ref 0 は一覧の行の中にあります。use\(rows\)\.ref\(key, 0\) で引きます/);
});

test("一覧の外の ref は、一覧があっても use(ref) で引ける", () => {
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  const h1 = mounted.element.querySelector("h1")!;
  assert.ok(probe.head);
  assert.equal(probe.head.contains(h1), true);
  assert.equal(probe.head.contains(mounted.element.querySelector("ul")), false);
  assert.ok(probe.rows);
});

test("use(rows).ref(key, ref) は、その行の中の要素の取っ手を返す", () => {
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  const handleA = probe.rows!.ref("a", probe.field!) as InputHandle;
  const handleB = probe.rows!.ref("b", probe.field!) as InputHandle;
  assert.notEqual(handleA, handleB);
  handleA.value = "入力A";
  handleB.value = "入力B";
  const inputs = [...mounted.element.querySelectorAll("li input")] as HTMLInputElement[];
  assert.deepEqual(inputs.map(i => i.value), ["入力A", "入力B"]);
  // 取っ手の focus は、その行の要素を動かす
  handleB.focus();
  assert.equal(document.activeElement, inputs[1]);
  assert.equal((probe.rows!.ref("a", probe.del!) as ElementHandle).contains(handleA), false);
});

test("use(rows).element(key) は行の根の取っ手を返し、その中の ref の取っ手を含む", () => {
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  const row = probe.rows!.element("a")!;
  const inA = probe.rows!.ref("a", probe.field!)!;
  const inB = probe.rows!.ref("b", probe.field!)!;
  assert.equal(row.contains(inA), true);
  assert.equal(row.contains(inB), false);
  assert.equal(mounted.element.querySelectorAll("li").length, 2);
});

test("存在しないキーと、空の一覧では、use(rows) は undefined を返す", () => {
  const { S, probe } = listStanza();
  track(mount(S, host()));
  assert.equal(probe.rows!.element("zzz"), undefined);
  assert.equal(probe.rows!.ref("zzz", probe.field!), undefined);
  probe.actions!.set([]);
  assert.equal(probe.rows!.element("a"), undefined);
  assert.equal(probe.rows!.ref("a", probe.field!), undefined);
});

test("一覧が変わると、use(rows) は新しい行と消えた行を反映する(前に取った rows を使い続けられる)", () => {
  const { S, probe } = listStanza();
  track(mount(S, host()));
  const rows = probe.rows!;
  const before = rows.element("a");
  assert.ok(before);
  probe.actions!.set([{ id: "b", label: "B" }, { id: "c", label: "C" }]);
  assert.equal(rows.element("a"), undefined);
  assert.ok(rows.element("c"));
  assert.ok(rows.ref("c", probe.field!));
});

test("キーが同じ行は描き直しても同じ要素で、取っ手も同じ", () => {
  const { S, probe } = listStanza();
  track(mount(S, host()));
  const before = probe.rows!.ref("b", probe.field!);
  probe.actions!.set([{ id: "b", label: "B 改" }, { id: "a", label: "A" }]);
  assert.equal(probe.rows!.ref("b", probe.field!), before);
});

test("use(rows).ref は、別のスタンザの ref を渡すと例外にする", () => {
  const { S, probe } = listStanza();
  track(mount(S, host()));
  let foreign: import("./define.ts").RefHandle<"input"> | undefined;
  const Other = stanza(({ useRef }) => {
    foreign = useRef("input");
    return { view: html(jsx("input", { ref: foreign })) };
  });
  track(mount(Other, host()));
  assert.throws(() => probe.rows!.ref("a", foreign!), /別のスタンザの ref です/);
});

test("keyOf(event) は、イベントが起きた行のキーを返し、行の外では undefined", () => {
  const log: Array<string | undefined> = [];
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  const ul = mounted.element.querySelector("ul")!;
  const abort = new AbortController();
  ul.addEventListener("click", e => { log.push(probe.rows!.keyOf(e)); }, { signal: abort.signal });
  mounted.element.querySelector("h1")!.addEventListener("click", e => { log.push(probe.rows!.keyOf(e)); }, { signal: abort.signal });
  const buttons = mounted.element.querySelectorAll("li button");
  click(buttons[1]!);
  click(buttons[0]!);
  click(mounted.element.querySelector("h1")!);
  assert.deepEqual(log, ["b", "a", undefined]);
  abort.abort();
});

test("keyOf(event, ref) は、その ref の中で起きたときだけキーを返す", () => {
  const log: Array<string | undefined> = [];
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  const ul = mounted.element.querySelector("ul")!;
  const abort = new AbortController();
  ul.addEventListener("click", e => { log.push(probe.rows!.keyOf(e, probe.del!)); }, { signal: abort.signal });
  const lis = mounted.element.querySelectorAll("li");
  click(lis[1]!.querySelector("button")!);      // del の中
  click(lis[1]!.querySelector("input")!);       // 同じ行の別の ref
  click(lis[0]!);                               // 行の根
  assert.deepEqual(log, ["b", undefined, undefined]);
  abort.abort();
});

test("keyOf(event, ref) は、別のスタンザの ref を渡すと例外にする", () => {
  const { S, probe } = listStanza();
  const mounted = track(mount(S, host()));
  let foreign: unknown;
  const Grab = stanza(({ useRef }) => {
    foreign = useRef("button");
    return { view: html(jsx("button", { ref: foreign as never })) };
  });
  track(mount(Grab, host()));
  const li = mounted.element.querySelector("li")!;
  const ev = new Event("click", { bubbles: true });
  li.dispatchEvent(ev);
  assert.throws(() => probe.rows!.keyOf(ev, foreign as never), /別のスタンザの ref です/);
});

// ---- 島 ----

test("Island の ref は、取っ手ではなく生の要素を返し、中は何を書いてもよい", () => {
  let el: IslandElement | undefined;
  const S = stanza(({ useRef }) => {
    const body = useRef(Island);
    return {
      view: html(jsx("div", { children: jsx(Island, { ref: body, class: "body" }) })),
      connect: ({ use }) => { el = use(body); },
    };
  });
  const mounted = track(mount(S, host()));
  const island = mounted.element.querySelector("[data-island]")!;
  assert.equal(el as unknown, island);
  assert.equal(island.children.length, 0);
  // 生の要素なので、取っ手にない操作ができる
  el!.appendChild(document.createElement("em"));
  assert.equal(island.querySelector("em") !== null, true);
  assert.equal(typeof el!.setTrustedHTML, "function");
  el!.setTrustedHTML("<b>太字</b>" as never);
  assert.equal(island.innerHTML, "<b>太字</b>");
});

test("Island を一覧の行の中に置いて use(island) すると、use(rows).ref を案内する例外になる", () => {
  const S = stanza(({ useState, useEach, useRef }) => {
    const [state] = useState({ items: [{ id: "a" }] }, {});
    const rows = useEach(state, st => st.items, item => item.id);
    const body = useRef(Island);
    return {
      view: html(jsx("ul", { children: rows.map(() => jsx("li", { children: jsx(Island, { ref: body }) })) })),
      connect: ({ use }) => { use(body); },
    };
  });
  assert.throws(() => mount(S, host()), /島 0 は一覧の行の中にあります。use\(rows\)\.ref\(key, 0\) で引きます/);
});

test("一覧の行の中の Island は、use(rows).ref(key, island) で生の要素として引ける", () => {
  let rows: import("./index.ts").RowsLive | undefined;
  let body: import("./index.ts").IslandRef | undefined;
  const S = stanza(({ useState, useEach, useRef }) => {
    const [state] = useState({ items: [{ id: "a" }, { id: "b" }] }, {});
    const each = useEach(state, st => st.items, item => item.id);
    body = useRef(Island);
    return {
      view: html(jsx("ul", { children: each.map(() => jsx("li", { children: jsx(Island, { ref: body! }) })) })),
      connect: ({ use }) => { rows = use(each); },
    };
  });
  const mounted = track(mount(S, host()));
  const islands = mounted.element.querySelectorAll("li [data-island]");
  const a = rows!.ref("a", body!)!;
  const b = rows!.ref("b", body!)!;
  assert.equal(a as unknown, islands[0]);
  assert.equal(b as unknown, islands[1]);
  assert.equal(typeof a.setTrustedHTML, "function");
  assert.equal(rows!.ref("zzz", body!), undefined);
});

test("Island の要素が view にないと、use で例外になる", () => {
  const S = stanza(({ useRef }) => {
    const body = useRef(Island);
    return {
      view: html(jsx("div", {})),
      connect: ({ use }) => { use(body); },
    };
  });
  assert.throws(() => mount(S, host()), /島 0 の要素が見つかりません/);
});

// ---- 他のスタンザのハンドル ----

test("別のスタンザのハンドル(ref、状態、アクション)を use すると例外になる", () => {
  const foreign: { ref?: import("./define.ts").RefHandle<"p">; state?: unknown; actions?: unknown } = {};
  const Owner = stanza(({ useRef, useState }) => {
    foreign.ref = useRef("p");
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    foreign.state = state;
    foreign.actions = actions;
    return { view: html(jsx("p", { ref: foreign.ref, children: state.bind.n })) };
  });
  track(mount(Owner, host()));
  for (const kind of ["ref", "state", "actions"] as const) {
    const Intruder = stanza(() => ({
      view: html(jsx("p", {})),
      connect: ({ use }) => { use(foreign[kind] as never); },
    }));
    assert.throws(() => mount(Intruder, host()), /別のスタンザ\(.*\)のハンドルを use しています/, kind);
  }
});

// ---- connect の外で use を呼ぶ ----

test("connect を抜けた後(イベントのリスナーの中)でも use でき、そのときの最新の状態が読める", () => {
  const seen: number[] = [];
  const S = stanza(({ useState, useRef }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b, onClick: actions.inc, children: state.bind.n })),
      connect: ({ use, signal }) => {
        use(b).addEventListener("click", () => { seen.push(use(state).get().n); }, { signal });
      },
    };
  });
  const mounted = track(mount(S, host()));
  click(mounted.element);
  click(mounted.element);
  // 取っ手のリスナー(button)は、委譲のハンドラ(document)より先に動く。1 回目は 0、2 回目は前のクリックの結果 1
  assert.deepEqual(seen, [0, 1]);
  assert.equal(mounted.element.textContent, "2");
});

test("connect を抜けた後の use(ref) は、connect の中と同じ取っ手を返す", () => {
  let inside: unknown;
  let later: (() => unknown) | undefined;
  const S = stanza(({ useRef }) => {
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use }) => { inside = use(b); later = () => use(b); },
    };
  });
  track(mount(S, host()));
  assert.equal(later!(), inside);
});

// ---- 開発時の見張り ----

/** connect の中で p を書く(書き方を渡す) */
function rogue(write: (el: HTMLElement) => void) {
  return stanza(({ useRef }) => {
    const p = useRef("p");
    return {
      view: html(jsx("p", { ref: p, children: "x" })),
      connect: ({ use, unsafeElement }) => { write(unsafeElement(use(p))); },
    };
  });
}

test("見張り:connect が属性を書くと、スタンザの ID つきで console.error に出て、数えられる", async () => {
  const errors = captureErrors();
  const mounted = track(mount(rogue(el => el.setAttribute("data-rogue", "1")), host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 1);
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), new RegExp(`\\[stanza\\] ${idOf(mounted)}: 描き直し以外で DOM が変わりました\\(属性 data-rogue\\)`));
  assert.equal(errors.calls[0]![1], mounted.element);
});

test("見張り:connect がテキストを書くと「テキスト」、子要素を足すと「子要素」として知らせる", async () => {
  const errors = captureErrors();
  track(mount(rogue(el => { (el.firstChild as Text).data = "y"; }), host()));
  track(mount(rogue(el => { el.append(document.createElement("i")); }), host()));
  await flush();
  assertDev();
  assert.equal(errors.calls.length, 2);
  assert.match(String(errors.calls[0]![0]), /\(テキスト\)/);
  assert.match(String(errors.calls[1]![0]), /\(子要素\)/);
  assert.equal(totalViolations(), 2);
});

test("見張り:書いた回数だけ数える。スタンザごとに別々に数える", async () => {
  captureErrors();
  const A = track(mount(rogue(el => { el.setAttribute("data-a", "1"); el.setAttribute("data-a", "2"); el.setAttribute("data-b", "1"); }), host()));
  const B = track(mount(rogue(el => el.setAttribute("data-c", "1")), host()));
  await flush();
  assertDev();
  const stats = devStats().violations;
  assert.notEqual(idOf(A), idOf(B));
  assert.equal(stats[idOf(A)], 3);
  assert.equal(stats[idOf(B)], 1);
});

test("見張り:イベントのリスナーなど、connect を抜けた後の書き込みも知らせる", async () => {
  const errors = captureErrors();
  const S = stanza(({ useRef }) => {
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b })),
      connect: ({ use, unsafeElement, signal }) => {
        use(b).addEventListener("click", () => { unsafeElement(use(b)).setAttribute("data-clicked", "1"); }, { signal });
      },
    };
  });
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
  click(mounted.element);
  await flush();
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-clicked/);
});

test("見張り:書き込みの直後にランタイムが描き直しても、その書き込みは数えられる(取りこぼさず、二重にも数えない)", async () => {
  captureErrors();
  const S = stanza(({ useState, useRef }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const b = useRef("button");
    return {
      view: html(jsx("button", { ref: b, children: state.bind.n })),
      connect: ({ use, unsafeElement, signal }) => {
        use(b).addEventListener("click", () => {
          unsafeElement(use(b)).setAttribute("data-w", "1");
          use(actions).inc();
        }, { signal });
      },
    };
  });
  const mounted = track(mount(S, host()));
  assertDev();
  click(mounted.element);
  await flush();
  assert.equal(mounted.element.textContent, "1");
  assert.equal(devStats().violations[idOf(mounted)], 1);
});

test("見張り:ランタイム自身の描き直し(束縛、属性、行の追加と削除)は数えない", async () => {
  const errors = captureErrors();
  const S = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ n: 0, items: [{ id: "a" }] as { id: string }[], on: false }, {
      inc: st => ({ ...st, n: st.n + 1, on: !st.on }),
      more: st => ({ ...st, items: [...st.items, { id: String(st.items.length) + "x" }] }),
      less: st => ({ ...st, items: st.items.slice(1) }),
    });
    const rows = useEach(state, st => st.items, item => item.id);
    return {
      view: html(jsx("div", { "data-active": state.bind.on, children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { id: "inc", onClick: actions.inc }),
        jsx("button", { id: "more", onClick: actions.more }),
        jsx("button", { id: "less", onClick: actions.less }),
        jsx("ul", { children: rows.map(() => jsx("li", { children: "行" })) }),
      ] })),
    };
  });
  const place = host();
  const mounted = track(mount(S, place));
  assertDev();
  click(place.querySelector("#inc")!);
  click(place.querySelector("#more")!);
  click(place.querySelector("#more")!);
  click(place.querySelector("#less")!);
  await flush();
  assert.equal(place.querySelectorAll("li").length, 2);
  assert.equal(place.querySelector("output")?.textContent, "1");
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
  assert.equal(devStats().violations[idOf(mounted)], undefined);
});

test("見張り:島の中の書き込みと島自身の属性は数えない。島の外の書き込みは数える", async () => {
  const errors = captureErrors();
  const S = stanza(({ useRef }) => {
    const body = useRef(Island);
    const p = useRef("p");
    return {
      view: html(jsx("div", { children: [jsx(Island, { ref: body }), jsx("p", { ref: p, children: "x" })] })),
      connect: ({ use, unsafeElement }) => {
        const island = use(body);
        island.append(document.createElement("section"));
        island.querySelector("section")!.setAttribute("data-lib", "1");
        island.setAttribute("contenteditable", "true");
        island.setTrustedHTML("<b>x</b>" as never);
        (island.firstChild as HTMLElement).append("text");
        unsafeElement(use(p)).setAttribute("data-outside", "1");
      },
    };
  });
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-outside/);
});

test("見張り:一覧の行の中の島の書き込みも数えない", async () => {
  captureErrors();
  const S = stanza(({ useState, useEach, useRef }) => {
    const [state] = useState({ items: [{ id: "a" }] }, {});
    const each = useEach(state, st => st.items, item => item.id);
    const body = useRef(Island);
    return {
      view: html(jsx("ul", { children: each.map(() => jsx("li", { children: jsx(Island, { ref: body }) })) })),
      connect: ({ use }) => { use(each).ref("a", body)!.append(document.createElement("i")); },
    };
  });
  track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
});

test("見張り:<dialog> と <details> の open は数えないが、ほかの属性は数える", async () => {
  const errors = captureErrors();
  const S = stanza(({ useRef }) => {
    const d = useRef("dialog");
    const t = useRef("details");
    return {
      view: html(jsx("div", { children: [jsx("dialog", { ref: d, children: "d" }), jsx("details", { ref: t, children: jsx("summary", { children: "s" }) })] })),
      connect: ({ use, unsafeElement }) => {
        use(d).showModal();
        use(d).close();
        use(d).showModal();
        unsafeElement(use(t)).setAttribute("open", "");
        unsafeElement(use(t)).removeAttribute("open");
        unsafeElement(use(d)).setAttribute("data-x", "1");
      },
    };
  });
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-x/);
});

test("見張り:open 属性でも、<dialog> と <details> 以外の要素は数える", async () => {
  captureErrors();
  track(mount(rogue(el => el.setAttribute("open", "")), host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 1);
});

test("見張り:子のスタンザの書き込みは、親ではなく子の ID で数える", async () => {
  captureErrors();
  let childId = "";
  const Child = rogue(el => { childId = el.closest("[data-stanza]")!.getAttribute("data-stanza")!; el.setAttribute("data-child", "1"); });
  const Parent = stanza(() => ({ view: html(jsx("div", { children: jsx(Child, {}) })) }));
  const mounted = track(mount(Parent, host()));
  await flush();
  assertDev();
  assert.notEqual(childId, idOf(mounted));
  assert.deepEqual(devStats().violations, { [childId]: 1 });
});

test("見張り:スタンザの外(置き場所の要素)への書き込みは数えない", async () => {
  const errors = captureErrors();
  const place = host();
  track(mount(rogue(() => {}), place));
  await flush();
  assertDev();
  place.setAttribute("data-outside", "1");
  place.append(document.createElement("em"));
  document.body.setAttribute("data-body", "1");
  await flush();
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("見張り:head への書き込み(開発サーバーが足すスタイルなど)は数えない", async () => {
  const errors = captureErrors();
  track(mount(rogue(() => {}), host()));
  await flush();
  assertDev();
  const style = document.createElement("style");
  document.head.append(style);
  style.remove();
  await flush();
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("見張り:vite-error-overlay を足すだけの変化は数えない", async () => {
  const errors = captureErrors();
  const mounted = track(mount(rogue(() => {}), host()));
  await flush();
  assertDev();
  mounted.element.append(document.createElement("vite-error-overlay"));
  await flush();
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("見張り:何も書かない connect は、数も console.error も出さない", async () => {
  const errors = captureErrors();
  track(mount(rogue(() => {}), host()));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("見張り:入力欄の value を取っ手で書くのは(属性ではなくプロパティなので)数えない", async () => {
  const errors = captureErrors();
  const S = stanza(({ useRef }) => {
    const f = useRef("input");
    return {
      view: html(jsx("input", { ref: f })),
      connect: ({ use }) => { use(f).value = "v"; use(f).focus(); },
    };
  });
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal((mounted.element as HTMLInputElement).value, "v");
  assert.equal(totalViolations(), 0);
  assert.equal(errors.calls.length, 0);
});

test("見張り:input イベントで入力しても(ブラウザが値を持つ)数えない", async () => {
  captureErrors();
  const S = stanza(({ useRef }) => {
    const f = useRef("input");
    return { view: html(jsx("input", { ref: f })) };
  });
  const mounted = track(mount(S, host()));
  input(mounted.element as HTMLInputElement, "abc");
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
});

test("renders:スタンザごとに、最初の描画と、状態が変わるたびの描き直しを数える", async () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("button", { onClick: actions.inc, children: state.bind.n })) };
  });
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  const id = idOf(mounted);
  assert.equal(devStats().renders[id], 1);
  click(mounted.element);
  click(mounted.element);
  assert.equal(devStats().renders[id], 3);
});

test("renders:同じ値への再設定(同じ参照を返すアクション)は描き直さず、数も増えない", async () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { keep: st => st });
    return { view: html(jsx("button", { onClick: actions.keep, children: state.bind.n })) };
  });
  const mounted = track(mount(S, host()));
  assertDev();
  click(mounted.element);
  click(mounted.element);
  assert.equal(devStats().renders[idOf(mounted)], 1);
});

test("renders:親が描き直しても、束縛の値が変わらない子は描き直さない", () => {
  const Child = stanza((_, props: import("./index.ts").Props<{ label: string }>) => ({ view: html(jsx("i", { children: props.bind.label })) }));
  let childId = "";
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0, label: "L" }, { inc: st => ({ ...st, n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx("button", { onClick: actions.inc, children: state.bind.n }), jsx(Child, { label: state.bind.label })] })),
    };
  });
  const place = host();
  const mounted = track(mount(Parent, place));
  assertDev();
  childId = place.querySelector("i")!.closest("[data-stanza]")!.getAttribute("data-stanza")!;
  const before = devStats().renders[childId];
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(devStats().renders[idOf(mounted)], 3);
  assert.equal(devStats().renders[childId], before);
});

test("renders:LiveValue の props が変わると、mount したスタンザが描き直され、数が増える", () => {
  const S = stanza((_, props: import("./index.ts").Props<{ title: string }>) => ({ view: html(jsx("h1", { children: props.bind.title })) }));
  const title = live("A");
  const mounted = track(mount(S, host(), { props: { title } }));
  assertDev();
  const before = devStats().renders[idOf(mounted)]!;
  title.set("B");
  assert.equal(mounted.element.textContent, "B");
  assert.equal(devStats().renders[idOf(mounted)], before + 1);
});

test("use(rows).ref(key, ref) は、行の根の要素そのものに付けた ref も引ける", () => {
  let rows: import("./index.ts").RowsLive | undefined;
  let rowRef: import("./define.ts").RefHandle<"li"> | undefined;
  const S = stanza(({ useState, useEach, useRef }) => {
    const [state] = useState({ items: [{ id: "a" }, { id: "b" }] }, {});
    const each = useEach(state, st => st.items, item => item.id);
    rowRef = useRef("li");
    return {
      view: html(jsx("ul", { children: each.map(() => jsx("li", { ref: rowRef!, children: "行" })) })),
      connect: ({ use }) => { rows = use(each); },
    };
  });
  track(mount(S, host()));
  const a = rows!.ref("a", rowRef!)!;
  const b = rows!.ref("b", rowRef!)!;
  assert.notEqual(a, b);
  assert.equal(a, rows!.element("a"));
  assert.equal(a.contains(b), false);
  assert.equal(rows!.ref("zzz", rowRef!), undefined);
});

test("見張り:描き直しの中で動く子の connect の書き込みは数え、直前のランタイムの書き込みは数えない", async () => {
  const errors = captureErrors();
  const Child = rogue(el => el.setAttribute("data-child", "1"));
  const Parent = stanza(({ useState }) => {
    const [state, actions] = useState({ open: false, n: 0 }, { go: st => ({ open: true, n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [
        jsx("button", { onClick: actions.go, children: state.bind.n }),
        jsx(Child, { present: state.bind.open }),
      ] })),
    };
  });
  const place = host();
  const mounted = track(mount(Parent, place));
  assertDev();
  click(place.querySelector("button")!);
  await flush();
  const childId = place.querySelector("p")!.closest("[data-stanza]")!.getAttribute("data-stanza")!;
  assert.deepEqual(devStats().violations, { [childId]: 1 });
  assert.equal(devStats().violations[idOf(mounted)], undefined);
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-child/);
});

test("見張り:subscribe のリスナーの中の書き込みも数える", async () => {
  const errors = captureErrors();
  const S = stanza(({ useState, useRef }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const p = useRef("p");
    return {
      view: html(jsx("div", { children: [jsx("button", { onClick: actions.inc }), jsx("p", { ref: p, children: state.bind.n })] })),
      connect: ({ use, unsafeElement, signal }) => {
        use(state).subscribe(() => { unsafeElement(use(p)).setAttribute("data-sub", "1"); }, { signal });
      },
    };
  });
  const place = host();
  const mounted = track(mount(S, place));
  await flush();
  assertDev();
  assert.equal(totalViolations(), 0);
  click(place.querySelector("button")!);
  await flush();
  assert.equal(devStats().violations[idOf(mounted)], 1);
  assert.match(String(errors.calls[0]![0]), /属性 data-sub/);
});

test("見張り:島の中に mount したスタンザの中は、島の中でも数える", async () => {
  const errors = captureErrors();
  const Inner = rogue(el => el.setAttribute("data-inner", "1"));
  let innerId = "";
  const S = stanza(({ useRef }) => {
    const body = useRef(Island);
    return {
      view: html(jsx("div", { children: jsx(Island, { ref: body }) })),
      connect: ({ use }) => {
        const m = track(mount(Inner, use(body) as unknown as Element));
        innerId = idOf(m);
      },
    };
  });
  const mounted = track(mount(S, host()));
  await flush();
  assertDev();
  assert.notEqual(innerId, "");
  assert.deepEqual(devStats().violations, { [innerId]: 1 });
  assert.equal(devStats().violations[idOf(mounted)], undefined);
  assert.match(String(errors.calls[0]![0]), /属性 data-inner/);
});

/** 行そのものが子のスタンザ(Row)。Row の ref も 0 番で、行の根に付く。親の ref 0 は行の外の <h1> */
function rowStanzaParent() {
  const probe: { rows?: import("./index.ts").RowsLive; head?: import("./define.ts").RefHandle<"h1">; useHead?: () => ElementHandle } = {};
  const Row = stanza(({ useRef }) => {
    const r = useRef("li");
    return { view: html(jsx("li", { ref: r, children: "行" })) };
  });
  const Parent = stanza(({ useState, useEach, useRef }) => {
    const [state] = useState({ items: [{ id: "a" }] }, {});
    const each = useEach(state, st => st.items, item => item.id);
    const h = useRef("h1");
    probe.head = h;
    return {
      view: html(jsx("div", { children: [jsx("h1", { ref: h, children: "見出し" }), jsx("ul", { children: each.map(() => jsx(Row, {})) })] })),
      connect: ({ use }) => { probe.rows = use(each); probe.useHead = () => use(h); },
    };
  });
  return { Parent, probe };
}

test("use(rows).ref(key, ref) は、行になっている子のスタンザの、同じ番号の ref を返さない", () => {
  const { Parent, probe } = rowStanzaParent();
  const mounted = track(mount(Parent, host()));
  assert.equal(mounted.element.querySelectorAll("li").length, 1);
  assert.equal(probe.rows!.ref("a", probe.head as never), undefined);
});

test("行になっている子のスタンザの ref が同じ番号でも、行の外の親の ref は use(ref) で引ける", () => {
  const { Parent, probe } = rowStanzaParent();
  const mounted = track(mount(Parent, host()));
  const head = probe.useHead!();
  assert.equal(head.contains(head), true);
  assert.equal(head.contains(mounted.element.querySelector("li")), false);
});

const watchChannel = createChannel("cwatch", { mode: oneOf(["a", "b"], { default: "a" }) });

test("見張り(createRoot):<Attach> に置いたスタンザの書き込みは数え、根が置いていない静的な部分への書き込みは数えない", async () => {
  captureErrors();
  const slot = host();
  slot.id = "slot";
  const untouched = host("main");   // index.html に手で書かれた、ルートが置いたのではない要素
  untouched.textContent = "静的";
  const Rogue = rogue(el => el.setAttribute("data-rogue", "1"));
  const App = folio(() => ({ view: html(jsx("body", { children: [jsx(Attach, { to: "#slot", children: jsx(Rogue, {}) })] })) }));
  track(createRoot(App, document.body));
  assertDev();
  await flush();
  const rogueId = document.querySelector("#slot [data-stanza]")!.getAttribute("data-stanza")!;
  assert.deepEqual(devStats().violations, { [rogueId]: 1 });
  // 静的な部分に外から書いても数えない
  untouched.setAttribute("data-x", "1");
  untouched.textContent = "書き換え";
  await flush();
  assert.deepEqual(devStats().violations, { [rogueId]: 1 });
});

test("見張り(createRoot):<html> の属性への書き込みは、チャネルの属性だけを根の ID で数える", async () => {
  captureErrors();
  const App = folio(({ useState }) => {
    const [state] = useState({ mode: "a" as "a" | "b" }, {});
    return {
      view: html(jsx("body", { children: jsx("p", { children: "x" }) })),
      channels: [watchChannel.from(state, st => ({ mode: st.mode }))],
    };
  });
  track(createRoot(App, document.body));
  assertDev();
  await flush();
  assert.deepEqual(devStats().violations, {});
  document.documentElement.setAttribute("data-unrelated", "1");
  await flush();
  assert.deepEqual(devStats().violations, {});
  document.documentElement.setAttribute("data-cwatch-mode", "b");
  await flush();
  const rootId = document.body.getAttribute("data-stanza")!;
  assert.deepEqual(devStats().violations, { [rootId]: 1 });
});

// ---- 取っ手で value を書けない input(RULES.md 8 章) ----

/** <input type=…> を 1 つ持ち、connect で取っ手を取り出すスタンザ。value 属性は attrs で渡す */
function field(type: string | undefined, attrs: Record<string, unknown> = {}) {
  const probe: { handle?: InputHandle } = {};
  const S = stanza(({ useRef }) => {
    const f = useRef("input");
    return {
      view: html(jsx("div", { children: jsx("input", { ref: f, ...(type === undefined ? {} : { type }), ...attrs }) })),
      connect: ({ use }) => { probe.handle = use(f); },
    };
  });
  return { S, probe };
}

test("見張り:checkbox の value を connect で取っ手に書くと例外になり、見張りは鳴らない", async () => {
  captureErrors();
  // 見張りを先に動かしておく(下の mount は例外で終わる)
  track(mount(field("text").S, host()));
  assertDev();
  const S = stanza(({ useRef }) => {
    const f = useRef("input");
    return {
      view: html(jsx("input", { ref: f, type: "checkbox" })),
      connect: ({ use }) => { use(f).value = "abc"; },
    };
  });
  const place = host();
  assert.throws(() => mount(S, place), /<input type="checkbox"> の value は、取っ手では書けません.*JSX の属性.*checked/);
  assert.equal(place.children.length, 0);
  await flush();
  assert.equal(totalViolations(), 0);
});

for (const type of ["checkbox", "radio", "hidden", "button", "submit", "reset", "image", "file"]) {
  test(`input type=${type} の value は、取っ手で書くと例外になり、値も属性も変わらない(読むことはできる)`, async () => {
    captureErrors();
    const { S, probe } = field(type, type === "file" ? {} : { value: "first" });
    const mounted = track(mount(S, host()));
    assertDev();
    const el = mounted.element.querySelector("input")!;
    const before = el.getAttribute("value");
    assert.throws(() => { probe.handle!.value = "abc"; }, new RegExp(`<input type="${type}"> の value は、取っ手では書けません`));
    assert.equal(el.getAttribute("value"), before);
    if (type !== "file") assert.equal(probe.handle!.value, "first");
    await flush();
    assert.equal(totalViolations(), 0);
  });
}

test("type を大文字で書いた checkbox でも、value は取っ手で書けず、値も属性も変わらない(見張りは鳴らない)", async () => {
  captureErrors();
  const { S, probe } = field("CHECKBOX", { value: "first" });
  const mounted = track(mount(S, host()));
  assertDev();
  const el = mounted.element.querySelector("input")!;
  assert.throws(() => { probe.handle!.value = "abc"; }, /<input type="checkbox"> の value は、取っ手では書けません/);
  assert.equal(el.getAttribute("value"), "first");
  assert.equal(probe.handle!.value, "first");
  await flush();
  assert.equal(totalViolations(), 0);
});

test("type を状態から束縛した欄は、書くたびにいまの type で判定する(text のときは書け、checkbox に変わった後は例外になる)", async () => {
  captureErrors();
  const probe: { handle?: InputHandle; toggle?: () => void } = {};
  const S = stanza(({ useState, useRef }) => {
    const [state, actions] = useState({ t: "text" }, { toggle: st => ({ t: st.t === "text" ? "checkbox" : "text" }) });
    const f = useRef("input");
    return {
      view: html(jsx("div", { children: jsx("input", { ref: f, type: state.bind.t }) })),
      connect: ({ use }) => { probe.handle = use(f); probe.toggle = use(actions).toggle; },
    };
  });
  const mounted = track(mount(S, host()));
  assertDev();
  const el = mounted.element.querySelector("input")!;
  probe.handle!.value = "abc";
  assert.equal(el.value, "abc");
  probe.toggle!();
  assert.equal(el.getAttribute("type"), "checkbox");
  assert.throws(() => { probe.handle!.value = "xyz"; }, /<input type="checkbox"> の value は、取っ手では書けません/);
  assert.equal(el.hasAttribute("value"), false);
  probe.toggle!();
  probe.handle!.value = "again";
  assert.equal(el.value, "again");
  await flush();
  assert.equal(totalViolations(), 0);
});

test("checkbox の checked は、取っ手で書ける(見張りは鳴らない)", async () => {
  captureErrors();
  const { S, probe } = field("checkbox", { value: "on" });
  const mounted = track(mount(S, host()));
  assertDev();
  probe.handle!.checked = true;
  assert.equal(mounted.element.querySelector("input")!.checked, true);
  await flush();
  assert.equal(totalViolations(), 0);
});

for (const type of [undefined, "text", "search", "email", "number", "password"]) {
  test(`input${type ? ` type=${type}` : "(type なし)"} の value は、従来どおり取っ手で書ける(見張りは鳴らない)`, async () => {
    captureErrors();
    const { S, probe } = field(type);
    const mounted = track(mount(S, host()));
    assertDev();
    const text = type === "number" ? "42" : "abc";
    probe.handle!.value = text;
    assert.equal(mounted.element.querySelector("input")!.value, text);
    assert.equal(probe.handle!.value, text);
    await flush();
    assert.equal(totalViolations(), 0);
  });
}

test("textarea と select の value は、従来どおり取っ手で書ける(見張りは鳴らない)", async () => {
  captureErrors();
  const probe: { area?: TextFieldHandle; choice?: SelectHandle } = {};
  const S = stanza(({ useRef }) => {
    const area = useRef("textarea");
    const choice = useRef("select");
    return {
      view: html(jsx("div", { children: [
        jsx("textarea", { ref: area }),
        jsx("select", { ref: choice, children: [jsx("option", { value: "a", children: "A" }), jsx("option", { value: "b", children: "B" })] }),
      ] })),
      connect: ({ use }) => { probe.area = use(area); probe.choice = use(choice); },
    };
  });
  const mounted = track(mount(S, host()));
  assertDev();
  probe.area!.value = "本文";
  probe.choice!.value = "b";
  assert.equal(mounted.element.querySelector("textarea")!.value, "本文");
  assert.equal(mounted.element.querySelector("select")!.value, "b");
  await flush();
  assert.equal(totalViolations(), 0);
});
