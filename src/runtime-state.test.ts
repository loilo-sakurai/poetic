// 状態・束縛・派生(RULES.md 4〜5 章)。testing/dom.ts を最初に import する
import { assertDev, captureErrors, click, devStats, flush, host, input, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { stanza, html } from "./index.ts";
import { mount } from "./testing/mount.ts";
import type { Props } from "./index.ts";
import { jsx } from "./jsx-runtime.ts";

/** fn の間に出た例外(投げられたもの、window の error イベント、console.error)の文面を集める。イベントの中の例外は happy-dom が window に回す */
function collectErrors(fn: () => void, errors: { calls: unknown[][] }): string {
  const out: string[] = [];
  const onError = (e: Event) => { const ev = e as ErrorEvent; out.push(String(ev.error ?? ev.message)); };
  window.addEventListener("error", onError);
  try { fn(); } catch (e) { out.push(String(e)); }
  finally { window.removeEventListener("error", onError); }
  out.push(...errors.calls.map(c => c.map(String).join(" ")));
  return out.join("\n");
}

const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent;

test("アクションが新しい状態を返すと、テキストの束縛が同期で変わる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("button", { onClick: actions.inc, children: "+" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  assert.equal(text(place, "output"), "0");
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "1");
});

test("文字列・数値・真偽値の束縛が、テキストに文字列として出る", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ s: "a", n: 0, b: false }, { go: () => ({ s: "文字", n: 42, b: true }) });
    return { view: html(jsx("div", { children: [
      jsx("i", { children: state.bind.s }),
      jsx("b", { children: state.bind.n }),
      jsx("u", { children: state.bind.b }),
      jsx("button", { onClick: actions.go, children: "go" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  assert.deepEqual([text(place, "i"), text(place, "b"), text(place, "u")], ["a", "0", "false"]);
  click(place.querySelector("button")!);
  assert.deepEqual([text(place, "i"), text(place, "b"), text(place, "u")], ["文字", "42", "true"]);
});

test("null / undefined をテキストに束縛すると空になる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ v: "x" as string | null | undefined }, {
      none: () => ({ v: null }), undef: () => ({ v: undefined }), set: () => ({ v: "y" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.v }),
      jsx("button", { id: "a", onClick: actions.none, children: "a" }),
      jsx("button", { id: "b", onClick: actions.undef, children: "b" }),
      jsx("button", { id: "c", onClick: actions.set, children: "c" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  assert.equal(text(place, "output"), "x");
  click(place.querySelector("#a")!);
  assert.equal(text(place, "output"), "");
  click(place.querySelector("#c")!);
  assert.equal(text(place, "output"), "y");
  click(place.querySelector("#b")!);
  assert.equal(text(place, "output"), "");
});

test("属性の束縛:値が変わると属性が書き換わる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ title: "one", tab: 1 }, { next: () => ({ title: "two", tab: 2 }) });
    return { view: html(jsx("div", { children: jsx("button", { title: state.bind.title, tabindex: state.bind.tab, onClick: actions.next, children: "x" }) })) };
  });
  const place = host();
  track(mount(S, place));
  const button = place.querySelector("button")!;
  assert.equal(button.getAttribute("title"), "one");
  assert.equal(button.getAttribute("tabindex"), "1");
  click(button);
  assert.equal(button.getAttribute("title"), "two");
  assert.equal(button.getAttribute("tabindex"), "2");
});

test("真偽値属性:true で空の属性が付き、false で外れる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ off: false }, { toggle: st => ({ off: !st.off }) });
    return { view: html(jsx("div", { children: [
      jsx("input", { id: "i", disabled: state.bind.off }),
      jsx("button", { onClick: actions.toggle, children: "t" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("#i")!;
  assert.equal(el.hasAttribute("disabled"), false);
  click(place.querySelector("button")!);
  assert.equal(el.getAttribute("disabled"), "");
  click(place.querySelector("button")!);
  assert.equal(el.hasAttribute("disabled"), false);
});

test("null / undefined を属性に束縛すると、属性が外れる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ v: "a" as string | null | undefined }, {
      none: () => ({ v: null }), undef: () => ({ v: undefined }), set: () => ({ v: "b" }),
    });
    return { view: html(jsx("div", { children: [
      jsx("p", { title: state.bind.v, children: "p" }),
      jsx("button", { id: "a", onClick: actions.none, children: "a" }),
      jsx("button", { id: "b", onClick: actions.undef, children: "b" }),
      jsx("button", { id: "c", onClick: actions.set, children: "c" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const p = place.querySelector("p")!;
  assert.equal(p.getAttribute("title"), "a");
  click(place.querySelector("#a")!);
  assert.equal(p.hasAttribute("title"), false);
  click(place.querySelector("#c")!);
  assert.equal(p.getAttribute("title"), "b");
  click(place.querySelector("#b")!);
  assert.equal(p.hasAttribute("title"), false);
});

test("aria-* と data-* は真偽値を \"true\" / \"false\" の文字列にし、null で外れる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ on: false as boolean | null }, { go: () => ({ on: true }), none: () => ({ on: null }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { "aria-pressed": state.bind.on, "data-active": state.bind.on, children: "p" }),
      jsx("button", { id: "go", onClick: actions.go, children: "g" }),
      jsx("button", { id: "none", onClick: actions.none, children: "n" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const p = place.querySelector("p")!;
  assert.equal(p.getAttribute("aria-pressed"), "false");
  assert.equal(p.getAttribute("data-active"), "false");
  click(place.querySelector("#go")!);
  assert.equal(p.getAttribute("aria-pressed"), "true");
  assert.equal(p.getAttribute("data-active"), "true");
  click(place.querySelector("#none")!);
  assert.equal(p.hasAttribute("aria-pressed"), false);
  assert.equal(p.hasAttribute("data-active"), false);
});

test("数値の 0 は属性に \"0\" と出る(偽値として外れない)", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 5 }, { zero: () => ({ n: 0 }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { "data-n": state.bind.n, children: "p" }),
      jsx("button", { onClick: actions.zero, children: "z" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("p")!.getAttribute("data-n"), "0");
});

test("href の束縛は、許可されない URL だと属性が外れる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ url: "/ok" }, { bad: () => ({ url: "javascript:alert(1)" }), good: () => ({ url: "https://example.com/" }) });
    return { view: html(jsx("div", { children: [
      jsx("a", { href: state.bind.url, children: "a" }),
      jsx("button", { id: "bad", onClick: actions.bad, children: "b" }),
      jsx("button", { id: "good", onClick: actions.good, children: "g" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const a = place.querySelector("a")!;
  assert.equal(a.getAttribute("href"), "/ok");
  click(place.querySelector("#bad")!);
  assert.equal(a.hasAttribute("href"), false);
  click(place.querySelector("#good")!);
  assert.equal(a.getAttribute("href"), "https://example.com/");
});

test("引数つきのアクションは .with(束縛) で値を渡せる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 1, total: 0 }, { add: (st, by: number) => ({ ...st, total: st.total + by }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.total }),
      jsx("button", { onClick: actions.add.with(state.bind.n), children: "add" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "2");
});

test("同じ参照を返すアクションは、描き直しも subscribe の通知もしない", () => {
  const errors = captureErrors();
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { noop: st => st, inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { id: "noop", onClick: actions.noop, children: "n" }),
        jsx("button", { id: "inc", onClick: actions.inc, children: "i" }),
      ] })),
      connect: ({ use, signal }) => {
        use(state).subscribe(() => { calls++; }, { signal });
      },
    };
  });
  let calls = 0;
  const place = host();
  track(mount(S, place));
  const out = place.querySelector("output")!;
  click(place.querySelector("#noop")!);
  assert.equal(calls, 0);
  click(place.querySelector("#inc")!);
  assert.equal(calls, 1);
  // 描き直されたかは、束縛の先を外から書き換えて、残るかで確かめる
  out.textContent = "手で書いた";
  click(place.querySelector("#noop")!);
  assert.equal(calls, 1);
  assert.equal(out.textContent, "手で書いた");
  click(place.querySelector("#inc")!);
  assert.equal(out.textContent, "2");
  // 手で書き換えたのは意図した違反。見張りは(DEV なら)知らせるが、数は問わない
  errors.restore();
});

test("同じ値の新しいオブジェクトを返したら、描き直して通知する(参照で比べる)", () => {
  let calls = 0;
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { again: st => ({ ...st }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.again, children: "a" }),
      ] })),
      connect: ({ use, signal }) => { use(state).subscribe(() => { calls++; }, { signal }); },
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(calls, 1);
  assert.equal(text(place, "output"), "0");
});

test(".is(値) の束縛は、一致で true になり、真偽値属性とテキストに使える", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ kind: "doc" as "doc" | "image" }, { toImage: () => ({ kind: "image" as const }), toDoc: () => ({ kind: "doc" as const }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { id: "isdoc", hidden: state.bind.kind.is("image"), "data-doc": state.bind.kind.is("doc"), children: "p" }),
      jsx("button", { id: "img", onClick: actions.toImage, children: "i" }),
      jsx("button", { id: "doc", onClick: actions.toDoc, children: "d" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const p = place.querySelector("#isdoc")!;
  assert.equal(p.hasAttribute("hidden"), false);
  assert.equal(p.getAttribute("data-doc"), "true");
  click(place.querySelector("#img")!);
  assert.equal(p.hasAttribute("hidden"), true);
  assert.equal(p.getAttribute("data-doc"), "false");
  click(place.querySelector("#doc")!);
  assert.equal(p.hasAttribute("hidden"), false);
});

test(".not() の束縛は真偽を反転し、.not().not() は元に戻る", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ open: false }, { toggle: st => ({ open: !st.open }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { id: "closed", hidden: state.bind.open.not(), children: "p" }),
      jsx("p", { id: "again", hidden: state.bind.open.not().not(), children: "q" }),
      jsx("button", { onClick: actions.toggle, children: "t" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  assert.equal(place.querySelector("#closed")!.hasAttribute("hidden"), true);
  assert.equal(place.querySelector("#again")!.hasAttribute("hidden"), false);
  click(place.querySelector("button")!);
  assert.equal(place.querySelector("#closed")!.hasAttribute("hidden"), false);
  assert.equal(place.querySelector("#again")!.hasAttribute("hidden"), true);
});

test(".is() の比べた束縛に .is() を重ねると例外になる", () => {
  const Bad = stanza(({ useState }) => {
    const [state] = useState({ kind: "a" }, { x: st => st });
    return { view: html(jsx("div", { hidden: (state.bind.kind.is("a") as never as { is(v: boolean): never }).is(true), children: "x" })) };
  });
  assert.throws(() => mount(Bad, host()), /is\(…\) は束縛そのものに付けます/);
});

test("入れ子のキー:state.bind.a.bind.b で入れ子の値に束縛できる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ doc: { title: "t0", meta: { pages: 1 } } }, {
      rename: st => ({ doc: { ...st.doc, title: "t1" } }),
      grow: st => ({ doc: { ...st.doc, meta: { pages: st.doc.meta.pages + 1 } } }),
    });
    return { view: html(jsx("div", { children: [
      jsx("h1", { children: state.bind.doc.bind.title }),
      jsx("output", { children: state.bind.doc.bind.meta.bind.pages }),
      jsx("button", { id: "r", onClick: actions.rename, children: "r" }),
      jsx("button", { id: "g", onClick: actions.grow, children: "g" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  assert.equal(text(place, "h1"), "t0");
  assert.equal(text(place, "output"), "1");
  click(place.querySelector("#r")!);
  click(place.querySelector("#g")!);
  assert.equal(text(place, "h1"), "t1");
  assert.equal(text(place, "output"), "2");
});

test("状態にないキーの束縛は、定義のときに例外になる", () => {
  const Bad = stanza(({ useState }) => {
    const [state] = useState({ n: 0 }, { x: st => st });
    return { view: html(jsx("div", { children: (state.bind as never as Record<string, never>).nope })) };
  });
  assert.throws(() => mount(Bad, host()), /状態にキー nope はありません/);
});

test("useState に初期値だけ渡すと例外になる", () => {
  const Bad = stanza(({ useState }) => {
    (useState as never as (v: object) => void)({ n: 0 });
    return { view: html(jsx("div", {})) };
  });
  assert.throws(() => mount(Bad, host()), /useState には初期値とアクションを渡します/);
});

test("useDerive の値を束縛でき、状態が変わると再計算される", () => {
  let runs = 0;
  const S = stanza(({ useState, useDerive }) => {
    const [state, actions] = useState({ first: "A", last: "B", next: "Long" }, { setFirst: (st, first: string) => ({ ...st, first }) });
    const view = useDerive(state, st => { runs++; return { full: `${st.first} ${st.last}`, long: st.first.length > 1 }; });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: view.bind.full }),
      jsx("p", { "data-long": view.bind.long, hidden: view.bind.long.not(), children: "p" }),
      jsx("button", { onClick: actions.setFirst.with(state.bind.next), children: "go" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  assert.equal(text(place, "output"), "A B");
  assert.equal(place.querySelector("p")!.hasAttribute("hidden"), true);
  const before = runs;
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "Long B");
  assert.equal(place.querySelector("p")!.getAttribute("data-long"), "true");
  assert.equal(place.querySelector("p")!.hasAttribute("hidden"), false);
  // 再計算の回数(キャッシュの有無)は仕様にないので固定しない。DOM が最新になることだけを見る
  void before;
});

test("useDerive の値は .with(束縛) の引数にも使える", () => {
  const S = stanza(({ useState, useDerive }) => {
    const [state, actions] = useState({ n: 2, log: "" }, { say: (st, v: string) => ({ ...st, log: v }), bump: st => ({ ...st, n: st.n + 1 }) });
    const view = useDerive(state, st => ({ label: `n=${st.n}` }));
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.log }),
      jsx("button", { id: "say", onClick: actions.say.with(view.bind.label), children: "s" }),
      jsx("button", { id: "bump", onClick: actions.bump, children: "b" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("#bump")!);
  click(place.querySelector("#say")!);
  assert.equal(text(place, "output"), "n=3");
});

test("use(useDerive) は get で今の値を返し、浅く比べて変わったときだけ subscribe が呼ばれる", () => {
  const seen: Array<{ big: boolean }> = [];
  let first: unknown;
  const S = stanza(({ useState, useDerive }) => {
    const [state, actions] = useState({ n: 0 }, { set: (_, { n }: { n: number }) => ({ n }) });
    const view = useDerive(state, st => ({ big: st.n >= 10 }));
    return {
      view: html(jsx("div", { children: [
        jsx("button", { id: "a", onClick: actions.set.with({ n: 5 }), children: "a" }),
        jsx("button", { id: "b", onClick: actions.set.with({ n: 20 }), children: "b" }),
        jsx("button", { id: "c", onClick: actions.set.with({ n: 30 }), children: "c" }),
        jsx("output", { children: view.bind.big }),
      ] })),
      connect: ({ use, signal }) => {
        first = use(view).get();
        use(view).subscribe(v => seen.push(v), { signal });
      },
    };
  });
  const place = host();
  track(mount(S, place));
  assert.deepEqual(first, { big: false });
  click(place.querySelector("#a")!);
  assert.deepEqual(seen, []);
  click(place.querySelector("#b")!);
  assert.deepEqual(seen, [{ big: true }]);
  click(place.querySelector("#c")!);
  assert.deepEqual(seen, [{ big: true }]);
});

test("use(useDerive).subscribe は signal の中断で解除される", () => {
  const seen: number[] = [];
  const ac = new AbortController();
  const S = stanza(({ useState, useDerive }) => {
    const [state, actions] = useState({ n: 0 }, { set: (_, { n }: { n: number }) => ({ n }) });
    const view = useDerive(state, st => ({ big: st.n >= 10 }));
    return {
      view: html(jsx("div", { children: [
        jsx("button", { id: "b", onClick: actions.set.with({ n: 20 }), children: "b" }),
        jsx("button", { id: "s", onClick: actions.set.with({ n: 1 }), children: "s" }),
      ] })),
      connect: ({ use }) => { use(view).subscribe(v => seen.push(v.big ? 1 : 0), { signal: ac.signal }); },
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("#b")!);
  assert.deepEqual(seen, [1]);
  ac.abort();
  click(place.querySelector("#s")!);
  click(place.querySelector("#b")!);
  assert.deepEqual(seen, [1]);
});

test("connect の use(state).get() は今の値を返し、読むだけで set はない", () => {
  let api!: { get(): { n: number }; subscribe: unknown };
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 7 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("button", { onClick: actions.inc, children: "+" })),
      connect: ({ use }) => { api = use(state); },
    };
  });
  const place = host();
  track(mount(S, place));
  assert.deepEqual(api.get(), { n: 7 });
  click(place.querySelector("button")!);
  assert.deepEqual(api.get(), { n: 8 });
  // @ts-expect-error use(state) に set はない
  assert.equal(api.set, undefined);
  assert.throws(() => { (api as { set?: unknown }).set = () => {}; });
});

test("subscribe は登録時には呼ばれず、描き終えてから最後の値で呼ばれる", () => {
  const log: string[] = [];
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.inc, children: "+" }),
      ] })),
      connect: ({ use, signal }) => {
        use(state).subscribe(({ n }) => log.push(`${n}@${document.querySelector("output")?.textContent}`), { signal });
        assert.deepEqual(log, []);
      },
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["1@1", "2@2"]);
});

test("subscribe の中でアクションを呼んで状態を変えると、入れ子で通知され、DOM は最後の値に揃う", () => {
  const log: number[] = [];
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { set: (_, { n }: { n: number }) => ({ n }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.set.with({ n: 1 }), children: "go" }),
      ] })),
      connect: ({ use, signal }) => {
        const api = use(state);
        const act = use(actions);
        api.subscribe(({ n }) => { log.push(n); if (n === 1) act.set({ n: 2 }); }, { signal });
      },
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "2");
  assert.deepEqual(log, [1, 2]);
});

test("subscribe は signal の中断で解除され、返り値の関数でも解除できる", () => {
  const log: string[] = [];
  let ctl!: AbortController;
  let off!: () => void;
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("button", { onClick: actions.inc, children: "+" })),
      connect: ({ use }) => {
        ctl = new AbortController();
        use(state).subscribe(() => log.push("signal"), { signal: ctl.signal });
        off = use(state).subscribe(() => log.push("off"));
      },
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["signal", "off"]);
  ctl.abort();
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["signal", "off", "off"]);
  off();
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["signal", "off", "off"]);
});

