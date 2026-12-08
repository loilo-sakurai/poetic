/// <reference path="./trusted-types.d.ts" />
// ブラウザでの実体。静的な index.html に、スタンザを置いて動かす。
// - createRoot(el, App):文書に 1 つのルート(シングルトン)。既存の <html> / <body> を根として引き継ぎ、<Attach to> にスタンザを置く
// - mount(X, el, { props }):既存の DOM の要素の中に、スタンザを 1 つ置く(命令的なコードからの入口)
// 要素は定義ごとに 1 回だけ createElement で作り(render.ts の toDOM)、インスタンスは cloneNode で複製して置く。HTML は解析しない。
// その後に書くのは data-bind の属性と、チャネルの属性・CSS 変数だけ。
// 描き直しは同期:アクションから戻った時点で DOM は新しい状態に揃っている。

import { applyTest, collectDefs, reachableDefs, defOf, dig, HANDLE, parsePath, type Def, type StanzaComponent, type Source, type ElementHandle, type HandleInfo, type RefMarker, type FolioComponent, type StoreContract, type StoreActions, type RowsLive, type StateView, type LiveValue, type WriteEntry, isLive } from "./define.ts";
import type { ChannelValue, Shape } from "./channel.ts";
import { attrText } from "./attr.ts";
import { DEV } from "./env.ts";
export type { LiveValue } from "./define.ts";
import { renderFolio, renderStanza, rootTag, toDOM, type Rendered } from "./render.ts";

interface Instance {
  def: Def;
  root: Element;
  signal: AbortSignal;
  /** 最初の描画を終えたか(focus の束縛は、最初の描画では動かさない) */
  mounted: boolean;
  states: StateCell<object>[];
  actions: Record<string, (...args: unknown[]) => void>[];
  deps: Record<string, unknown> | undefined;
  /** 固定で置いた子(条件 && で置いた子を含む)。根の要素 → インスタンス。同じスタンザを何度置いてもよい */
  children: Map<Element, Instance>;
  /** 一覧ごとの、いまの項目(キー → 項目)。描画のたびに作り直す */
  rows: Map<string, object>[];
  /** 一覧の行に置いたスタンザのインスタンス(attach)。行の要素 → インスタンス */
  attached: Map<Element, Instance>;
  /** 描き直しの最中か。最中に状態が変わったら dirty を立て、終わってからもう一度描く */
  rendering: boolean;
  dirty: boolean;
  /** use(derive) で購読された派生の値(前の値と、知らせる先) */
  derived: { last: object | undefined; listeners: Set<(value: object) => void> }[];
  /** 親の束縛から受け取った値の前回値。変わったときだけ描き直す */
  inputs: unknown[] | undefined;
  /** useStore したストアの実体(番号は def.stores と同じ) */
  stores: StoreEntry[];
  /** このインスタンスを含む、いちばん外の単位(mount かルート)。読んでいるストアの提供が終わったら、単位ごと止める */
  unit: Unit;
  stop(): void;
}

/** 外から止められる単位:mount() 1 回分か、ルート(フォリオ)。stop は何度呼んでもよい */
interface Unit { stop(): void }

const instances = new WeakMap<Element, Instance>();

/** 提供されたストアの実体:読むだけの状態と、呼べるアクション */
interface StoreEntry {
  get(): object;
  subscribe(listener: (state: object) => void, options?: { signal?: AbortSignal }): () => void;
  actions: Readonly<Record<string, (...args: unknown[]) => void>>;
  /** 提供した側(エラーの文面に使う) */
  by: string;
  /** いま useStore で読んでいるインスタンス。提供が終わったら、それぞれの単位(mount かルート)を止める */
  readers: Set<Instance>;
}
/** 文書に提供されたストア(契約 → 実体)。ストアごとに 1 つ */
const provided = new Map<StoreContract, StoreEntry>();
/** 一度提供されて、いまは提供が終わっているストア(エラーの文面で、提供されたことがないのと区別する) */
const ended = new WeakSet<StoreContract>();

function provide(store: StoreContract, entry: StoreEntry, signal: AbortSignal) {
  const current = provided.get(store);
  if (current) throw new Error(`ストア ${store.name} はもう提供されています(${current.by})。ストアは文書に 1 つです`);
  provided.set(store, entry);
  signal.addEventListener("abort", () => {
    if (provided.get(store) === entry) { provided.delete(store); ended.add(store); }
    // 読んでいるスタンザを DOM に残すと、表示は古いまま、操作は黙って何もしない。読むインスタンスを含む単位(mount かルート)を、まるごと止めて外す。
    // 止めるのは中断(abort)だけで、ここでは投げない。もう止まっている単位(止めている最中のフォリオ自身など)には何も起きない
    const units = new Set([...entry.readers].map(inst => inst.unit));
    entry.readers.clear();
    for (const unit of units) unit.stop();
  }, { once: true });
}

/**
 * フォリオを書かずに、既存のコードがストアを提供する(導入の初期)。状態は get / subscribe(LiveValue と同じ形)、
 * アクションは契約の名前ごとの関数。後でフォリオの stores 欄に移せば、useStore する側は変わらない。戻り値で提供をやめる
 */
export function provideStore<S extends object, A extends StoreActions<A>>(store: StoreContract<S, A>, state: LiveValue<S>, actions: A): () => void {
  const own = new AbortController();
  provide(store as StoreContract, { get: state.get, subscribe: adoptSubscribe(state) as StoreEntry["subscribe"], actions: Object.freeze({ ...actions }) as StoreEntry["actions"], by: "provideStore", readers: new Set() }, AbortSignal.any([app.signal, own.signal]));
  return () => own.abort();
}

/** 定義(ID → 定義)。boot と mount で、出会った順に ID を振る。 */
const defs = new Map<string, Def>();
/** 文書全体の後片付け(イベントの委譲、見張り) */
const app = new AbortController();
/** createRoot で引き継いだ根の要素(文書に 1 つ) */
let rootElement: Element | null = null;
/** ルートが <Attach> に足したノード。ルートの根の中で、見張るのはこの中だけ */
let rootPlaced: Node[] = [];
let watching = false;

function ensureWatch() {
  if (watching || !DEV) return;
  watching = true;
  watch(app.signal);
}

/** 定義ごとの CSS(構築可能なスタイルシート)。差し込み口の持ち主になって CSS が変わったら差し替える */
const sheets = new Map<string, CSSStyleSheet>();

/**
 * スタンザの CSS を入れるカスケードレイヤー。レイヤーの外にある導入先の CSS は、詳細度に関係なくスタンザに勝つ
 * (スタンザの CSS は既定の見た目)。順序はランタイムが宣言しない。構築可能なシートは文書のシートより後ろに並ぶので、
 * 導入先が宣言したレイヤー(Tailwind v4 など)にはスタンザが勝つ。位置を決めたい導入先は、自分の宣言に poetic を書く
 * (@layer theme, base, poetic, components, utilities;)
 */
const LAYER = "poetic";

/** 描いた結果の、テンプレートと CSS を文書に入れる(定義ごとに 1 回) */
function install(rendered: Rendered) {
  for (const [id, node] of rendered.templates) {
    if (stanzaTemplates.has(id) || document.querySelector(`template[data-stanza-template="${CSS.escape(id)}"]`)) continue;
    const template = document.createElement("template");
    template.setAttribute("data-stanza-template", id);
    template.content.append(toDOM([node]));
    document.head.append(template);
    listenFor(template.content);
  }
  for (const { id, css: scoped } of rendered.styles) {
    const css = `@layer ${LAYER} {\n${scoped}\n}`;
    let sheet = sheets.get(id);
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheets.set(id, sheet);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } else if ((sheet as CSSStyleSheet & { source?: string }).source === css) continue;
    sheet.replaceSync(css);
    (sheet as CSSStyleSheet & { source?: string }).source = css;
  }
}

