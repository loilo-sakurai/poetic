// 外との購読の解除(W16):subscribe の第 2 引数の signal を無視し、解除関数を返すだけのアダプタでも、
// 中断のときにランタイムが解除関数を 1 回だけ呼ぶ。testing/dom.ts を最初に import する
import { assertDev, devStats, host, live, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore, html, stanza, type LiveValue, type Props } from "./index.ts";
import { mount, provide } from "./testing/mount.ts";
import { jsx } from "./jsx-runtime.ts";

/** signal を無視し、戻り値の解除関数でだけ外れるアダプタ。解除の呼ばれた回数と、残っている購読者を数える */
function leaky<T>(initial: T) {
  let value = initial;
  const listeners = new Set<(value: T) => void>();
  const stats = { offs: 0 };
  return {
    stats,
    listeners,
    get: () => value,
    subscribe(listener: (value: T) => void) {
      listeners.add(listener);
      return () => { stats.offs++; listeners.delete(listener); };
    },
    set(next: T) { value = next; for (const l of [...listeners]) l(next); },
  };
}

/** signal を尊重し、解除関数も返すアダプタ。解除関数が呼ばれた回数を数える(二重の解除が害にならないことを見る) */
function polite<T>(initial: T) {
  const v = live(initial);
  const stats = { offs: 0, listeners: 0 };
  return {
    stats,
    get: v.get,
    set: v.set,
    subscribe(listener: (value: T) => void, options?: { signal?: AbortSignal }) {
      stats.listeners++;
      let on = true;
      const drop = () => { if (on) { on = false; stats.listeners--; } };
      options?.signal?.addEventListener("abort", drop, { once: true });
      const off = v.subscribe(listener, options);
      return () => { stats.offs++; drop(); off(); };
    },
  };
}

/** signal を無視し、何も返さないアダプタ(従来どおり、ランタイムは何もしない) */
function silent<T>(initial: T) {
  let value = initial;
  const listeners = new Set<(value: T) => void>();
  return {
    listeners,
    get: () => value,
    subscribe(listener: (value: T) => void): void { listeners.add(listener); },
    set(next: T) { value = next; for (const l of [...listeners]) l(next); },
  };
}

const Title = stanza((_, props: Props<{ text: string }>) => ({ view: html(jsx("h1", { children: props.bind.text })) }));
const idOf = (el: Element) => el.getAttribute("data-stanza")!;

// ---- mount の props(LiveValue) ----

test("LiveValue:signal を無視するアダプタでも、stop で解除関数が 1 回だけ呼ばれ、その後の通知で描き直さない", () => {
  const v = leaky("a");
  const m = mount(Title, host(), { props: { text: v } });
  assertDev();
  assert.equal(v.listeners.size, 1);
  v.set("b");
  assert.equal(m.element.textContent, "b");
  const before = devStats().renders[idOf(m.element)]!;
  m.stop();
  m.stop();
  assert.equal(v.stats.offs, 1);
  assert.equal(v.listeners.size, 0);
  v.set("c");
  assert.equal(m.element.textContent, "b");
  assert.equal(devStats().renders[idOf(m.element)], before);
});

test("LiveValue:signal を無視するアダプタでも、options.signal の中断で解除関数が 1 回だけ呼ばれる", () => {
  const v = leaky("a");
  const ac = new AbortController();
  const m = track(mount(Title, host(), { props: { text: v }, signal: ac.signal }));
  ac.abort();
  assert.equal(v.stats.offs, 1);
  assert.equal(v.listeners.size, 0);
  v.set("c");
  assert.equal(m.element.textContent, "a");
});

test("LiveValue:signal を尊重するアダプタでは、解除関数も 1 回だけ呼ばれ、二重に外しても害がない", () => {
  const v = polite("a");
  const m = mount(Title, host(), { props: { text: v } });
  assert.equal(v.stats.listeners, 1);
  m.stop();
  assert.equal(v.stats.offs, 1);
  assert.equal(v.stats.listeners, 0);
  v.set("c");
  assert.equal(m.element.textContent, "a");
});

test("LiveValue:subscribe が何も返さないアダプタも受け付ける(型も実行も従来どおり)", () => {
  const v = silent("a");
  const typed: LiveValue<string> = v;
  const m = mount(Title, host(), { props: { text: typed } });
  v.set("b");
  assert.equal(m.element.textContent, "b");
  assert.doesNotThrow(() => m.stop());
});

// ---- provide(外の get / subscribe) ----

const extStore = createStore<{ n: number }, { bump(): void }>("unsubscribe-ext");
const Reader = stanza(({ useStore }) => {
  const s = useStore(extStore);
  return { view: html(jsx("output", { children: s.bind.n })) };
});

test("外の値のストア(provide):signal を無視するアダプタでも、読むスタンザを stop すると解除関数が 1 回だけ呼ばれ、描き直さない", () => {
  const state = leaky({ n: 1 });
  track(provide(extStore, state, { bump: () => state.set({ n: state.get().n + 1 }) }));
  const m = mount(Reader, host());
  assertDev();
  assert.equal(state.listeners.size, 1);
  state.set({ n: 2 });
  assert.equal(m.element.textContent, "2");
  const before = devStats().renders[idOf(m.element)]!;
  m.stop();
  assert.equal(state.stats.offs, 1);
  assert.equal(state.listeners.size, 0);
  state.set({ n: 3 });
  assert.equal(m.element.textContent, "2");
  assert.equal(devStats().renders[idOf(m.element)], before);
});

test("外の値のストア(provide):提供を終えると、読んでいたスタンザの購読も解除関数で外れる", () => {
  const state = leaky({ n: 1 });
  const off = provide(extStore, state, { bump() {} });
  const m = track(mount(Reader, host()));
  off();
  assert.equal(m.element.isConnected, false);
  assert.equal(state.stats.offs, 1);
  assert.equal(state.listeners.size, 0);
});

test("外の値のストア(provide):connect の use(store).subscribe も、signal の中断で解除関数が 1 回だけ呼ばれる。戻り値は常に関数", () => {
  const state = leaky({ n: 1 });
  track(provide(extStore, state, { bump() {} }));
  const seen: number[] = [];
  let returned: unknown;
  const Probe = stanza(({ useStore }) => {
    const s = useStore(extStore);
    return { view: html(jsx("div", {})), connect: ({ use, signal }) => { returned = use(s).subscribe(v => seen.push(v.n), { signal }); } };
  });
  const m = mount(Probe, host());
  assert.equal(typeof returned, "function");
  assert.equal(state.listeners.size, 2);   // 描き直し用と、connect の購読
  state.set({ n: 2 });
  m.stop();
  assert.equal(state.stats.offs, 2);
  assert.equal(state.listeners.size, 0);
  state.set({ n: 3 });
  assert.deepEqual(seen, [2]);
  (returned as () => void)();
  assert.equal(state.stats.offs, 2);   // 中断で外した後に呼んでも、もう呼ばない
});

test("外の値のストア(provide):subscribe が何も返さないアダプタでも、use(store).subscribe は関数を返す", () => {
  const state = silent({ n: 1 });
  track(provide(extStore, state, { bump() {} }));
  let returned: unknown;
  const Probe = stanza(({ useStore }) => {
    const s = useStore(extStore);
    return { view: html(jsx("div", {})), connect: ({ use, signal }) => { returned = use(s).subscribe(() => {}, { signal }); } };
  });
  track(mount(Probe, host()));
  assert.equal(typeof returned, "function");
  assert.doesNotThrow(() => (returned as () => void)());
});
