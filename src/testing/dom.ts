/**
 * DOM の要るテストの基盤(テスト専用。配布物には入らない。package.json の files で除外)。
 *
 * ## import の順序(必ず守る)
 * runtime.ts はモジュールを読む時点で DEV(src/env.ts)を決め、実行時に document などのグローバルを参照する。
 * そのため、テストファイルでは **このファイルを最初に import** する(ES モジュールは import の書いた順に評価される)。
 *
 *     import { click, flush, host, track } from "./testing/dom.ts";   // 最初
 *     import { createRoot, mount, stanza, html } from "./index.ts";    // その後で runtime / render
 *
 * 後ろに回すと、DEV が偽のまま固定され(env.ts は読み込み時に 1 回だけ決める)、開発時の見張りが黙って動かなくなる
 * (document は mount / createRoot の時に初めて参照するので、順序の誤りはエラーにならない)。
 *
 * ## DOM 実装:happy-dom を選んだ理由(jsdom と、使う API を実際に動かして比べた)
 * - どちらも adoptedStyleSheets / CSSStyleSheet.replaceSync、<template> の content と cloneNode、closest / matches、
 *   MutationObserver と takeRecords、CSS.escape、capture と bubbling、focus と document.activeElement は動いた。
 * - 決め手は <dialog>:happy-dom は show / showModal / close が動き、jsdom は showModal / show が未実装。runtime.ts は
 *   ダイアログの取っ手(showModal / close / open)を持つ。jsdom は requestAnimationFrame も既定で無い。
 *
 * ## 足りない・違う API(テストでは skip にするか、期待しない)
 * - レイアウトは無い。getBoundingClientRect は 0 を返し、scrollIntoView / ポインタの捕捉は意味を持たない。
 * - ブラウザの <dialog> の最上位レイヤー、::backdrop、フォーカスの閉じ込み、Esc での閉じは無い(open 属性と close イベントまで)。
 * - CSS は解析されるだけで、@scope などの適用結果(getComputedStyle)は信頼できない。見た目の検証はできない。
 * - フォーカス系のイベントは、blur / focus を起こす操作(el.focus())で来るが、発火の細部(relatedTarget など)はブラウザと違いうる。
 * - Trusted Types(window.trustedTypes)は無い。
 *
 * ## 補ったもの(polyfill)
 * なし。ランタイムの振る舞いを変えるものは足していない。グローバルに出すのは、runtime / render が名前で参照する
 * 型・関数だけ(下の GLOBALS)。AbortController / AbortSignal / queueMicrotask / setTimeout / structuredClone は Node のものを使う
 * (happy-dom の window のものに差し替えない。signal を AbortSignal.any で合成するため、Node のものに揃える)。
 *
 * ## 後片付け(afterEach に自動で登録される。import するだけで効く)
 * runtime.ts はモジュール直下に状態を持つ。公開の API だけで戻すために、次の約束にする。
 * - テストの中で作った mount / createRoot / provide の戻り値は、**必ず自前で止めるか track(…) に渡す**。
 *   track は afterEach で作った逆順に止める(mount の stop、RootHandle.stop、provide の戻り値のどれも渡せる)。
 *   フォリオを書かずに置く mount と、外の値のストアの provide は testing/mount.ts にある(テストごとに view のないフォリオを起動する)。
 *   createRoot はシングルトン(文書に 1 つ)なので、止めないと次のテストの createRoot が「1 回だけ」で落ちる。
 * - 止めた後に、<body> の中身と <html> / <body> の属性(チャネルが書いた data-* と style)を空にする。
 * - 消してはいけないもの:<head> の <template data-stanza-template>(定義の ID とテンプレートのキャッシュと対応している。
 *   消すと次の定義が「入っている」と思い込んだまま、テンプレートが無くなる)と、adoptedStyleSheets(定義ごとの CSS のキャッシュ)。
 * - 戻らないもの:見張りと委譲のリスナー(文書に付けたまま)、mount テンプレートのキャッシュ。これは戻さなくてよい。
 * - 定義の登録(runtime.ts の defs)はファイルの中でテストをまたいで溜まるが、干渉しない。createRoot が調べるのは、
 *   渡したフォリオから辿れる定義が useStore するストアだけ。
 * - createRoot が起動の途中で失敗したら(子の connect が投げるなど)、ランタイムが置いたものを外して元に戻すので、
 *   RootHandle が返らなくても、次の createRoot は動く。
 * - ID は読み込み順で付くので、スタンザの定義はテスト間で使い回しても、作り直してもよい。ただし
 *   **フォリオ(folio)は定義ごとに ID が変わる前提で、テストの中で作る**ほうが安全。
 * - 見張りの数(window.__stanza の violations / renders)は afterEach で 0 に戻す。console.error の差し替えも戻す。
 *
 * ## assert の守り(import するだけで効く)
 * 要素どうしの assert.equal / deepEqual が失敗すると、node:assert が差分のために happy-dom の要素を奥まで文字列にし、
 * プロセスが CPU とメモリを使い尽くす。このファイルは assert の比較の関数を包み、DOM のノードを含む比較は自前で比べて、
 * 失敗を短い説明(<tag#id.class>)で報告する。ノードは同一性で比べる。assert.ok(a === b) と書いても同じ。
 * この守りは node:assert と node:assert/strict の両方に効く。別の比較の道具を使うときは、要素を直接渡さないこと。
 *
 * ## 小道具
 * - host(): <body> に置く要素(置き場所)を作って返す。mount(S, host()) のように使う。
 * - track(h): 止める手段を登録して h をそのまま返す。`const m = track(mount(S, host()))`、`track(createRoot(App, document.body))`、
 *   `track(provide(…))`。
 * - fire(el, type, init?) / click(el): イベントを発火する(bubbles、cancelable)。click は el.click() ではなく MouseEvent を送る。
 * - flush(): マイクロタスクとタイマー 0 を消化する(await flush())。MutationObserver の通知や useTask の完了を待つ。
 * - deferred<T>(): 外から resolve / reject できる Promise。useTask の中身を、テストの好きな時に終わらせる。
 * - captureErrors(): console.error を捕まえる。`const errors = captureErrors(); … errors.calls`(引数の配列の配列)。
 *   戻すのは afterEach に任せてよい(途中で戻すなら errors.restore())。
 * - devStats(): 見張りの数。{ violations, renders }(スタンザの ID ごと)。
 * - assertDev(): 開発時の見張りが動いているか確かめる(動いていなければ throw)。import の順序を誤ると DEV が偽で固定され、
 *   見張りは黙る。見張りを使うテストは、最初の mount / createRoot の後でこれを呼ぶ(見張りは最初の mount / createRoot で付く)。
 * - live(initial): { get, subscribe, set } を返す。mount の props や provide(store.from)の状態に渡す LiveValue(set で値を変えて通知する)。
 * - input(el, value): 入力欄の value を変えてから input イベントを発火する(fire(el, "input") は value を変えない)。
 */