export interface RootHandle {
  /** 引き継いだ根の要素(<html> / <body>)。view のないフォリオは null */
  readonly element: Element | null;
  /**
   * スタンザを 1 つ、要素の中に置く。置いたスタンザはこのフォリオに属し、フォリオのストアとチャネルを読む。
   * 置けるのは、どのスタンザも描いていない要素(静的な HTML、既存のコードの要素、フォリオの根)か、島(Island)の中だけ。
   * フォリオの stop で一緒に止まる
   */
  mount<N>(stanza: StanzaComponent<any, N>, element: Element, ...options: MountArgs<N>): Mounted;
  /** 止めて、置いたスタンザ(根の直下、<Attach>、mount)と、<html> に書いたチャネルの値を外す(根の要素と静的な DOM はそのまま) */
  stop(): void;
}

/**
 * ルート(文書に 1 つのシングルトン)を作る。
 * - view のあるフォリオ:el は既存の <html> か <body> で、App の根と同じタグにする。根の要素は作らずに引き継ぎ、
 *   view の根の直下の子を根の末尾に、<Attach to> の子をその要素に足す。それ以外の DOM は管理しない。
 * - view のないフォリオ(置き場所だけ):el は渡さない。戻り値の mount で、要素ごとにスタンザを置く。
 * どちらも、App のチャネルは <html> に書く。
 */
export function createRoot(App: FolioComponent, el?: Element): RootHandle {
  const def = defOf(App);
  if (def.kind !== "folio") throw new Error(`${def.id}: createRoot には folio(…) で定義したフォリオを渡します`);
  if (rootElement) throw new Error("ルートは文書に 1 つです。createRoot は 1 回だけ呼べます。ほかの場所には、戻り値の mount で置きます");
  const tag = rootTag(def);
  if (tag === undefined && el) throw new Error(`${def.id}: view のないフォリオには根を渡しません(createRoot(App))。スタンザは戻り値の mount で置きます`);
  if (tag !== undefined && el?.localName !== tag) throw new Error(`${def.id}: 根は <${tag}> なので、createRoot には document.${tag === "html" ? "documentElement" : "body"} を渡します(${el ? `渡されたのは <${el.localName}>` : "渡されていません"})`);
  // view のないフォリオの根は、文書の外の要素(インスタンスの置き場所。中身は持たない)
  const root = el ?? document.createElement("poetic-folio");
  ensureWatch();
  const rendered = renderFolio(App, defs);
  // 子孫が useStore するストアを、フォリオ(か、先に provideStore したもの)が提供しているか
  const offered = new Set(def.provides.map(p => p.store));
  for (const d of reachableDefs(def)) {
    for (const store of d.stores) {
      if (!offered.has(store) && !provided.has(store)) throw new Error(`${d.id}: ストア ${store.name} を使っていますが、フォリオ ${def.id} が提供していません。stores に ${store.name}.from(state, actions) を書きます`);
    }
  }
  const targets = rendered.mounts.map(({ target }) => {
    // 空なら根そのもの(根の直下の子)。to は根の中の要素か、根そのもの(<Attach to="body">)
    const found = target === "" || root.matches(target) ? [root] : [...root.querySelectorAll(target)];
    if (found.length !== 1) throw new Error(`${def.id}: Attach の to「${target}」に当たる要素が <${tag}> の中に ${found.length} 個あります(1 つにします)`);
    return found[0]!;
  });
  rootElement = root;
  const placed: Node[] = [];
  rootPlaced = placed;
  const own = new AbortController();
  const signal = AbortSignal.any([app.signal, own.signal]);
  const remove = () => runtimeWrite(() => {
    for (const node of placed) (node as ChildNode).remove();
    root.removeAttribute("data-stanza");
    clearSlots(document.documentElement);
    rootElement = null;
    rootPlaced = [];
  });
  // 起動の途中で止まることがある(子の connect が、読んでいるストアの提供を終わらせる、など)。後片付けは起動の前に付ける
  own.signal.addEventListener("abort", remove, { once: true });
  // 起動に失敗したら(子の connect が投げる、など)、置いたものを外して元に戻し、投げ直す。直してからもう一度 createRoot できる
  try {
    install(rendered);
    runtimeWrite(() => {
      rendered.mounts.forEach(({ nodes }, i) => {
        const fragment = toDOM(nodes);
        listenFor(fragment);
        placed.push(...fragment.childNodes);
        targets[i]!.append(fragment);
      });
      root.setAttribute("data-stanza", def.id);
    });
    start(def, root, signal, undefined, { stop: () => own.abort() });
  } catch (error) {
    own.abort();   // 置いたものを外し(remove)、起動した分のインスタンスと、提供したストアを片付ける
    throw error;
  }
  return {
    element: el ?? null,
    mount: (stanza, element, ...options) => {
      if (signal.aborted) throw new Error(`${def.id}: 止めたフォリオには mount できません。createRoot し直します`);
      return place(stanza, element, options[0] ?? {}, signal);
    },
    stop: () => own.abort(),
  };
}

/**
 * 外の subscribe を包む(source のメソッドとして呼ぶ)。戻り値が関数なら、signal の中断か、包んだ側の戻り値の呼び出しの、先に来たほうで 1 回だけ呼ぶ。
 * signal を尊重するアダプタで二重に外れても、アダプタの解除関数は 1 回しか呼ばない。戻り値は常に関数
 */
function adoptSubscribe<T>(source: LiveValue<T>) {
  return (listener: (value: T) => void, options?: { signal?: AbortSignal }): (() => void) => {
    const result = source.subscribe(listener, options);
    if (typeof result !== "function") return () => {};
    const signal = options?.signal;
    let done = false;
    const off = () => {
      if (done) return;
      done = true;
      signal?.removeEventListener("abort", off);
      result();
    };
    if (signal?.aborted) off();
    else signal?.addEventListener("abort", off, { once: true });
    return off;
  };
}
/** mount の props。関数はそのまま、値は定数か、変わる値(LiveValue) */
export type MountProps<N> = { readonly [K in keyof N]: N[K] extends (...args: any[]) => unknown ? N[K] : N[K] | LiveValue<N[K]> };
export interface MountOptions<N> {
  props?: MountProps<N>;
  /** 中断したら外す */
  signal?: AbortSignal;
}
/** mount の第 3 引数。props に必須の欄があれば、options と props を省けない */
type MountArgs<N> = {} extends N
  ? [options?: MountOptions<N>]
  : [options: MountOptions<N> & { props: MountProps<N> }];
export interface Mounted {
  /** 置いたスタンザの根の要素 */
  readonly element: Element;
  /** 止めて、DOM から外す。useStore しているストアの提供が終わったときも、同じように止まって外れる */
  stop(): void;
}

/** 定義ごとの mount のテンプレート(1 回だけ作る) */
const mountTemplates = new Map<Def, DocumentFragment>();

/**
 * 既存の DOM の要素の中に、スタンザを 1 つ置く。命令的なコードから少しずつ入れるための入口。
 * テンプレートは定義ごとに 1 回だけ作り、置くたびに複製する。props の変わる値(LiveValue)が変わったら描き直す。
 */
export function mount<N>(stanza: StanzaComponent<any, N>, element: Element, ...[options = {}]: MountArgs<N>): Mounted {
  return place(stanza, element, options);
}