test("connect から use(actions) でアクションを呼ぶと、DOM が同期で変わる", () => {
  const seen: Array<[string | null, number]> = [];
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { add: (st, by: number) => ({ n: st.n + by }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { children: "x" }),
      ] })),
      connect: ({ use, signal }) => {
        const act = use(actions);
        place.querySelector("button")!.addEventListener("click", () => {
          act.add(5);
          seen.push([place.querySelector("output")!.textContent, use(state).get().n]);
        }, { signal });
      },
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "5");
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "10");
  assert.deepEqual(seen, [["5", 5], ["10", 10]]);
});

test("1 つのイベントでアクションを何度呼んでも、毎回 DOM は揃う", () => {
  const seen: string[] = [];
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { children: "x" }),
      ] })),
      connect: ({ use, signal }) => {
        const act = use(actions);
        place.querySelector("button")!.addEventListener("click", () => {
          for (let i = 0; i < 3; i++) { act.inc(); seen.push(place.querySelector("output")!.textContent!); }
        }, { signal });
      },
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.deepEqual(seen, ["1", "2", "3"]);
});

test("useState を 2 つ書いて同じ名前のアクションがあっても、それぞれ自分の状態を変える(W23)", () => {
  const S = stanza(({ useState }) => {
    const [a, actionsA] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const [b, actionsB] = useState({ n: 100 }, { inc: st => ({ n: st.n + 10 }) });
    return { view: html(jsx("div", { children: [
      jsx("i", { children: a.bind.n }),
      jsx("b", { children: b.bind.n }),
      jsx("button", { id: "a", onClick: actionsA.inc, children: "a" }),
      jsx("button", { id: "b", onClick: actionsB.inc, children: "b" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("#a")!);
  assert.deepEqual([text(place, "i"), text(place, "b")], ["1", "100"]);
  click(place.querySelector("#b")!);
  click(place.querySelector("#b")!);
  assert.deepEqual([text(place, "i"), text(place, "b")], ["1", "120"]);
});

test("同じ名前のアクションは connect の use(actions) でも、それぞれ自分の状態につながる(W23)", () => {
  const S = stanza(({ useState }) => {
    const [a, actionsA] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const [b, actionsB] = useState({ n: 100 }, { inc: st => ({ n: st.n + 10 }) });
    return {
      view: html(jsx("div", { children: [jsx("i", { children: a.bind.n }), jsx("b", { children: b.bind.n })] })),
      connect: ({ use }) => { use(actionsB).inc(); use(actionsA).inc(); use(actionsA).inc(); },
    };
  });
  const place = host();
  track(mount(S, place));
  assert.deepEqual([text(place, "i"), text(place, "b")], ["2", "110"]);
});

test("2 つの状態の購読は、変わった方だけ通知される", () => {
  const log: string[] = [];
  const S = stanza(({ useState }) => {
    const [a, actionsA] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const [b] = useState({ m: 0 }, { noop: st => st });
    return {
      view: html(jsx("button", { onClick: actionsA.inc, children: "a" })),
      connect: ({ use, signal }) => {
        use(a).subscribe(() => log.push("a"), { signal });
        use(b).subscribe(() => log.push("b"), { signal });
      },
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.deepEqual(log, ["a"]);
});

test("同じスタンザの別のインスタンスは、状態を共有しない", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { children: state.bind.n }),
      jsx("button", { onClick: actions.inc, children: "+" }),
    ] })) };
  });
  const p1 = host(), p2 = host();
  track(mount(S, p1));
  track(mount(S, p2));
  click(p1.querySelector("button")!);
  click(p1.querySelector("button")!);
  assert.equal(text(p1, "output"), "2");
  assert.equal(text(p2, "output"), "0");
});

test("初期値は定義の中の元オブジェクトと切り離され、インスタンスごとに初期値から始まる", () => {
  const initial = { list: [1] };
  let got!: { list: number[] };
  const S = stanza(({ useState }) => {
    const [state, actions] = useState(initial, { push: st => ({ list: [...st.list, st.list.length + 1] }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.list }),
        jsx("button", { onClick: actions.push, children: "+" }),
      ] })),
      connect: ({ use }) => { got = use(state).get(); },
    };
  });
  const p1 = host();
  track(mount(S, p1));
  assert.notStrictEqual(got, initial);
  assert.notStrictEqual(got.list, initial.list);
  got.list.push(99);   // 状態を直接いじっても、定義の初期値は汚れない
  click(p1.querySelector("button")!);
  assert.deepEqual(initial, { list: [1] });
  const p2 = host();
  track(mount(S, p2));
  assert.equal(text(p2, "output"), "1");
});