import { Window } from "happy-dom";
import assert from "node:assert";
import { afterEach } from "node:test";
import { isDeepStrictEqual } from "node:util";

// runtime.ts が DEV を読む前に決める(env.ts を参照)。このテスト基盤は開発時の経路を動かす
(globalThis as { __POETIC_DEV__?: boolean }).__POETIC_DEV__ = true;

const window = new Window({ url: "http://localhost/", settings: { disableJavaScriptEvaluation: true, disableJavaScriptFileLoading: true, disableCSSFileLoading: true } });

/** runtime / render が名前で参照するもの(と、テストが new する Event の型) */
const GLOBALS = [
  "window", "document", "Node", "Element", "HTMLElement", "HTMLTemplateElement", "HTMLInputElement", "HTMLTextAreaElement",
  "HTMLSelectElement", "HTMLDialogElement", "HTMLButtonElement", "DocumentFragment", "Document", "Text", "Comment", "Range",
  "Event", "CustomEvent", "MouseEvent", "KeyboardEvent", "InputEvent", "FocusEvent", "PointerEvent",
  "MutationObserver", "CSS", "CSSStyleSheet", "getComputedStyle",
] as const;

for (const name of GLOBALS) {
  const value = name === "window" ? window : (window as unknown as Record<string, unknown>)[name];
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true, enumerable: false });
}

// ---- assert の守り ----
// node:assert は、比較が失敗すると差分を作るために両方の値を奥まで文字列にする(深さの上限なし、custom inspect も使わない)。
// happy-dom の要素は window や document まで辿れる巨大なグラフなので、要素どうしの assert.equal が 1 つ失敗しただけで、
// プロセスが CPU とメモリを使い尽くして止まらなくなる(テストの失敗が、失敗として報告されない)。
// そこで、DOM のノード(とイベント、window)を含む比較は、ここで自前で比べ、失敗したら短い説明で AssertionError を投げる。
// ノードは同一性(===)で比べる。配列と素のオブジェクトは 1 段ずつ辿り、ノードを含まない値は Node の深い比較に任せる。