/** mount と、フォリオの handle.mount の中身。folio を渡すと、そのフォリオが止まったら一緒に止まる */
function place<N>(stanza: StanzaComponent<any, N>, element: Element, options: MountOptions<N>, folio?: AbortSignal): Mounted {
  const def = defOf(stanza, false);
  if (def.kind !== "stanza") throw new Error("mount できるのはスタンザです(フォリオは createRoot に渡します)");
  checkPlacement(def, element);
  ensureWatch();
  collectDefs(def, defs);
  let template = mountTemplates.get(def);
  if (!template) {
    const rendered = renderStanza(def);
    install(rendered);
    template = toDOM(rendered.mounts[0]!.nodes);
    listenFor(template);
    mountTemplates.set(def, template);
  }
  const root = (template.firstElementChild!.cloneNode(true)) as Element;
  const own = new AbortController();
  const signal = AbortSignal.any([app.signal, own.signal, ...(folio ? [folio] : []), ...(options.signal ? [options.signal] : [])]);
  const props = (options.props ?? {}) as Record<string, unknown>;
  if (!def.needs && Object.keys(props).length) throw new Error(`${def.id} は定義関数の引数で props を受け取っていないので、props は渡せません`);
  // もう中断されている signal なら、置かない(abort のリスナーは呼ばれないので、置くと残る)
  if (signal.aborted) return { element: root, stop: () => {} };
  element.append(root);

  let inst: Instance | undefined;
  let deps: Record<string, unknown> | undefined;
  if (def.needs) {
    deps = {};
    for (const [name, value] of Object.entries(props)) {
      if (isLive(value)) {
        Object.defineProperty(deps, name, { enumerable: true, get: () => value.get() });
        adoptSubscribe(value)(() => { if (inst) update(inst); }, { signal });
      } else {
        deps[name] = value;
      }
    }
    Object.freeze(deps);
  }
  // 起動の途中で止まることがある(connect が、読んでいるストアの提供を終わらせる、など)。外す処理は起動の前に付ける
  signal.addEventListener("abort", () => root.remove(), { once: true });
  // 起動に失敗したら(ストアが提供されていない、など)、足した要素を外して投げ直す
  try { inst = start(def, root, signal, deps, { stop: () => own.abort() }); }
  catch (error) { own.abort(); runtimeWrite(() => root.remove()); throw error; }
  return { element: root, stop: () => own.abort() };
}

/**
 * mount の置き先は、どのスタンザも描いていない要素(静的な HTML、既存のコードの要素、フォリオの根)か、島(Island)の中だけ。
 * スタンザが描いた要素の中に置くと、描き直しで消されたり、持ち主の判定が二重になったりする
 */
function checkPlacement(def: Def, element: Element) {
  if (element === rootElement) return;
  const owner = ownerElement(element);
  if (!owner) return;
  const island = element.closest("[data-island]");
  if (island && owner.contains(island)) return;   // 持ち主のスタンザの島の中(中身はスタンザの外)
  throw new Error(`${def.id}: mount の置き先 <${element.localName}> は、スタンザ ${owner.getAttribute("data-stanza")} が描いた要素の中です。置けるのは、静的な HTML か既存のコードの要素、フォリオの根、島(Island)の中だけです`);
}

interface StateCell<S> extends StateView<S> {
  /** 状態を変える。書き手には渡さない(アクションだけが呼ぶ) */
  set(next: S): void;
  /** 書き手に渡す、読むだけの実体 */
  view: StateView<S>;
  /** 前に知らせてから変わったか */
  changed: boolean;
  notify(): void;
}

/** 状態。set するとその場で描き直し(update)、描き終えてから subscribe の関数を呼ぶ。 */
function createState<S extends object>(initial: S, onChange: () => void): StateCell<S> {
  let value = structuredClone(initial);
  const listeners = new Set<(state: S) => void>();
  const cell: StateCell<S> = {
    changed: false,
    view: undefined as unknown as StateView<S>,
    get: () => value,
    set(next: S) {
      if (Object.is(next, value)) return;
      value = next;
      cell.changed = true;
      onChange();
    },
    subscribe(listener: (state: S) => void, options?: { signal?: AbortSignal }) {
      listeners.add(listener);
      const off = () => { listeners.delete(listener); };
      options?.signal?.addEventListener("abort", off, { once: true });
      return off;
    },
    notify() {
      cell.changed = false;
      for (const listener of [...listeners]) userCode(() => listener(value));
    },
  };
  cell.view = Object.freeze({ get: cell.get, subscribe: cell.subscribe });
  return cell;
}

/** root の中で、自分(root のスタンザ)が持つ要素だけを集める。入れ子のスタンザと、島(Island)の中は含めない。 */
function owned(root: Element, selector: string): Element[] {
  const all = [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)];
  return all.filter(el => ownerElement(el) === root && !islandInside(root, el));
}

/** el が、root の中にある島(Island)の中にあるか。root ごと外の島の中に mount されている場合は数えない(その島は root の持ち物ではない)。 */
function islandInside(root: Element, el: Element): boolean {
  const island = el.parentElement?.closest("[data-island]");
  return Boolean(island) && (island === root || root.contains(island!));
}

/**
 * el を持つスタンザの根の要素(el がスタンザの根なら el 自身)。
 * 差し込み口(data-slot)の要素は、それを書いたスタンザ(置かれた側)のもの。
 * 差し込み口の中身は、その差し込み口を持つスタンザを置いた側のもの。
 */
function ownerElement(el: Element): Element | null {
  const hit = el.closest("[data-stanza], [data-slot]");
  if (!hit || hit.hasAttribute("data-stanza")) {
    // フォリオの根(<html> / <body>)の中でフォリオが持つのは、自分が置いたノードの中だけ。静的な HTML と既存のコードの要素は誰のものでもない
    return hit === rootElement && el !== hit && !placedByRoot(el) ? null : hit;
  }
  if (hit === el) return el.parentElement && ownerElement(el.parentElement);   // 差し込み口の要素そのもの
  const host = ownerElement(hit);   // 差し込み口を持つスタンザ(置かれた側)
  return host && placementOwner(host);
}

/** el が、フォリオが置いたノード(根の直下と <Attach> の中身)の中にあるか。 */
function placedByRoot(el: Element): boolean {
  return rootPlaced.some(node => node === el || node.contains(el));
}

/**
 * フォリオが根の直下か <Attach> の直下に書いた条件(present)は、テンプレートの隣に、後から要素を置く。
 * その要素もフォリオが置いたノードに数える(持ち主の判定、見張り、stop で外す対象)。
 */
function adoptPlaced(template: Element, el: Element) {
  if (rootPlaced.includes(template)) rootPlaced.push(el);
}
function forgetPlaced(el: Element) {
  const at = rootPlaced.indexOf(el);
  if (at >= 0) rootPlaced.splice(at, 1);
}

/** スタンザの根の要素を置いた側(親)のスタンザの根の要素。差し込み口の直下なら、中身の持ち主。 */
function placementOwner(stanzaRoot: Element): Element | null {
  if (rootElement && rootPlaced.includes(stanzaRoot)) return rootElement;   // 置き先(<Attach to> の要素)が静的でも、置いたのはフォリオ
  const parent = stanzaRoot.parentElement;
  if (!parent) return null;
  if (parent.hasAttribute("data-slot")) {
    const host = ownerElement(parent);   // 差し込み口を持つスタンザ
    return host && placementOwner(host);
  }
  return ownerElement(parent);
}