test("止めた後のアクションは DOM にも購読にも影響しない", () => {
  let calls = 0;
  let api!: { inc(): void };
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.inc, children: "+" })] })),
      connect: ({ use }) => {
        api = use(actions);
        use(state).subscribe(() => { calls++; });
      },
    };
  });
  const place = host();
  const m = mount(S, place);
  const output = place.querySelector("output")!;
  m.stop();
  api.inc();
  assert.equal(output.textContent, "0");
  assert.equal(calls, 0);
});

test("focus の束縛が false から true になると、その要素へフォーカスが移る", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ on: false }, { on: () => ({ on: true }), off: () => ({ on: false }) });
    return { view: html(jsx("div", { children: [
      jsx("input", { id: "f", focus: state.bind.on }),
      jsx("button", { id: "on", onClick: actions.on, children: "on" }),
      jsx("button", { id: "off", onClick: actions.off, children: "off" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const el = place.querySelector("#f") as HTMLElement;
  assert.notEqual(document.activeElement, el);
  assert.equal(el.hasAttribute("focus"), false);
  click(place.querySelector("#on")!);
  assert.equal(document.activeElement, el);
  // true→true(新しい参照)では動かさない
  const onBtn = place.querySelector("#on") as HTMLElement;
  onBtn.focus();
  assert.equal(document.activeElement, onBtn);
  click(onBtn);
  assert.equal(document.activeElement, onBtn);
  // false に戻しても動かさない。再び false→true で戻る
  click(place.querySelector("#off")!);
  assert.equal(document.activeElement, onBtn);
  click(onBtn);
  assert.equal(document.activeElement, el);
});

test("focus の束縛が最初から true でも、最初の描画ではフォーカスを動かさない", () => {
  const S = stanza(({ useState }) => {
    const [state] = useState({ on: true }, { x: st => st });
    return { view: html(jsx("div", { children: jsx("input", { id: "f", focus: state.bind.on }) })) };
  });
  const place = host();
  track(mount(S, place));
  assert.notEqual(document.activeElement, place.querySelector("#f"));
});

test("すでに中にフォーカスがあれば、focus の束縛でも動かさない", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ on: false }, { on: () => ({ on: true }) });
    return { view: html(jsx("div", { id: "box", tabindex: -1, focus: state.bind.on, children: [
      jsx("input", { id: "inner" }),
      jsx("button", { onClick: actions.on, children: "on" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const inner = place.querySelector("#inner") as HTMLElement;
  inner.focus();
  assert.equal(document.activeElement, inner);
  click(place.querySelector("button")!);
  assert.equal(document.activeElement, inner);
});

test("subscribe の中で状態を有限回変え続けても、最後の値まで DOM が揃う", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { set: (_, { n }: { n: number }) => ({ n }) });
    return {
      view: html(jsx("div", { children: [
        jsx("output", { children: state.bind.n }),
        jsx("button", { onClick: actions.set.with({ n: 1 }), children: "go" }),
      ] })),
      connect: ({ use, signal }) => {
        const act = use(actions);
        use(state).subscribe(({ n }) => { if (n < 50) act.set({ n: n + 1 }); }, { signal });
      },
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("button")!);
  assert.equal(text(place, "output"), "50");
});

test("開発時の見張り:状態の束縛を書き換えても、ランタイムの書き込みとして違反に数えない", async () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0, t: "a" }, { inc: st => ({ n: st.n + 1, t: "b" }) });
    return { view: html(jsx("div", { children: [
      jsx("output", { title: state.bind.t, children: state.bind.n }),
      jsx("button", { onClick: actions.inc, children: "+" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  assertDev();
  const errors = captureErrors();
  click(place.querySelector("button")!);
  await flush();   // MutationObserver の通知は非同期
  assert.equal(text(place, "output"), "1");
  assert.equal(errors.calls.length, 0);
  const { violations } = devStats();
  assert.equal(Object.values(violations).reduce((a, b) => a + b, 0), 0);
});

test("開発時の見張り(対):connect から DOM を直接書くと違反として知らされる", async () => {
  const S = stanza(({ useState, useRef }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const out = useRef("output");
    return {
      view: html(jsx("div", { children: [jsx("output", { ref: out, children: state.bind.n }), jsx("button", { onClick: actions.inc, children: "+" })] })),
      connect: ({ use, unsafeElement }) => { unsafeElement(use(out)).setAttribute("data-x", "1"); },
    };
  });
  const errors = captureErrors();
  track(mount(S, host()));
  await flush();
  assertDev();
  assert.equal(errors.calls.length, 1);
  assert.match(String(errors.calls[0]![0]), /描き直し以外で DOM が変わりました.*属性 data-x/);
  assert.equal(Object.values(devStats().violations).reduce((a, b) => a + b, 0), 1);
});

test("input の値を state に入れる:connect で input イベントから操作を呼ぶと束縛に反映される", async () => {
  const S = stanza(({ useState, useRef }) => {
    const [state, actions] = useState({ text: "" }, { set: (_, text: string) => ({ text }) });
    const field = useRef("input");
    return {
      view: html(jsx("div", { children: [jsx("input", { ref: field }), jsx("output", { children: state.bind.text })] })),
      connect: ({ use, signal, unsafeElement }) => {
        unsafeElement(use(field)).addEventListener("input", e => use(actions).set((e.target as HTMLInputElement).value), { signal });
      },
    };
  });
  const place = host();
  track(mount(S, place));
  input(place.querySelector("input")!, "こんにちは");
  await flush();
  assert.equal(text(place, "output"), "こんにちは");
});

test("aria-* / data-* の真偽値が、実行時に true から false に戻ると \"false\" になる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ on: true }, { off: () => ({ on: false }) });
    return { view: html(jsx("div", { children: [
      jsx("p", { "aria-expanded": state.bind.on, "data-open": state.bind.on, children: "p" }),
      jsx("button", { onClick: actions.off, children: "x" }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  const p = place.querySelector("p")!;
  assert.equal(p.getAttribute("aria-expanded"), "true");
  click(place.querySelector("button")!);
  assert.equal(p.getAttribute("aria-expanded"), "false");
  assert.equal(p.getAttribute("data-open"), "false");
});

test("同じ名前のアクションを props で子に渡しても、それぞれ元の状態につながる(W23)", () => {
  const Btn = stanza((_, props: Props<{ bump: () => void }>) => ({
    view: html(jsx("button", { onClick: props.bump, children: "b" })),
  }));
  const S = stanza(({ useState }) => {
    const [a, actionsA] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    const [b, actionsB] = useState({ n: 100 }, { inc: st => ({ n: st.n + 10 }) });
    return { view: html(jsx("div", { children: [
      jsx("i", { children: a.bind.n }),
      jsx("u", { children: b.bind.n }),
      jsx("span", { id: "a", children: jsx(Btn, { bump: actionsA.inc }) }),
      jsx("span", { id: "b", children: jsx(Btn, { bump: actionsB.inc }) }),
    ] })) };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("#a button")!);
  assert.deepEqual([text(place, "i"), text(place, "u")], ["1", "100"]);
  click(place.querySelector("#b button")!);
  assert.deepEqual([text(place, "i"), text(place, "u")], ["1", "110"]);
});

/** 描き直しの最中に、行の子の connect が親の操作を呼ぶスタンザ。行のキーが n なので、n が変わるたびに子が作り直される。armed を true にしてから押すと、limit 回まで呼び続ける */
function pingPong(limit: number) {
  const log = { armed: false, flips: 0 };
  const Kid = stanza((_, props: Props<{ next: () => void }>) => ({
    view: html(jsx("b", { children: "k" })),
    connect: ({ use }) => { if (log.armed && ++log.flips <= limit) use(props).next(); },
  }));
  const S = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ n: 0 }, { next: st => ({ n: st.n + 1 }) });
    const rows = useEach(state, st => [{ id: String(st.n) }], r => r.id);
    return { view: html(jsx("div", { children: [
      jsx("i", { children: state.bind.n }),
      jsx("button", { onClick: actions.next, children: "x" }),
      jsx("p", { children: rows.map(() => jsx(Kid, { next: actions.next })) }),
    ] })) };
  });
  return { S, log };
}

test("描き直しの最中に状態が変わったら、終わってからもう一度描き、最後の値に揃う", () => {
  const { S, log } = pingPong(3);
  const place = host();
  track(mount(S, place));
  log.armed = true;
  click(place.querySelector("button")!);   // 押した 1 回 + 子の connect が 3 回続けて進める
  assert.equal(log.flips, 4);   // 4 回目の子は connect したが、もう進めない
  assert.equal(text(place, "i"), "4");
  assert.equal(place.querySelectorAll("p > b").length, 1);   // 行は最後のキーの 1 つだけ
});

test("描き直しの最中に何度も変わっても、subscribe は描き終えてから最後の値で 1 回だけ呼ばれる", () => {
  const seen: string[] = [];
  const log = { armed: false, flips: 0 };
  const Kid = stanza((_, props: Props<{ next: () => void }>) => ({
    view: html(jsx("b", { children: "k" })),
    connect: ({ use }) => { if (log.armed && ++log.flips <= 3) use(props).next(); },
  }));
  const S = stanza(({ useState, useEach }) => {
    const [state, actions] = useState({ n: 0 }, { next: st => ({ n: st.n + 1 }) });
    const rows = useEach(state, st => [{ id: String(st.n) }], r => r.id);
    return {
      view: html(jsx("div", { children: [
        jsx("i", { children: state.bind.n }),
        jsx("button", { onClick: actions.next, children: "x" }),
        jsx("p", { children: rows.map(() => jsx(Kid, { next: actions.next })) }),
      ] })),
      connect: ({ use, signal }) => {
        use(state).subscribe(({ n }) => seen.push(`${n}@${document.querySelector("i")?.textContent}`), { signal });
      },
    };
  });
  const place = host();
  track(mount(S, place));
  log.armed = true;
  click(place.querySelector("button")!);   // 押した 1 回 + 子の connect が 3 回続けて進める (n は 0 から 4 へ)
  assert.equal(log.flips, 4);
  assert.deepEqual(seen, ["4@4"]);
});

test("描き直しの中で状態が変わり続けると、「変わり続けています」の例外になる", () => {
  const { S, log } = pingPong(Infinity);
  const place = host();
  track(mount(S, place));
  log.armed = true;
  const errors = captureErrors();
  const messages = collectErrors(() => click(place.querySelector("button")!), errors);
  assert.match(messages, /変わり続けています/);
  assert.ok(log.flips >= 100, "上限まで描き直しを繰り返してから止まる");
});

// 注意: todo でも本体は実行され、スタック溢れまで再帰する。溢れた後の状態に影響されないよう、このテストはファイルの最後に置くこと
test("subscribe の中で状態を変え続けると、「変わり続けています」の例外になる", () => {
  const S = stanza(({ useState }) => {
    const [state, actions] = useState({ n: 0 }, { inc: st => ({ n: st.n + 1 }) });
    return {
      view: html(jsx("div", { children: [jsx("output", { children: state.bind.n }), jsx("button", { onClick: actions.inc, children: "+" })] })),
      connect: ({ use, signal }) => { use(state).subscribe(() => use(actions).inc(), { signal }); },
    };
  });
  const place = host();
  track(mount(S, place));
  const errors = captureErrors();
  const messages = collectErrors(() => click(place.querySelector("button")!), errors);
  assert.match(messages, /変わり続けています/);
});