const isDom = (value: unknown): boolean =>
  value === window || value instanceof (window as unknown as { Node: typeof Node }).Node || value instanceof (window as unknown as { Event: typeof Event }).Event;
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

function hasDom(value: unknown, depth = 0): boolean {
  if (isDom(value)) return true;
  if (depth > 6) return false;
  if (Array.isArray(value)) return value.some(v => hasDom(v, depth + 1));
  if (value instanceof Set) return [...value].some(v => hasDom(v, depth + 1));
  if (value instanceof Map) return [...value].some(([k, v]) => hasDom(k, depth + 1) || hasDom(v, depth + 1));
  if (isPlain(value)) return Object.values(value).some(v => hasDom(v, depth + 1));
  return false;
}

function sameDeep(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (isDom(a) || isDom(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameDeep(v, b[i]));
  if (isPlain(a) && isPlain(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => Object.hasOwn(b, k) && sameDeep(a[k], b[k]));
  }
  if (hasDom(a) || hasDom(b)) return false;   // Set / Map にノードが入っている場合は、同一でなければ違うとみなす
  return isDeepStrictEqual(a, b);
}

/** 失敗の説明に出す短い形(要素は <tag#id.class>、ほかは JSON に近い形) */
export function describe(value: unknown, depth = 0): string {
  if (value === window) return "window";
  if (value instanceof (window as unknown as { Element: typeof Element }).Element) {
    const key = value.getAttribute("data-key");
    return `<${value.localName}${value.id ? `#${value.id}` : ""}${value.className && typeof value.className === "string" ? `.${value.className.trim().split(/\s+/).join(".")}` : ""}${key !== null ? ` data-key="${key}"` : ""}>`;
  }
  if (value instanceof (window as unknown as { Node: typeof Node }).Node) return `${value.nodeName} ${JSON.stringify((value.textContent ?? "").slice(0, 40))}`;
  if (value instanceof (window as unknown as { Event: typeof Event }).Event) return `Event(${value.type})`;
  if (depth > 3) return "…";
  if (Array.isArray(value)) return `[${value.map(v => describe(v, depth + 1)).join(", ")}]`;
  if (isPlain(value)) return `{ ${Object.entries(value).map(([k, v]) => `${k}: ${describe(v, depth + 1)}`).join(", ")} }`;
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "function") return `[Function ${value.name}]`;
  return String(value);
}

type AssertModule = typeof assert;
function guardAssert(target: AssertModule) {
  const guard = (name: keyof AssertModule, equal: (a: unknown, b: unknown) => boolean, negate: boolean) => {
    const original = target[name] as (...args: unknown[]) => void;
    const guarded = (...args: unknown[]) => {
      const [actual, expected, message] = args as [unknown, unknown, (string | Error)?];
      if (!hasDom(actual) && !hasDom(expected)) return original(...args);   // 引数の数もそのまま渡す(node:assert は数を見る)
      if (equal(actual, expected) !== negate) return;
      if (message instanceof Error) throw message;
      // actual / expected には説明の文字列を入れる(ノードそのものを入れると、結果を表示する側が奥まで辿る)
      throw new assert.AssertionError({
        message: message ?? `${name}: ${negate ? "違うはずの値が同じ" : "同じはずの値が違う"}\n  actual:   ${describe(actual)}\n  expected: ${describe(expected)}`,
        actual: describe(actual), expected: describe(expected), operator: String(name), stackStartFn: guarded,
      });
    };
    (target as unknown as Record<string, unknown>)[name] = guarded;
  };
  const loose = (a: unknown, b: unknown) => a == b;   // eslint-disable-line eqeqeq -- assert.equal(非 strict)と同じ比べ方
  const strictModule = target === assert.strict;
  guard("equal", strictModule ? Object.is : loose, false);
  guard("notEqual", strictModule ? Object.is : loose, true);
  guard("strictEqual", Object.is, false);
  guard("notStrictEqual", Object.is, true);
  guard("deepEqual", sameDeep, false);
  guard("notDeepEqual", sameDeep, true);
  guard("deepStrictEqual", sameDeep, false);
  guard("notDeepStrictEqual", sameDeep, true);
}
guardAssert(assert);
guardAssert(assert.strict as unknown as AssertModule);

// ---- 後片付け ----

const stops: Array<() => void> = [];
const restores: Array<() => void> = [];

/** 止める手段を登録して、そのまま返す。afterEach で、作った逆順に止める。 */
export function track<T extends { stop(): void } | (() => void)>(handle: T): T {
  stops.push(typeof handle === "function" ? handle : () => handle.stop());
  return handle;
}