function start(def: Def, root: Element, parentSignal: AbortSignal, deps: Record<string, unknown> | undefined, unit: Unit): Instance {
  const own = new AbortController();
  const inst: Instance = {
    def, root, deps, unit,
    signal: AbortSignal.any([parentSignal, own.signal]),
    mounted: false,
    states: [], actions: [], children: new Map(), rows: [], attached: new Map(),
    rendering: false, dirty: false,
    derived: def.derives.map(() => ({ last: undefined, listeners: new Set() })), inputs: undefined,
    stores: [],
    stop: () => own.abort(),
  };
  inst.states = def.states.map(s => createState(s.initial, () => update(inst)));
  inst.actions = def.actions.map(a => {
    const state = inst.states[a.state]!;
    return Object.fromEntries(Object.entries(a.fns).map(([name, fn]) => [name, (...args: unknown[]) => state.set(fn(state.get(), ...args))]));
  });
  inst.actions.push(Object.fromEntries(def.tasks.map((task, i) => [`$task${i}`, createTask(inst, task)])));
  if (def.needs && !deps) throw new Error(`${def.id} は定義関数の引数で props を受け取りますが、置き場所で属性が渡されていません`);
  // フォリオが提供するストア(子が起動する前に)
  for (const p of def.provides) {
    const by = `フォリオ ${def.id}`;
    if ("live" in p.source) {
      // 外の値:get はメソッドとして呼び、subscribe は解除関数も中断のときに呼ぶ(provideStore と同じ)
      const live = p.source.live;
      provide(p.store, { get: () => live.get(), subscribe: adoptSubscribe(live) as StoreEntry["subscribe"], actions: p.source.actions as StoreEntry["actions"], by, readers: new Set() }, inst.signal);
      continue;
    }
    const cell = inst.states[p.source.state]!;
    provide(p.store, { get: cell.get, subscribe: cell.subscribe as StoreEntry["subscribe"], actions: Object.freeze(inst.actions[p.source.actions]!), by, readers: new Set() }, inst.signal);
  }
  // 外の値(LiveValue)を写すチャネル。変わったら、そのチャネルだけを書き直す(フォリオは描き直さない)
  for (const write of def.writes) {
    if (!("live" in write.source)) continue;
    adoptSubscribe(write.source.live)(() => {
      if (!inst.signal.aborted) runtimeWrite(() => writeChannel(inst, write));
    }, { signal: inst.signal });
  }
  // useStore したストア。変わったら描き直す
  inst.stores = def.stores.map(store => {
    const entry = provided.get(store);
    if (!entry) {
      throw new Error(ended.has(store)
        ? `${def.id}: ストア ${store.name} が提供されていません。一度提供されましたが、その提供は終わっています(フォリオの stop、provideStore の解除)。提供し直してから、このスタンザを置き直します`
        : `${def.id}: ストア ${store.name} が提供されていません。フォリオの stores に ${store.name}.from(state, actions) を書くか、provideStore で提供します`);
    }
    entry.subscribe(() => update(inst), { signal: inst.signal });
    entry.readers.add(inst);
    inst.signal.addEventListener("abort", () => entry.readers.delete(inst), { once: true });
    return entry;
  });
  instances.set(root, inst);
  inst.signal.addEventListener("abort", () => instances.delete(root), { once: true });

  // 1. 子を動かす。一覧の行のスタンザは描画時に動かす。
  for (const el of ownedStanzas(root)) {
    if (inst.signal.aborted) break;   // 子の connect が単位を止めた。残りの子は起動しない
    if (el.hasAttribute("data-key") || inst.children.has(el) || instances.has(el)) continue;   // 先に mount したものは別に動いている
    const childDef = defById(el.getAttribute("data-stanza")!);
    inst.children.set(el, start(childDef, el, inst.signal, resolveDeps(inst, el), inst.unit));
  }

  // 2. 最初の描画(ビルドした HTML と同じはずだが、書き手の値で揃える)。一覧の行の子と条件の子もここで動く
  update(inst);
  inst.mounted = true;
  inst.inputs = inputsOf(inst);   // 親が次に描き直すとき、入力が変わっていなければ描き直さない

  // 3. connect は最初の描画後に動かす
  connectInstance(inst);
  return inst;
}

function defById(id: string): Def {
  const def = defs.get(id);
  if (!def) throw new Error(`スタンザ ${id} の定義が見つかりません。HTML とページの置き場所が食い違っています`);
  return def;
}

/** root が直接持つ子のスタンザの根の要素。 */
function ownedStanzas(root: Element): Element[] {
  return [...root.querySelectorAll("[data-stanza]")].filter(el => placementOwner(el) === root);
}

interface NeedSpec { action?: string; need?: string; store?: string; arg?: string; state?: number; bind?: string; value?: unknown }

/** 置き場所で受け取った束縛の名前(親が描き直したら、値が変わったときだけ子も描き直す)。要素ごとに覚える。 */
const boundCache = new WeakMap<Element, string[]>();
function boundNeeds(el: Element): string[] {
  let names = boundCache.get(el);
  if (!names) {
    const text = el.getAttribute("data-stanza-needs");
    names = text === null ? [] : Object.entries(JSON.parse(text) as Record<string, NeedSpec>).filter(([, need]) => need.bind !== undefined).map(([name]) => name);
    boundCache.set(el, names);
  }
  return names;
}

/** 子が親の束縛から受け取る値。浅く比べる。 */
function inputsOf(child: Instance): unknown[] {
  return boundNeeds(child.root).map(name => child.deps?.[name]);
}

/** 入力が前と変わっていれば描き直す。 */
function updateIfChanged(child: Instance) {
  const next = inputsOf(child);
  const prev = child.inputs;
  if (prev && prev.length === next.length && prev.every((v, i) => Object.is(v, next[i]))) return;
  child.inputs = next;
  update(child);
}

/**
 * useTask の実行。状態(TaskStatus)を書き、終わったら done / fail の操作を呼ぶ。
 * replace は前の実行を中断して結果を捨て、queue は前が終わるのを待ち、drop は実行中なら呼び出しを捨てる。
 */
function createTask(inst: Instance, task: Def["tasks"][number]): (arg?: unknown) => Promise<void> {
  const cell = inst.states[task.state]!;
  let running = 0;          // 実行中の数(queue で待っているものを含む)
  let latest = 0;           // 最後に始めた実行の番号(replace で古い結果を捨てる)
  let current: AbortController | undefined;
  let tail: Promise<void> = Promise.resolve();
  const set = (next: { pending: boolean; error: string | null }) => {
    const prev = cell.get() as { pending: boolean; error: string | null };
    if (prev.pending !== next.pending || prev.error !== next.error) cell.set(next);
  };
  const once = async (arg: unknown, id: number) => {
    if (inst.signal.aborted) { running--; return; }   // queue で待っている間にスタンザが止まった
    const controller = new AbortController();
    if (task.mode === "replace") { current?.abort(); current = controller; }
    const signal = AbortSignal.any([inst.signal, controller.signal]);
    let result: unknown, failure: unknown, failed = false;
    try { result = await task.fn(arg, { signal }); } catch (error) { failure = error; failed = true; }
    running--;
    const stale = inst.signal.aborted || signal.aborted || (task.mode === "replace" && id !== latest);
    if (stale) { if (!inst.signal.aborted && running === 0) set({ pending: false, error: (cell.get() as { error: string | null }).error }); return; }
    if (failed) {
      const message = failure instanceof Error ? failure.message : String(failure);
      set({ pending: running > 0, error: message });
      if (task.fail) operation(inst, task.fail)(message);
    } else {
      set({ pending: running > 0, error: null });
      if (task.done) operation(inst, task.done)(result);
    }
  };
  return (arg?: unknown) => {
    if (inst.signal.aborted) return Promise.resolve();
    if (task.mode === "drop" && running > 0) return Promise.resolve();
    const id = ++latest;
    running++;
    set({ pending: true, error: (cell.get() as { error: string | null }).error });
    if (task.mode === "queue") {
      const run = tail.then(() => once(arg, id));
      tail = run.catch(() => {});   // done / fail の操作が投げても、待っている次の実行は続ける(投げた分は run の呼び出し元に返る)
      return run;
    }
    return once(arg, id);
  };
}

/** 操作の名前から関数を引く。@ で始まるなら置き場所で受け取った依存の関数、^ で始まるならストアのアクション("^番号.名前")。 */
function operation(inst: Instance, target: string): (...args: unknown[]) => void {
  let fn: unknown;
  if (target.startsWith("@")) fn = (inst.deps as Record<string, unknown> | undefined)?.[target.slice(1)];
  else if (target.startsWith("^")) {
    const dot = target.indexOf(".");
    fn = inst.stores[Number(target.slice(1, dot))]?.actions[target.slice(dot + 1)];
  }
  else {
    // 自分のアクションは "番号.名前"(useState ごとの番号。名前が同じでも取り違えない)。useTask の実行は "$task番号"
    const dot = target.indexOf(".");
    fn = dot < 0 ? inst.actions.at(-1)?.[target] : inst.actions[Number(target.slice(0, dot))]?.[target.slice(dot + 1)];
  }
  if (typeof fn !== "function") throw new Error(`${inst.def.id}: 操作 ${target} がありません`);
  return fn as (...args: unknown[]) => void;
}

/**
 * 子の根の要素の data-stanza-needs(置き場所の属性)から、子に渡す依存を作る。
 * アクションは呼べる関数、状態は読むだけの実体。束縛は親の現在値を返す。
 */
function resolveDeps(inst: Instance, el: Element): Record<string, unknown> | undefined {
  const text = el.getAttribute("data-stanza-needs");
  if (text === null) return undefined;
  const spec = JSON.parse(text) as Record<string, NeedSpec>;
  const deps: Record<string, unknown> = {};
  for (const [name, need] of Object.entries(spec)) {
    if (need.action !== undefined || need.need !== undefined || need.store !== undefined) {
      const action = operation(inst, need.action ?? (need.need !== undefined ? `@${need.need}` : `^${need.store}`));
      deps[name] = need.arg ? () => action(argValue(inst, el, need.arg!)) : action;
    } else if (need.state !== undefined) {
      deps[name] = inst.states[need.state]!.view;
    } else if (need.bind !== undefined) {
      // 親の束縛(props)。読むたびに親のいまの値を引く
      Object.defineProperty(deps, name, { enumerable: true, get: () => valueAt(inst, el, need.bind!) });
    } else {
      deps[name] = need.value;
    }
  }
  return Object.freeze(deps);
}

/** 置かれたインスタンスの振る舞いを起動する。DOM を外すと signal が中断される。 */
function connectInstance(inst: Instance) {
  const { signal } = inst;
  if (signal.aborted) return;
  userCode(() => {
    for (const connect of inst.def.connects) {
      connect({
        signal,
        use: handle => useIn(inst, handle),
        unsafeElement: handle => rawOf(handle) as HTMLElement,
      });
    }
  });
}

function useIn(inst: Instance, handle: unknown): never {
  const info = (handle as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
  if (!info) throw new TypeError(`${inst.def.id}: use に渡せない値です`);
  if (info.owner !== inst.def) throw new Error(`${inst.def.id}: 別のスタンザ(${info.owner.id})のハンドルを use しています`);
  switch (info.kind) {
    case "state": return inst.states[info.index]!.view as never;
    case "actions": return inst.actions[info.index] as never;
    case "needs": return inst.deps as never;
    case "store": {
      const entry = inst.stores[info.index]!;
      return Object.freeze({ get: entry.get, subscribe: entry.subscribe, actions: entry.actions }) as never;
    }
    case "task": {
      const cell = inst.states[inst.def.tasks[info.index]!.state]!;
      const run = operation(inst, `$task${info.index}`) as unknown as (arg?: unknown) => Promise<void>;
      return Object.freeze({ get: cell.get, subscribe: cell.subscribe, run }) as never;
    }
    case "derive": {
      const cell = inst.derived[info.index]!;
      return Object.freeze({
        get: () => deriveAt(inst, info.index),
        subscribe(listener: (value: object) => void, options?: { signal?: AbortSignal }) {
          if (cell.last === undefined) cell.last = deriveAt(inst, info.index);
          cell.listeners.add(listener);
          const off = () => { cell.listeners.delete(listener); };
          options?.signal?.addEventListener("abort", off, { once: true });
          return off;
        },
      }) as never;
    }
    case "each": return rowsLive(inst, info.index) as never;
    case "ref": {
      const tag = inst.def.refs[info.name]!;
      if (tag === "island") {
        // 島は生の要素を渡す。中はランタイムの外で、外のライブラリが自由に書いてよい
        if (owned(inst.root, "template[data-each]").some(t => (t as HTMLTemplateElement).content.querySelector(`[data-island][data-ref="${info.name}"]`))) {
          throw new Error(`${inst.def.id}: 島 ${info.name} は一覧の行の中にあります。use(rows).ref(key, ${info.name}) で引きます`);
        }
        const el = owned(inst.root, `[data-island][data-ref="${info.name}"]`)[0];
        if (!el) throw new Error(`${inst.def.id}: 島 ${info.name} の要素が見つかりません`);
        return islandOf(el) as never;
      }
      // 一覧の行の中の ref は行ごとにあるので、use(rows).ref(key, ref) で引く
      for (const template of owned(inst.root, "template[data-each]") as HTMLTemplateElement[]) {
        const inRow = [...template.content.querySelectorAll(`[data-ref="${info.name}"]`)].some(el => !el.closest("[data-stanza]"));
        if (inRow) throw new Error(`${inst.def.id}: ref ${info.name} は一覧の行の中にあります。use(rows).ref(key, ${info.name}) で引きます`);
      }
      const el = owned(inst.root, `[data-ref="${info.name}"]`)[0];
      if (!el) throw new Error(`${inst.def.id}: ref ${info.name} の要素が見つかりません`);
      if (el.localName !== tag) throw new Error(`${inst.def.id}: ref ${info.name} は <${tag}> のはずですが <${el.localName}> です`);
      return handleOf(el) as never;
    }
  }
}

// ---- 島 ----

/** 島の生の要素に setTrustedHTML を足して返す。型(IslandElement)は innerHTML などの書き込みを禁じ、書き込みをここに集める。 */
function islandOf(el: Element): Element {
  if (!Object.hasOwn(el, "setTrustedHTML")) {
    Object.defineProperty(el, "setTrustedHTML", {
      value(html: TrustedHTML) { (this as { innerHTML: string | TrustedHTML }).innerHTML = html; },
    });
  }
  return el;
}

// ---- 要素の取っ手 ----

const RAW = Symbol("poetic.stanza.raw");
const handles = new WeakMap<Element, ElementHandle>();

function rawOf(value: unknown): Node | null {
  if (value instanceof Node) return value;
  const raw = (value as { [RAW]?: Element } | null)?.[RAW];
  if (!raw) throw new TypeError("要素の取っ手ではありません");
  return raw;
}

/** 取っ手で value を書けない <input> の type(value が content 属性に映る、または書けない)。値は JSX の属性と状態で書く */
const FIXED_VALUE_TYPES = new Set(["checkbox", "radio", "hidden", "button", "submit", "reset", "image", "file"]);

/** 見た目を作らない操作だけを持つ取っ手。属性・テキスト・構造・スタイルには触れない。 */
function handleOf(el: Element): ElementHandle {
  const cached = handles.get(el);
  if (cached) return cached;
  const html = el as HTMLElement;
  const handle: Record<string | symbol, unknown> = {
    [RAW]: el,
    addEventListener(type: string, listener: (event: Event) => void, options: { signal?: AbortSignal }) {
      if (!options?.signal) throw new Error("addEventListener には connect の signal を渡します");
      el.addEventListener(type, listener, options);
    },
    focus: (options?: FocusOptions) => html.focus(options),
    blur: () => html.blur(),
    scrollIntoView: (options?: boolean | ScrollIntoViewOptions) => el.scrollIntoView(options),
    getBoundingClientRect: () => el.getBoundingClientRect(),
    setPointerCapture: (id: number) => el.setPointerCapture(id),
    releasePointerCapture: (id: number) => el.releasePointerCapture(id),
    hasPointerCapture: (id: number) => el.hasPointerCapture(id),
    contains: (other: unknown) => other !== null && el.contains(rawOf(other)),
  };
  const property = (name: string, writable: boolean, check?: () => void) => Object.defineProperty(handle, name, {
    enumerable: true,
    get: () => (el as unknown as Record<string, unknown>)[name],
    set: writable ? (value: unknown) => { check?.(); (el as unknown as Record<string, unknown>)[name] = value; } : undefined,
  });
  // 取っ手で value を書けるのは、利用者が編集する値を持つ欄だけ。ほかの type は、value が content 属性に映る(DOM を書くことになる)か、書けない
  const editable = () => {
    const type = (el.getAttribute("type") ?? "").toLowerCase();
    if (!FIXED_VALUE_TYPES.has(type)) return;
    const hint = type === "checkbox" || type === "radio" ? "チェックの状態は取っ手の checked で動かします"
      : type === "file" ? "選んだファイルは利用者の操作だけが決めます"
      : "";
    throw new Error(`<input type="${type}"> の value は、取っ手では書けません(利用者が編集する値ではありません)。value は JSX の属性に書き、変わる値は状態から束縛します(value={state.bind.x})${hint && `。${hint}`}`);
  };
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    property("value", true, el instanceof HTMLInputElement ? editable : undefined);
    property("selectionStart", false);
    property("selectionEnd", false);
    handle.select = () => el.select();
    handle.setSelectionRange = (start: number | null, end: number | null, direction?: "forward" | "backward" | "none") => el.setSelectionRange(start, end, direction);
  }
  if (el instanceof HTMLInputElement) property("checked", true);
  if (el instanceof HTMLSelectElement) property("value", true);
  if (el instanceof HTMLDialogElement) {
    handle.showModal = () => el.showModal();
    handle.close = (returnValue?: string) => el.close(returnValue);
    property("open", false);
  }
  Object.freeze(handle);
  handles.set(el, handle as unknown as ElementHandle);
  return handle as unknown as ElementHandle;
}