/** 手動でも呼べる後片付け(テストの途中で状態を戻したいとき) */
export function cleanup(): void {
  const errors: unknown[] = [];
  for (const restore of restores.splice(0).reverse()) restore();
  for (const stop of stops.splice(0).reverse()) {
    try { stop(); } catch (error) { errors.push(error); }
  }
  document.body.replaceChildren();
  for (const el of [document.documentElement, document.body]) {
    for (const name of el.getAttributeNames()) el.removeAttribute(name);
  }
  const stats = devStats();
  for (const key of Object.keys(stats.violations)) delete stats.violations[key];
  for (const key of Object.keys(stats.renders)) delete stats.renders[key];
  if (errors.length) throw new AggregateError(errors, "後片付けの stop が投げた");
}

afterEach(cleanup);

// ---- 小道具 ----

/** <body> に置き場所の要素を作る */
export function host(tag = "div"): HTMLElement {
  const el = document.createElement(tag);
  document.body.append(el);
  return el;
}

/** イベントを発火する。既定で bubbles / cancelable */
export function fire(target: EventTarget, type: string, init: EventInit & Record<string, unknown> = {}): boolean {
  const Type = type.startsWith("key") ? KeyboardEvent : type.startsWith("pointer") ? PointerEvent : type === "input" ? InputEvent : /^(click|dblclick|mouse|contextmenu)/.test(type) ? MouseEvent : Event;
  return target.dispatchEvent(new Type(type, { bubbles: true, cancelable: true, ...init }));
}

export const click = (target: EventTarget): boolean => fire(target, "click");

/** マイクロタスクと、タイマー 0 を消化する */
export const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

export interface Deferred<T> { promise: Promise<T>; resolve(value: T): void; reject(reason?: unknown): void }
/** 外から resolve / reject できる Promise */
export function deferred<T = void>(): Deferred<T> {
  let resolve!: Deferred<T>["resolve"];
  let reject!: Deferred<T>["reject"];
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

export interface CapturedErrors { readonly calls: unknown[][]; restore(): void }
/** console.error を捕まえる(出力はしない)。afterEach で自動的に戻る */
export function captureErrors(): CapturedErrors {
  const original = console.error;
  const calls: unknown[][] = [];
  console.error = (...args: unknown[]) => { calls.push(args); };
  const restore = () => { console.error = original; };
  restores.push(restore);
  return { calls, restore };
}

/** 開発時の見張りが動いているか確かめる。import の順序の誤り(DEV が偽で固定)を、謎の失敗ではなくここで知らせる。最初の mount / createRoot の後に呼ぶ */
export function assertDev(): void {
  if (!(globalThis as { __stanza?: unknown }).__stanza) {
    throw new Error("開発時の見張りが動いていません。testing/dom.ts を最初に import したか(DEV は読み込み時に 1 回だけ決まる)、mount / createRoot の後に呼んだかを確かめます");
  }
}

/** 外から渡す、変わる値(LiveValue と同じ get / subscribe に、set を足したもの) */
export interface Live<T> { get(): T; subscribe(listener: (value: T) => void, options?: { signal?: AbortSignal }): () => void; set(value: T): void }
export function live<T>(initial: T): Live<T> {
  let value = initial;
  const listeners = new Set<(value: T) => void>();
  return {
    get: () => value,
    subscribe(listener, options) {
      listeners.add(listener);
      const off = () => { listeners.delete(listener); };
      options?.signal?.addEventListener("abort", off, { once: true });
      return off;
    },
    set(next) { value = next; for (const l of [...listeners]) l(next); },
  };
}

/** 入力欄に値を入れて、input イベントを発火する */
export function input(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): boolean {
  el.value = value;
  return fire(el, "input", { data: value, inputType: "insertText" });
}

/** 開発時の見張りの数(window.__stanza)。スタンザの ID ごとに、規則違反の数と描き直しの数 */
export function devStats(): { violations: Record<string, number>; renders: Record<string, number> } {
  const stanza = (globalThis as { __stanza?: { violations: Record<string, number>; renders: Record<string, number> } }).__stanza;
  return stanza ?? { violations: {}, renders: {} };
}

/**
 * ランタイムが構築可能なスタイルシートに入れた CSS の文字列。
 * happy-dom は @layer のブロックを解析できず cssRules が空になるので、入れた元の文字列(runtime.ts の source)を読む
 */
export function sheetText(sheet: CSSStyleSheet): string {
  return (sheet as CSSStyleSheet & { source?: string }).source ?? "";
}