/** use(rows):一覧の行の要素と、行の中の ref を引く。 */
function rowsLive(inst: Instance, index: number): RowsLive {
  const container = () => {
    // 一覧が present の付いた要素の中にあって、いまは置かれていないなら、行はない(空の一覧と同じに扱う)
    return owned(inst.root, `template[data-each="${index}"]`)[0]?.parentElement ?? undefined;
  };
  const rowElement = (key: string) => [...(container()?.children ?? [])].find(el => el.getAttribute("data-key") === key);
  const checkRef = (ref: RefMarker) => {
    if (ref.owner !== inst.def) throw new Error(`${inst.def.id}: 別のスタンザの ref です`);
  };
  return {
    element(key) {
      const el = rowElement(key);
      return el && handleOf(el);
    },
    ref(key: string, ref: RefMarker): never {
      checkRef(ref);
      const row = rowElement(key);
      if (!row) return undefined as never;
      const el = [row, ...row.querySelectorAll(`[data-ref="${ref.name}"]`)]
        .find(e => e.getAttribute("data-ref") === ref.name && ownerElement(e) === inst.root);
      if (el && ref.tag === "island") return islandOf(el) as never;   // 島は生の要素
      return (el && handleOf(el)) as never;
    },
    keyOf(event, ref) {
      if (ref) checkRef(ref);
      const box = container();
      if (!box) return undefined;
      let inRef = !ref;
      for (let el = event.target instanceof Element ? event.target : null; el && el !== box; el = el.parentElement) {
        if (ref && el.getAttribute("data-ref") === ref.name) inRef = true;
        if (el.parentElement === box) {
          const key = el.getAttribute("data-key");
          return key !== null && inRef ? key : undefined;
        }
      }
      return undefined;
    },
  };
}

// ---- 描き直し ----

/** 描き直したら、focus の束縛が true になった要素へフォーカスを移す(描き終えてから)。 */
const pendingFocus: Element[] = [];

/**
 * 状態が変わったら、その場で描き直す。描き直しの最中に変わったら、終わってからもう一度描く。
 * 描き終えてから、変わった状態の subscribe の関数を、最後の値で呼ぶ。
 */
function update(inst: Instance) {
  if (inst.signal.aborted) return;
  if (inst.rendering) { inst.dirty = true; return; }
  inst.rendering = true;
  try {
    let rounds = 0;
    do {
      if (++rounds > 100) throw new Error(`${inst.def.id}: 描き直しの中で状態が変わり続けています`);
      inst.dirty = false;
      runtimeWrite(() => render(inst));
    } while (inst.dirty);
  } finally {
    inst.rendering = false;
  }
  flushFocus();
  if (DEV) renders[inst.def.id] = (renders[inst.def.id] ?? 0) + 1;
  // subscribe の関数が状態を変えると、ここに入れ子で戻ってくる。変え続けるなら、スタックが溢れる前に知らせる
  if (++notifying > 100) { notifying = 0; throw new Error(`${inst.def.id}: subscribe の中で状態が変わり続けています`); }
  try {
    for (const state of inst.states) if (state.changed) state.notify();
    // 購読された派生の値は、浅く比べて変わったときだけ知らせる
    inst.derived.forEach((cell, index) => {
      if (!cell.listeners.size) return;
      const next = deriveAt(inst, index);
      if (cell.last && shallowEqual(cell.last, next)) return;
      cell.last = next;
      for (const listener of [...cell.listeners]) userCode(() => listener(next));
    });
  } finally {
    if (notifying > 0) notifying--;
  }
}

/** 知らせ(subscribe の関数の呼び出し)の入れ子の深さ。 */
let notifying = 0;

function shallowEqual(a: object, b: object): boolean {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** 一覧と派生の値の出どころの、いまの値。 */
function sourceAt(inst: Instance, source: Source): object {
  if (typeof source === "number") return inst.states[source]!.get();
  if (source !== "needs") return inst.stores[Number(source.slice(1))]!.get();
  return inst.deps ?? {};
}

function deriveAt(inst: Instance, index: number): object {
  const derive = inst.def.derives[index]!;
  return derive.fn(sourceAt(inst, derive.state));
}

function flushFocus() {
  for (const el of pendingFocus.splice(0)) {
    if (el.isConnected && !el.contains(document.activeElement)) (el as HTMLElement).focus();
  }
}

/** チャネルの値を <html> に書く(ルートの根が <body> でも。チャネルのセレクタは :root を見る)。 */
/** チャネルが <html> に書く属性の名前(見張りは、これだけを持ち主の書き込みとして見る) */
const channelAttrs = new Set<string>();
/** いまのフォリオが <html> に書いた属性と CSS 変数の名前。stop と起動失敗の巻き戻しで、これだけを外す */
const written = { attrs: new Set<string>(), vars: new Set<string>(), styleAdded: false };

function writeSlot(root: Element, channel: ChannelValue<Shape>, key: string, value: unknown) {
  const slot = channel.slot(key);
  if (slot.target === "attr") { channelAttrs.add(slot.name); written.attrs.add(slot.name); }
  else {
    if (!written.vars.size) written.styleAdded = !root.hasAttribute("style");
    written.vars.add(slot.name);
  }
  const text = channel.shape[key]!.format(value);
  if (slot.target === "attr") root.setAttribute(slot.name, text);
  else (root as HTMLElement).style.setProperty(slot.name, text);
}

/** チャネル 1 つを、元(フォリオの状態か、外の LiveValue)のいまの値で <html> に書く(呼ぶ側が runtimeWrite で囲む) */
function writeChannel(inst: Instance, write: WriteEntry) {
  const source = "live" in write.source ? write.source.live.get() : inst.states[write.source.state]!.get();
  const values = write.map(source);
  for (const key of Object.keys(write.channel.shape)) writeSlot(document.documentElement, write.channel, key, values[key]);
}

/** フォリオが書いたチャネルの値を外す。もとからあった属性と、ほかの style の宣言は残す(呼ぶ側が runtimeWrite で囲む)。 */
function clearSlots(root: Element) {
  for (const name of written.attrs) root.removeAttribute(name);
  for (const name of written.vars) (root as HTMLElement).style.removeProperty(name);
  // style 属性ごとチャネルが作ったなら、空になった属性も外す
  if (written.styleAdded && root.getAttribute("style")?.trim() === "") root.removeAttribute("style");
  written.attrs.clear();
  written.vars.clear();
  written.styleAdded = false;
}

/**
 * 一覧を項目に合わせる。キーが同じ行は同じ要素を使い回し(フォーカスや入力中の値が残る)、
 * 新しいキーだけ <template data-each> を複製し、なくなったキーの行は外す。並びは moveBefore で直す。
 */
/**
 * 一覧ごとに、キーから項目への表を作る。行の中の条件(present)と束縛がこの表を引くので、描き直しの最初に作る。
 */
function collectRows(inst: Instance) {
  inst.def.eaches.forEach((each, index) => {
    const rows = new Map<string, object>();
    for (const item of each.items(sourceAt(inst, each.state))) {
      const key = each.key(item);
      if (rows.has(key)) throw new Error(`${inst.def.id}: 一覧のキー ${key} が重複しています`);
      rows.set(key, item);
    }
    inst.rows[index] = rows;
  });
}

function reconcile(inst: Instance) {
  inst.def.eaches.forEach((_, index) => {
    const template = owned(inst.root, `template[data-each="${index}"]`)[0] as HTMLTemplateElement | undefined;
    // 一覧が present の付いた要素の中にあって、いまは置かれていない
    if (!template) return;
    const rows = inst.rows[index]!;
    const container = template.parentElement!;
    // 行がスタンザなら、そのスタンザのテンプレート(<body> の最後)を複製する
    const rowStanza = template.getAttribute("data-row-stanza");
    const source = rowStanza === null ? template : stanzaTemplate(rowStanza);
    const needs = template.getAttribute("data-stanza-needs");
    const existing = new Map<string, Element>();
    for (const el of container.children) {
      const key = el.getAttribute("data-key");
      if (key !== null) existing.set(key, el);
    }
    let cursor: Element = template;
    for (const key of rows.keys()) {
      let el = existing.get(key);
      existing.delete(key);
      if (!el) {
        el = (source.content.firstElementChild!.cloneNode(true)) as Element;
        el.setAttribute("data-key", key);
        if (needs !== null) el.setAttribute("data-stanza-needs", needs);
        container.insertBefore(el, cursor.nextSibling);
        whens(inst, el);   // 新しい行の中の条件(行がスタンザなら、その条件は行のスタンザが見る)
      } else if (cursor.nextElementSibling !== el) {
        // moveBefore は要素の状態(フォーカスなど)を保ったまま動かす。ない環境では insertBefore
        const move = (container as unknown as { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
        if (move) move.call(container, el, cursor.nextSibling);
        else container.insertBefore(el, cursor.nextSibling);
      }
      cursor = el;
    }
    for (const el of existing.values()) {
      stopInside(inst, el);
      el.remove();
    }
    // 行がスタンザなら、キーごとにインスタンスを作る。props の束縛が変わったら描き直す
    for (const el of container.children) {
      if (inst.signal.aborted) return;   // 行の connect が単位を止めた
      const key = el.getAttribute("data-key");
      const id = el.getAttribute("data-stanza");
      if (key === null || id === null) continue;
      const child = inst.attached.get(el);
      if (child) { updateIfChanged(child); continue; }
      const childDef = defById(id);
      const started = start(childDef, el, inst.signal, resolveDeps(inst, el), inst.unit);
      inst.attached.set(el, started);
    }
  });
}

const stanzaTemplates = new Map<string, HTMLTemplateElement>();

function stanzaTemplate(id: string): HTMLTemplateElement {
  let template = stanzaTemplates.get(id);
  if (!template) {
    template = [...document.querySelectorAll("template[data-stanza-template]")].find(t => t.getAttribute("data-stanza-template") === id) as HTMLTemplateElement | undefined;
    if (!template) throw new Error(`スタンザ ${id} のテンプレートが見つかりません`);
    stanzaTemplates.set(id, template);
  }
  return template;
}

/** el(とその中)にある、inst が置いたインスタンスを止めて忘れる。 */
function stopInside(inst: Instance, el: Element) {
  for (const [rowEl, child] of inst.attached) {
    if (el.contains(rowEl)) { child.stop(); inst.attached.delete(rowEl); }
  }
  for (const [childEl, child] of inst.children) {
    if (el.contains(childEl)) { child.stop(); inst.children.delete(childEl); }
  }
}

/**
 * present={束縛}:条件を見て、要素を複製して置く・外す。置いた要素の中に固定で置いたスタンザは、ここで動かす
 * (一覧の行は、続く reconcile が作る)。置いた要素の中の条件も、続けて見る。
 */
function whens(inst: Instance, scope: Element = inst.root) {
  const templates = [...scope.querySelectorAll("template[data-when]")].filter(t => ownerElement(t) === inst.root) as HTMLTemplateElement[];
  for (const template of templates) {
    const next = template.nextElementSibling;
    const shown = next?.hasAttribute("data-when-shown") ? next : null;
    const path = template.getAttribute("data-when")!;
    if (inGoneRow(inst, template, path)) continue;   // なくなった行は、続く reconcile が外す
    const want = Boolean(valueAt(inst, template, path));
    if (want && !shown) {
      const el = template.content.firstElementChild!.cloneNode(true) as Element;
      template.after(el);
      adoptPlaced(template, el);
      for (const childEl of [el, ...el.querySelectorAll("[data-stanza]")]) {
        if (inst.signal.aborted) return;   // 置いた子の connect が単位を止めた。続きは置かない
        if (!childEl.hasAttribute("data-stanza") || placementOwner(childEl) !== inst.root || childEl.hasAttribute("data-key")) continue;
        const childDef = defById(childEl.getAttribute("data-stanza")!);
        inst.children.set(childEl, start(childDef, childEl, inst.signal, resolveDeps(inst, childEl), inst.unit));
      }
      whens(inst, el);
    } else if (!want && shown) {
      stopInside(inst, shown);
      shown.remove();
      forgetPlaced(shown);
    }
  }
}

/** 行の項目を引く条件が、項目のなくなった行の中にあるか。 */
function inGoneRow(inst: Instance, el: Element, path: string): boolean {
  const source = parsePath(path).source;
  if (!source.startsWith("r")) return false;
  const key = el.closest("[data-key]")?.getAttribute("data-key");
  return key != null && !inst.rows[Number(source.slice(1))]?.has(key);
}

/**
 * 条件(&&)を見て、子のスタンザを DOM ごと置く・外す。
 * 置いた子の差し込み口に自分の中身(children)があれば、その中のスタンザと条件もここで動かす。置いたら true を返す(中身の束縛を描き直す)。
 */
function lifecycle(inst: Instance): boolean {
  let placed = false;
  for (const template of owned(inst.root, "template[data-stanza-when]") as HTMLTemplateElement[]) {
    if (inst.signal.aborted) return false;   // 置いた子の connect が単位を止めた
    const id = template.content.firstElementChild!.getAttribute("data-stanza")!;
    const next = template.nextElementSibling;
    const current = next?.getAttribute("data-stanza") === id ? instances.get(next!) : undefined;
    const want = Boolean(valueAt(inst, template, template.getAttribute("data-stanza-when")!));
    const childDef = defById(id);
    if (want && !current) {
      const el = template.content.firstElementChild!.cloneNode(true) as Element;
      template.after(el);
      adoptPlaced(template, el);
      inst.children.set(el, start(childDef, el, inst.signal, resolveDeps(inst, el), inst.unit));
      // 差し込み口の中身にある、自分が置いたスタンザと条件
      for (const childEl of el.querySelectorAll("[data-stanza]")) {
        if (inst.signal.aborted) return false;
        if (placementOwner(childEl) !== inst.root || childEl.hasAttribute("data-key") || inst.children.has(childEl)) continue;
        inst.children.set(childEl, start(defById(childEl.getAttribute("data-stanza")!), childEl, inst.signal, resolveDeps(inst, childEl), inst.unit));
      }
      whens(inst, el);
      placed = true;
    } else if (!want && current) {
      stopInside(inst, next!);   // 差し込み口の中身に自分が置いたスタンザ
      next!.remove();
      forgetPlaced(next!);
    }
  }
  return placed;
}

/** data-bind / data-on の値の場所(Binding.path)から、いまの値を引く。is(…) / not() の比較も当てる。 */
function valueAt(inst: Instance, el: Element, path: string): unknown {
  const parsed = parsePath(path);
  return applyTest(parsed, rawValueAt(inst, el, parsed.source, parsed.key, path));
}

/** 操作の引数の値。束縛の場所か、名前付きの値(argPath が "%7B" で始めて書いたもの) */
function argValue(inst: Instance, el: Element, text: string): unknown {
  if (!text.startsWith("%7B")) return valueAt(inst, el, text);
  const spec = JSON.parse(decodeURIComponent(text)) as Record<string, { b?: string; v?: unknown }>;
  const value: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(spec)) value[key] = entry.b !== undefined ? valueAt(inst, el, entry.b) : entry.v;
  return value;
}

function rawValueAt(inst: Instance, el: Element, source: string, key: string | undefined, path: string): unknown {
  if (source === "n" && key !== undefined) {
    const dot = key.indexOf(".");
    const value = inst.deps?.[dot < 0 ? key : key.slice(0, dot)];
    return dot < 0 ? value : dig(value, key.slice(dot + 1));
  }
  if (source.startsWith("s")) return dig(inst.stores[Number(source.slice(1))]!.get(), key);
  if (source.startsWith("d")) return dig(deriveAt(inst, Number(source.slice(1))), key);
  if (source.startsWith("r")) {
    const row = el.closest("[data-key]");
    const item = row && inst.rows[Number(source.slice(1))]?.get(row.getAttribute("data-key")!);
    if (!item) throw new Error(`${inst.def.id}: 行の項目が見つかりません(${path})`);
    return dig(item, key);
  }
  return dig(inst.states[Number(source)]!.get(), key);
}

function render(inst: Instance) {
  collectRows(inst);
  whens(inst);
  reconcile(inst);
  // 子を起動した先(connect)で、この単位が止まることがある。止まったら、外したチャネルの値を書き戻さず、続きも描かない
  if (inst.signal.aborted) return;
  for (const write of inst.def.writes) writeChannel(inst, write);
  for (const el of owned(inst.root, "[data-bind]")) {
    for (const entry of el.getAttribute("data-bind")!.split(" ")) {
      const separator = entry.indexOf(":");
      if (separator < 0) continue;
      const name = decodeURIComponent(entry.slice(0, separator));
      const path = entry.slice(separator + 1);
      const value = valueAt(inst, el, path);
      if (name === "#text") {
        const text = value === undefined || value === null ? "" : String(value);
        if (el.textContent !== text) el.textContent = text;
        continue;
      }
      if (name === "focus") {
        // false から true になったときだけ動かす。最初の描画にある要素は動かさない(新しく複製した行は動かす)
        const want = Boolean(value);
        const before = focused.get(el) ?? (inst.mounted ? false : want);
        focused.set(el, want);
        if (want && !before) pendingFocus.push(el);
        continue;
      }
      const text = attrText(el.localName, name, value);
      if (el.namespaceURI === "http://www.w3.org/2000/svg" && name.toLowerCase() === "xlink:href") {
        const namespace = "http://www.w3.org/1999/xlink";
        if (text === null) el.removeAttributeNS(namespace, "href");
        else if (el.getAttributeNS(namespace, "href") !== text) el.setAttributeNS(namespace, "xlink:href", text);
        continue;
      }
      if (text === null) { if (el.hasAttribute(name)) el.removeAttribute(name); }
      else if (el.getAttribute(name) !== text) el.setAttribute(name, text);
    }
  }
  if (lifecycle(inst)) { render(inst); return; }   // 差し込み口の中身を置いたので、その束縛と一覧を描く
  // 親の束縛を受け取っている子は、その値が変わったときだけ描き直す(一覧の行の子は reconcile が見ている)
  for (const child of inst.children.values()) if (boundNeeds(child.root).length) updateIfChanged(child);
}

/** focus の束縛の、前の値。 */
const focused = new WeakMap<Element, boolean>();

/** data-on の操作を、document に付けた 1 つのリスナーで配る。イベントの種類ごとに 1 回だけ付ける */
const listening = new Set<string>();

/** source(とその中のテンプレート)にある data-on のイベントの種類に、まだなら委譲のリスナーを付ける */
function listenFor(source: Document | DocumentFragment | Element) {
  const types = new Set<string>();
  const scan = (from: Document | DocumentFragment | Element) => {
    const all = from instanceof Element && from.hasAttribute("data-on") ? [from, ...from.querySelectorAll("[data-on]")] : [...from.querySelectorAll("[data-on]")];
    for (const el of all) {
      for (const entry of el.getAttribute("data-on")!.split(" ")) types.add(entry.split(":")[0]!);
    }
    for (const template of from.querySelectorAll("template")) scan((template as HTMLTemplateElement).content);
  };
  scan(source);
  for (const type of types) {
    if (listening.has(type)) continue;
    listening.add(type);
    // 泡立たないイベント(focus、blur、mouseenter など)は、document まで上がってこないので捕獲で受ける
    const capture = NON_BUBBLING.has(type);
    document.addEventListener(type, event => {
      // Text ノードは親の要素から辿る。document や window(ページ本体の scroll など)は照合しない
      const target = event.target;
      for (let el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null; el; el = el.parentElement) {
        const entry = el.getAttribute("data-on")?.split(" ").find(e => e.startsWith(type + ":"));
        if (!entry) continue;
        const owner = ownerElement(el);
        const inst = owner && instances.get(owner);
        if (!inst) return;
        const spec = entry.slice(type.length + 1);
        const at = spec.indexOf("=");   // 引数の束縛の場所にも "=" が入りうる(is(…))ので、最初の "=" で分ける
        const [name, arg] = at < 0 ? [spec, undefined] : [spec.slice(0, at), spec.slice(at + 1)];
        const action = operation(inst, name);
        if (arg) action(argValue(inst, el, arg));
        else action();
        return;
      }
    }, { signal: app.signal, capture });
  }
}

const NON_BUBBLING = new Set(["focus", "blur", "mouseenter", "mouseleave", "pointerenter", "pointerleave", "load", "error", "scroll", "toggle", "invalid"]);

// ---- 開発時の見張り ----
// DOM を書いてよいのはランタイムの描き直しだけ。それ以外の変化(connect の中で属性やテキストを書くなど)を見つけて知らせ、
// スタンザごとに数える(window.__stanza.violations)。本番の束には入らない。

let observer: MutationObserver | null = null;
/** ランタイムが書いている最中の深さ。0 のときの変化は、ランタイム以外のもの */
let depth = 0;
const violations: Record<string, number> = {};
/** スタンザごとの描き直しの回数(開発時だけ) */
const renders: Record<string, number> = {};

function watch(signal: AbortSignal) {
  observer = new MutationObserver(report);
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  (globalThis as { __stanza?: unknown }).__stanza = { violations, renders };
  signal.addEventListener("abort", () => { observer?.disconnect(); observer = null; }, { once: true });
}

/** ランタイムが DOM を書く区間。前にたまった変化はランタイム以外のものとして知らせ、区間の中の変化は捨てる。 */
function runtimeWrite<T>(fn: () => T): T {
  if (!observer) return fn();
  if (depth++ === 0) report(observer.takeRecords());
  try { return fn(); }
  finally { if (--depth === 0) observer?.takeRecords(); }
}

/** 書き手のコード(connect、subscribe)を呼ぶ区間。描き直しの中から呼んでも、ここでの変化は見張る。 */
function userCode<T>(fn: () => T): T {
  if (!observer || depth === 0) return fn();
  observer.takeRecords();   // ここまではランタイムの変化
  const saved = depth;
  depth = 0;
  try { return fn(); }
  finally { if (observer) report(observer.takeRecords()); depth = saved; }
}

function report(records: MutationRecord[]) {
  for (const record of records) {
    const target = record.target instanceof Element ? record.target : record.target.parentElement;
    if (!target || target.closest("head")) continue;   // 開発サーバーが足すスタイルなど
    // 島の中はランタイムの外(外のライブラリや contenteditable が書く)。島の中に mount したスタンザの中は見る
    const island = target.closest("[data-island]");
    const inner = target.closest("[data-stanza]");
    if (island && !(inner && inner !== island && island.contains(inner))) continue;
    // <dialog> と <details> の open は、ブラウザ(showModal や利用者の操作)が書く
    if (record.type === "attributes" && record.attributeName === "open" && (target.localName === "dialog" || target.localName === "details")) continue;
    if (record.type === "childList" && [...record.addedNodes, ...record.removedNodes].every(node => node.nodeName === "VITE-ERROR-OVERLAY")) continue;
    // スタンザの外(静的な HTML と、そこを書く既存のコード)は見ない。ルートの根(<html> / <body>)の中で
    // ルートが持つのは <Attach> に置いたスタンザだけで、静的な部分は見ない。<html> の属性はチャネルが書く
    if (record.type === "attributes" && target === document.documentElement && target !== rootElement) {
      if (rootElement && channelAttrs.has(record.attributeName!)) report1(rootElement.getAttribute("data-stanza")!, record, target);
      continue;
    }
    // 持ち主のスタンザに数える(差し込み口の中身は、置いた側のもの)
    const host = ownerElement(target);
    if (!host || (host === rootElement && !placedByRoot(target))) continue;
    report1(host.getAttribute("data-stanza")!, record, target);
  }
}

function report1(id: string, record: MutationRecord, target: Element) {
  violations[id] = (violations[id] ?? 0) + 1;
  const what = record.type === "attributes" ? `属性 ${record.attributeName}` : record.type === "characterData" ? "テキスト" : "子要素";
  console.error(`[stanza] ${id}: 描き直し以外で DOM が変わりました(${what})`, target);
}
