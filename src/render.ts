// view の木を、描いた結果の木(OutNode)と CSS にする。ブラウザのランタイムが、定義ごとに 1 回だけ呼ぶ(テストは Node から呼ぶ)。

import { ActionRef, applyTest, argBindings, argPath, Binding, collectDefs, defOf, dig, HANDLE, RefMarker, ROOT_TAGS, type Def, type FolioComponent, type HandleInfo, type Source } from "./define.ts";
import type { Child, EachNode, ElementNode, AttachNode, PlaceNode, SlotNode, WhenNode } from "./jsx-runtime.ts";
import { attrText } from "./attr.ts";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

// ---- 描いた結果の木と、書き出し先 ----
// 描く処理は、要素とテキストだけの小さな木(OutNode)を作る。それを書き出し先で形にする:
// - toDOM:ブラウザ。createElement / setAttribute / createTextNode で組み立てる(HTML を解析しない。innerHTML も Trusted Types のポリシーも要らない)
// - toHTML:テスト(Node には DOM がない)。いずれ最初の HTML が要るときにも使える

export type OutNode =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "element"; readonly tag: string; readonly attrs: readonly (readonly [string, string])[]; readonly children: readonly OutNode[] };

const textNode = (text: string): OutNode => ({ kind: "text", text });
const elementNode = (tag: string, attrs: Iterable<readonly [string, string]>, children: readonly OutNode[] = []): OutNode => ({ kind: "element", tag, attrs: [...attrs], children });

const escapeText = (text: string) => text.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const escapeAttr = (text: string) => text.replace(/[&"<>]/g, c => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[c]!);

/** 文字列の書き出し先。値はここでエスケープする(空の値の属性は名前だけ書く) */
export function toHTML(nodes: readonly OutNode[]): string {
  return nodes.map(node => {
    if (node.kind === "text") return escapeText(node.text);
    const open = `<${node.tag}${node.attrs.map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${escapeAttr(v)}"`)).join("")}>`;
    return VOID.has(node.tag) ? open : `${open}${toHTML(node.children)}</${node.tag}>`;
  }).join("");
}

const SVG_NS = "http://www.w3.org/2000/svg";
const MATHML_NS = "http://www.w3.org/1998/Math/MathML";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/**
 * DOM の書き出し先。名前空間は親から引き継ぎ、<svg> と <math> で切り替え、<foreignObject> の中は HTML に戻す。
 * <template> の子は content に入れる(文書の中で動かない入れ物として使う)。
 */
export function toDOM(nodes: readonly OutNode[], namespace: string | null = null): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (const node of nodes) fragment.append(buildNode(node, namespace));
  return fragment;
}

function buildNode(node: OutNode, parentNamespace: string | null): Node {
  if (node.kind === "text") return document.createTextNode(node.text);
  const namespace = node.tag === "svg" ? SVG_NS : node.tag === "math" ? MATHML_NS : parentNamespace;
  const el = namespace ? document.createElementNS(namespace, node.tag) : document.createElement(node.tag);
  for (const [name, value] of node.attrs) {
    if (namespace === SVG_NS && name === "xlink:href") el.setAttributeNS(XLINK_NS, name, value);
    else el.setAttribute(name, value);
  }
  const childNamespace = namespace === SVG_NS && node.tag === "foreignObject" ? null : namespace;
  const into = node.tag === "template" && !namespace ? (el as HTMLTemplateElement).content : el;
  for (const child of node.children) into.append(buildNode(child, childNamespace));
  return el;
}

/** 一覧の行を描いているときの、行の項目。item が null なら行のテンプレート(値は書かない)。 */
interface Row {
  index: number;
  item: object | null;
}

interface Context {
  css: Def[];
  rootAttrs: Map<string, string>;
  rootVars: Map<string, string>;
  /** 一覧の行に置くスタンザのテンプレート(ID → 根の要素)。文書に 1 回ずつ入れる */
  templates: Map<string, OutNode>;
  /** テンプレートを描いている深さ。0 より大きい間は、一覧の初期の行を書かない(複製したときに描く) */
  templating: number;
  /** children を渡したスタンザ(差し込み口の中身の持ち主)。CSS を差し込み口の中にもスコープする */
  slotOwners: Set<Def>;
}

/** 描いた結果。ブラウザのランタイムが、置き場所に足し、テンプレートと CSS を文書に入れる。 */
export interface Rendered {
  /** 置き場所ごとの中身。target が空なら根そのもの(ルートの直下の子、スタンザ 1 つを描いたときの根)、ほかは <Attach to> の順 */
  mounts: { target: string; nodes: OutNode[] }[];
  /** 一覧の行に置くスタンザのテンプレート(ID → 根の要素)。<template data-stanza-template> として文書に入れる */
  templates: Map<string, OutNode>;
  /** 定義ごとの、@scope で包んだ CSS(描いた順) */
  styles: { id: string; css: string }[];
  /** styles をつないだもの */
  css: string;
  /** フォリオのチャネルの初期値(<html> の属性と CSS 変数) */
  rootAttrs: Map<string, string>;
  rootVars: Map<string, string>;
}

function newContext(): Context {
  return { css: [], rootAttrs: new Map(), rootVars: new Map(), templates: new Map(), templating: 0, slotOwners: new Set() };
}

function finish(ctx: Context, mounts: Rendered["mounts"]): Rendered {
  const styles = ctx.css.map(def => ({ id: def.id, css: scopedCss(def, ctx.slotOwners.has(def)) })).filter(s => s.css);
  return { mounts, templates: ctx.templates, styles, css: styles.map(s => s.css).join("\n"), rootAttrs: ctx.rootAttrs, rootVars: ctx.rootVars };
}

/**
 * フォリオ(根が <html> / <body>)を描く。根の要素は既存のものを引き継ぐので作らず、
 * 直下の子(根の末尾に足す)と、<Attach to> ごとの子のマークアップを作る。ID は ids に続けて振る(ブラウザのランタイムは、mount で先に振った ID を渡す)。
 */
export function renderFolio(root: FolioComponent, ids?: Map<string, Def>): Rendered {
  const def = defOf(root);
  if (def.kind !== "folio") throw new Error(`${def.id}: フォリオではありません。folio(…) で定義します`);
  collectDefs(def, ids);
  const ctx = newContext();
  visitDef(def, ctx);
  writeRootValues(def, ctx);
  // view のないフォリオ(置き場所だけ):根も中身もない。チャネルの初期値だけ
  if (def.tree === undefined) return finish(ctx, []);
  const children = (rootElement(def)!.children as Child[]).flat(Infinity as 1) as Child[];
  const isAttach = (n: Child): n is AttachNode => typeof n === "object" && n !== null && (n as AttachNode).kind === "attach";
  // 根の直下の、Attach でない子は、根そのものの末尾に足す(target は空)
  const direct = children.filter(n => !isAttach(n) && !(typeof n === "string" && n.trim() === ""));
  const mounts: Rendered["mounts"] = direct.length ? [{ target: "", nodes: renderChildren(direct, def, ctx, undefined) }] : [];
  for (const node of children.filter(isAttach)) mounts.push({ target: node.to, nodes: renderChildren(node.children, def, ctx, undefined) });
  return finish(ctx, mounts);
}

/** フォリオの根のタグ(html / body)。view のないフォリオは undefined */
export function rootTag(def: Def): string | undefined {
  return def.tree === undefined ? undefined : rootElement(def)!.tag;
}

/**
 * 1 つのスタンザを、置き場所から渡される値なしで描く(mount のテンプレート)。定義ごとに 1 回だけ呼ばれ、
 * インスタンスはこれを複製して、最初の描画で状態と props の値に揃える。ID は先に振っておく。
 */
export function renderStanza(def: Def): Rendered {
  if (def.kind !== "stanza") throw new Error(`${def.id}: フォリオは mount できません。createRoot に渡します`);
  const ctx = newContext();
  visitDef(def, ctx);
  ctx.templating++;
  const root = withNeeds(def, null, () => renderElement(stanzaRoot(def), def, ctx, { stanza: def.id }));
  ctx.templating--;
  return finish(ctx, [{ target: "", nodes: [root] }]);
}

function visitDef(def: Def, ctx: Context) {
  if (!ctx.css.includes(def)) ctx.css.push(def);
}

/** フォリオのチャネルの初期値。 */
function writeRootValues(def: Def, ctx: Context) {
  for (const write of def.writes) {
    const values = write.map("live" in write.source ? write.source.live.get() : def.states[write.source.state]!.initial);
    for (const [key, domain] of Object.entries(write.channel.shape)) {
      const slot = write.channel.slot(key);
      const text = domain.format(values[key]);
      if (slot.target === "attr") ctx.rootAttrs.set(slot.name, text);
      else ctx.rootVars.set(slot.name, text);
    }
  }
}

function renderChildren(children: readonly Child[], owner: Def, ctx: Context, row: Row | undefined): OutNode[] {
  return children.flatMap(child => renderChild(child, owner, ctx, row));
}

function renderChild(child: Child, owner: Def, ctx: Context, row: Row | undefined): OutNode[] {
  if (child === null || child === undefined || typeof child === "boolean") return [];
  if (typeof child === "string" || typeof child === "number") return [textNode(String(child))];
  if (Array.isArray(child)) return renderChildren(child, owner, ctx, row);
  if (child instanceof Binding) throw new Error(`${owner.id}: テキストの束縛は、要素のただ 1 つの子にします(<span>{state.bind.x}</span>)`);
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode | AttachNode;
  if (node.kind === "attach") throw new Error(`${owner.id}: Attach はフォリオの根(<html> / <body>)の直下にだけ書けます`);
  if (node.kind === "slot") return [renderSlot(node, owner, ctx)];
  if (node.kind === "place") {
    if (row) throw new Error(`${owner.id}: 一覧の行の中にはスタンザを置けません。行そのものをスタンザにします(rows.map(() => <X />))`);
    return renderPlace(node, owner, ctx, row);
  }
  if (node.kind === "when") return renderWhen(node, owner, ctx, row);
  if (node.kind === "each") throw new Error(`${owner.id}: rows.map(…) は、要素のただ 1 つの子にします(<ul>{rows.map(…)}</ul>)`);
  return [renderElement(node, owner, ctx, { row })];
}

/**
 * 置き場所で受け取った props のビルド時の値。描いているスタンザごとに積む(再帰で同じスタンザを描いても、いちばん上が今のもの)。
 * values が null なら、テンプレートを描いているとき。
 */
const needStack: { def: Def; values: Record<string, { value: unknown } | null> | null }[] = [];

function withNeeds<T>(def: Def, values: Record<string, { value: unknown } | null> | null, fn: () => T): T {
  needStack.push({ def, values });
  try { return fn(); } finally { needStack.pop(); }
}

/** 一覧と派生の値の出どころの、ビルド時の値。null はテンプレートを描いているとき。 */
function sourceValue(owner: Def, source: Source): object | null {
  if (typeof source === "number") return owner.states[source]!.initial;
  if (source !== "needs") return null;   // ストアの値は実行時に決まる(最初の描画で書く)
  const entry = needStack.findLast(e => e.def === owner);
  if (!entry?.values) return null;
  const values: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(entry.values)) { if (!v) return null; values[k] = v.value; }
  return values;
}

/** 束縛の、ビルド時の値。null はテンプレートを描いているとき(値を書かない)。is(…) / not() の比較も当てる。 */
function valueOf(binding: Binding, owner: Def, row: Row | undefined): { value: unknown } | null {
  const raw = rawValueOf(binding, owner, row);
  return raw && { value: applyTest(binding, raw.value) };
}

function rawValueOf(binding: Binding, owner: Def, row: Row | undefined): { value: unknown } | null {
  if (binding.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの状態です`);
  const { source, key } = binding;
  if (source === "n" && key !== undefined) {
    const [head, ...rest] = key.split(".");
    const entry = needStack.findLast(e => e.def === owner);
    const value = entry?.values?.[head!];
    return value ? { value: rest.length ? dig(value.value, rest.join(".")) : value.value } : null;
  }
  if (source.startsWith("s")) return null;   // ストアの値は実行時に決まる(最初の描画で書く)
  if (source.startsWith("r")) {
    if (!row || row.index !== Number(source.slice(1))) throw new Error(`${owner.id}: 行の束縛(row.value / row.bind)は、その rows.map(…) の中でだけ使えます`);
    return row.item ? { value: dig(row.item, key) } : null;
  }
  if (source.startsWith("d")) {
    const derive = owner.derives[Number(source.slice(1))]!;
    const input = sourceValue(owner, derive.state);
    return input ? { value: dig(derive.fn(input), key) } : null;
  }
  return { value: dig(owner.states[Number(source)]!.initial, key) };
}

/** 配置したスタンザの根の要素(ただ 1 つ)。 */
function stanzaRoot(def: Def): ElementNode {
  const tree = def.tree;
  const root = Array.isArray(tree) ? tree.filter(c => !(typeof c === "string" && c.trim() === "")) : [tree];
  if (root.length !== 1 || typeof root[0] !== "object" || root[0] === null || (root[0] as ElementNode).kind !== "element") {
    throw new Error(`${def.id}: スタンザの view は根の要素を 1 つにします`);
  }
  return root[0] as ElementNode;
}

/**
 * 一覧:<template data-each> に行のマークアップを 1 つ、続けて初期の項目の行を書く。
 * ブラウザでは、キー(data-key)で行を使い回し、新しい項目だけテンプレートを複製する。
 */
function renderEach(node: EachNode, owner: Def, ctx: Context, row: Row | undefined): OutNode[] {
  if (row) throw new Error(`${owner.id}: 同じスタンザの中で一覧を入れ子にはできません。行をスタンザにして、その中で一覧を作ります`);
  if (node.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの一覧です`);
  if (containsSlot(node.row)) throw new Error(`${owner.id}: 一覧の行の中に Slot は置けません`);
  const each = owner.eaches[node.index]!;
  const roots = (Array.isArray(node.row) ? node.row : [node.row]).filter(c => !(typeof c === "string" && c.trim() === ""));
  const root = roots[0] as ElementNode | PlaceNode | undefined;
  if (roots.length !== 1 || typeof root !== "object" || root === null || (root.kind !== "element" && root.kind !== "place")) {
    throw new Error(`${owner.id}: 一覧の行は根の要素(またはスタンザ)を 1 つにします`);
  }
  // 行がスタンザなら、行ごとにインスタンスができ、置き場所から props を受け取る
  const def = root.kind === "place" ? defOf(root.stanza) : undefined;
  if (root.kind === "place") {
    if (root.when) throw new Error(`${owner.id}: 一覧の行のスタンザに条件は付けられません(行を出し入れするのは一覧の項目です)`);
    if (root.children.some(c => !(typeof c === "string" && c.trim() === ""))) throw new Error(`${owner.id}: 一覧の行のスタンザに子要素は渡せません`);
    visitDef(def!, ctx);
    stanzaTemplate(def!, ctx);
  }
  const renderRow = (item: object, key: string) => {
    if (root.kind === "element") return renderElement(root, owner, ctx, { row: { index: node.index, item }, key });
    const needs = needsAttr(root, owner, def!, { index: node.index, item });
    const extra = needs?.attrs ?? new Map<string, string>();
    return withNeeds(def!, needs?.values ?? null, () =>
      renderElement(stanzaRoot(def!), def!, ctx, { stanza: def!.id, key, extra }));
  };
  // 行のテンプレート。スタンザの行は、そのスタンザのテンプレート(<body> の最後)を ID で指す(自分自身を置いても有限になる)
  let template: OutNode;
  if (root.kind === "element") {
    ctx.templating++;
    template = elementNode("template", [["data-each", String(node.index)]], [renderElement(root, owner, ctx, { row: { index: node.index, item: null } })]);
    ctx.templating--;
  } else {
    const needs = needsAttr(root, owner, def!, { index: node.index, item: null })?.attrs.get("data-stanza-needs");
    template = elementNode("template", [["data-each", String(node.index)], ["data-row-stanza", def!.id], ...(needs ? [["data-stanza-needs", needs] as const] : [])]);
  }
  if (ctx.templating) return [template];
  const source = sourceValue(owner, each.state);
  if (!source) return [template];   // 項目のない行のテンプレート
  const items = each.items(source);
  const keys = new Set<string>();
  const rows = items.map(item => {
    const key = each.key(item);
    if (keys.has(key)) throw new Error(`${owner.id}: 一覧のキー ${key} が重複しています`);
    keys.add(key);
    return renderRow(item, key);
  });
  return [template, ...rows];
}

/** 一覧の行に置くスタンザのテンプレートを、1 回だけ作る(項目のない行として描く)。 */
function stanzaTemplate(def: Def, ctx: Context) {
  if (ctx.templates.has(def.id)) return;
  ctx.templates.set(def.id, textNode(""));   // 自分自身を置いていても、ここで止まる
  ctx.templating++;
  ctx.templates.set(def.id, withNeeds(def, null, () => renderElement(stanzaRoot(def), def, ctx, { stanza: def.id })));
  ctx.templating--;
}

/**
 * `<X present={束縛}>`:<template data-when> に要素を 1 つ書き、条件が true なら続けて描いた要素を置く。
 * ブラウザでは、条件が変わるたびに複製して置く・外す。置いた要素には data-when-shown が付く。
 */
function renderWhen(node: WhenNode, owner: Def, ctx: Context, row: Row | undefined): OutNode[] {
  if (containsSlot(node.child)) throw new Error(`${owner.id}: 条件で出し入れする要素の中に Slot は置けません。中身の出し入れは、置いた側が条件で書きます`);
  // 条件で置き直した島は、connect が動き直さないので中身が空のままになる。島を持つスタンザを条件で置く
  if (containsIsland(node.child)) throw new Error(`${owner.id}: 条件で出し入れする要素の中に Island は置けません。Island を持つスタンザを条件で置きます(<Editor present={open} />)`);
  const current = valueOf(node.condition, owner, row);
  const extra = new Map([["data-when-shown", ""]]);
  ctx.templating++;
  const template = renderElement(node.child, owner, ctx, { row, extra });
  ctx.templating--;
  const open = elementNode("template", [["data-when", node.condition.path]], [template]);
  if (ctx.templating || !current || !current.value) return [open];
  return [open, renderElement(node.child, owner, ctx, { row, extra })];
}

/** 差し込み口の中身(置いた側の children)。描いているスタンザごとに積む */
const slotStack: { host: Def; owner: Def; children: readonly Child[]; row: Row | undefined }[] = [];

function containsSlot(child: Child): boolean {
  if (Array.isArray(child)) return child.some(containsSlot);
  if (!child || typeof child !== "object" || child instanceof Binding) return false;
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return true;
  if (node.kind === "element") return node.children.some(containsSlot);
  if (node.kind === "when") return containsSlot(node.child);
  if (node.kind === "each") return containsSlot(node.row);
  return node.children.some(containsSlot);   // 置いたスタンザの children の中(差し込み口を先へ渡す)
}

function countSlots(child: Child | undefined): number {
  if (Array.isArray(child)) return child.reduce((n: number, c: Child) => n + countSlots(c), 0);
  if (!child || typeof child !== "object" || child instanceof Binding) return 0;
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return 1;
  if (node.kind === "element") return countSlots(node.children);
  if (node.kind === "when") return countSlots(node.child);
  if (node.kind === "each") return countSlots(node.row);
  return countSlots(node.children);
}

/**
 * 差し込み口:<div data-slot data-slot-owner="置いた側の ID">。中身は置いた側のものとして描く
 * (束縛は置いた側の値、置いたスタンザは置いた側の子)。
 */
function renderSlot(node: SlotNode, host: Def, ctx: Context): OutNode {
  const attrs = new Map<string, string>([["data-slot", ""]]);
  for (const [name, value] of Object.entries(node.props)) {
    if (name !== "class" || typeof value !== "string") throw new Error(`${host.id}: Slot に書けるのは class(文字列)だけです(${name})`);
    attrs.set("class", value);
  }
  const entry = slotStack.findLast(e => e.host === host);
  let inner: OutNode[] = [];
  if (entry) {
    attrs.set("data-slot-owner", entry.owner.id);
    // 中身の中の差し込み口は、さらに外の置き場所のもの。いまの置き場所を外してから描く
    const at = slotStack.lastIndexOf(entry);
    const [taken] = slotStack.splice(at, 1);
    try { inner = renderChildren(entry.children, entry.owner, ctx, entry.row); }
    finally { slotStack.splice(at, 0, taken!); }
  }
  return elementNode("div", attrs, inner);
}

function containsIsland(child: Child): boolean {
  if (Array.isArray(child)) return child.some(containsIsland);
  if (!child || typeof child !== "object" || child instanceof Binding) return false;
  const node = child as ElementNode | PlaceNode | EachNode | WhenNode | SlotNode;
  if (node.kind === "slot") return false;
  if (node.kind === "element") return Boolean(node.island) || node.children.some(containsIsland);
  if (node.kind === "when") return containsIsland(node.child);
  if (node.kind === "each") return containsIsland(node.row);
  return false;   // 置いたスタンザの中は、そのスタンザの connect が受け持つ
}

/**
 * 島:<div data-island data-ref="名前">。中身は書かない(connect で外のライブラリが作る)。
 * 島そのものの属性も、外のライブラリが書きうるので、束縛とイベントは書けない。
 */
function renderIsland(node: ElementNode, owner: Def, options: { stanza?: string; key?: string; extra?: Map<string, string> }): OutNode {
  if (options.stanza || options.key !== undefined) throw new Error(`${owner.id}: Island はスタンザや一覧の行の根にはできません。要素で包みます`);
  const attrs = new Map<string, string>([["data-island", ""]]);
  let ref: RefMarker | undefined;
  for (const [name, value] of Object.entries(node.props)) {
    if (name === "ref") {
      if (!(value instanceof RefMarker) || value.tag !== "island") throw new Error(`${owner.id}: Island の ref には useRef(Island) を渡します`);
      if (value.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの ref です`);
      ref = value;
      continue;
    }
    if (name === "style") throw new Error(`${owner.id}: style 属性は書けません。見た目は css で書きます`);
    if (value instanceof Binding || value instanceof ActionRef || name === "focus" || /^on[A-Z]/.test(name)) {
      throw new Error(`${owner.id}: Island には束縛もイベントも書けません(${name})。中はランタイムの外なので、connect で受け持ちます`);
    }
    if ((typeof value === "object" && value !== null) || typeof value === "function") throw new Error(`${owner.id}: 属性 ${name} に書けない値です`);
    const text = attrText(node.tag, name, value);
    if (text !== null) attrs.set(name, text);
  }
  if (!ref) throw new Error(`${owner.id}: Island には ref を付けます(const body = useRef(Island)、<Island ref={body} />)`);
  attrs.set("data-ref", ref.name);
  for (const [name, value] of options.extra ?? []) attrs.set(name, value);
  return elementNode("div", attrs);
}

function renderPlace(node: PlaceNode, owner: Def, ctx: Context, row: Row | undefined): OutNode[] {
  const def = defOf(node.stanza);
  if (def.kind !== "stanza") throw new Error(`${owner.id}: フォリオ ${def.id} は置けません。createRoot に渡します`);
  const children = node.children.filter(c => !(typeof c === "string" && c.trim() === ""));
  if (children.length) {
    const slots = countSlots(def.tree);
    if (slots === 0) throw new Error(`${owner.id}: ${def.id} は <Slot /> を持たないので、子要素は渡せません`);
    if (slots > 1) throw new Error(`${def.id}: <Slot /> は 1 つだけ書けます`);
    if (containsSlot(children)) throw new Error(`${owner.id}: 置いたスタンザの子要素の中に Slot は書けません(差し込み口を先へ渡すことはできません)`);
    ctx.slotOwners.add(owner);
    slotStack.push({ host: def, owner, children, row });
    try { return renderPlaceInner(node, def, owner, ctx, row); } finally { slotStack.pop(); }
  }
  return renderPlaceInner(node, def, owner, ctx, row);
}

function renderPlaceInner(node: PlaceNode, def: Def, owner: Def, ctx: Context, row: Row | undefined): OutNode[] {
  const condition = node.when;
  const initial = condition ? Boolean(valueOf(condition, owner, row)?.value) : true;
  visitDef(def, ctx);
  const needs = needsAttr(node, owner, def, row);
  const extra = needs?.attrs ?? new Map<string, string>();
  const root = withNeeds(def, ctx.templating ? null : needs?.values ?? null, () => renderElement(stanzaRoot(def), def, ctx, { stanza: def.id, extra }));
  // 条件:DOM ごと条件つき。テンプレートとして書き出し、true の間だけ複製して置く
  if (condition) return [elementNode("template", [["data-stanza-when", condition.path]], [root]), ...(initial && !ctx.templating ? [root] : [])];
  return [root];
}

/** ランタイムが目印に使う属性の名前。書き手の属性としては書けない */
const RESERVED_ATTRS = new Set(["data-on", "data-bind", "data-stanza", "data-stanza-needs", "data-stanza-when", "data-stanza-template", "data-key", "data-ref", "data-slot", "data-slot-owner", "data-island", "data-when", "data-when-shown", "data-each", "data-row-stanza"]);

/**
 * 置き場所の属性で渡した子の props を、data-stanza-needs に JSON で書き出す。
 * 渡せるのは名前で指せる値だけ:親のアクション、親の状態(読むだけ)、文字列・数値・真偽値。
 */
function needsAttr(node: PlaceNode, owner: Def, def: Def, row: Row | undefined): { attrs: Map<string, string>; values: Record<string, { value: unknown } | null> } | undefined {
  const entries = Object.entries(node.props);
  if (!def.needs) {
    if (entries.length) throw new Error(`${owner.id}: ${def.id} は定義関数の引数で props を受け取っていないので、属性(${entries.map(([k]) => k).join("、")})は渡せません`);
    return undefined;
  }
  if (!entries.length) throw new Error(`${owner.id}: ${def.id} は定義関数の引数で props を受け取ります。<X name={…} /> のように属性で渡します`);
  const spec: Record<string, unknown> = {};
  const values: Record<string, { value: unknown } | null> = {};
  for (const [name, value] of entries) {
    const info = (value as { [HANDLE]?: HandleInfo } | null)?.[HANDLE];
    if (value instanceof ActionRef) {
      if (value.owner !== owner) throw new Error(`${owner.id}: ${def.id} の ${name} に、別のスタンザのアクションを渡しています`);
      if (value.arg) for (const b of argBindings(value.arg)) valueOf(b, owner, row);   // 束縛を使える場所かを確かめる
      // 自分のアクションか、自分が受け取った依存の関数(そのまま子に渡す)
      spec[name] = { [value.via]: value.name, ...(value.arg ? { arg: argPath(value.arg) } : {}) };
    } else if (info?.kind === "state") {
      if (info.owner !== owner) throw new Error(`${owner.id}: ${def.id} の ${name} に、別のスタンザの状態を渡しています`);
      spec[name] = { state: info.index };
    } else if (value instanceof Binding) {
      // 親の束縛(props):子は deps.bind.x で読む。親が描き直すと、子も描き直す
      values[name] = valueOf(value, owner, row);
      spec[name] = { bind: value.path };
    } else if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
      values[name] = { value };
      spec[name] = { value };
    } else {
      throw new Error(`${owner.id}: ${def.id} の ${name} に渡せない値です。渡せるのは、アクション、状態、束縛、文字列・数値・真偽値です`);
    }
  }
  return { attrs: new Map([["data-stanza-needs", JSON.stringify(spec)]]), values };
}

function renderElement(node: ElementNode, owner: Def, ctx: Context, options: { stanza?: string; row?: Row; key?: string; extra?: Map<string, string> }): OutNode {
  if (node.island) return renderIsland(node, owner, options);
  if ((ROOT_TAGS as readonly string[]).includes(node.tag)) throw new Error(`${owner.id}: <${node.tag}> はフォリオの根にだけ書けます(既存の要素を引き継ぐ。createRoot(App, document.${node.tag === "html" ? "documentElement" : "body"}))`);
  const row = options.row;
  const binds: string[] = [];
  checkRawText(node, owner);
  const only = node.children.length === 1 ? node.children[0] : undefined;
  let inner: OutNode[];
  if (only instanceof Binding) {
    // テキストの束縛:要素のただ 1 つの子のときだけ。中身を値で置き換える
    const current = valueOf(only, owner, row);
    inner = current && current.value !== undefined && current.value !== null ? [textNode(String(current.value))] : [];
    binds.push(`#text:${only.path}`);
  } else if (typeof only === "object" && only !== null && !Array.isArray(only) && (only as EachNode).kind === "each") {
    inner = renderEach(only as EachNode, owner, ctx, row);
  } else {
    inner = renderChildren(node.children, owner, ctx, row);
  }

  const attrs = new Map<string, string>();
  const events: string[] = [];
  for (const [name, value] of Object.entries(node.props)) {
    // 属性名は HTML では大文字小文字を区別しない
    if (name.toLowerCase() === "style") throw new Error(`${owner.id}: style 属性は書けません。見た目は css で、値はチャネルで渡します`);
    if (!/^[^\s"'<>/=\u0000-\u001f]+$/.test(name)) throw new Error(`${owner.id}: 属性の名前 ${JSON.stringify(name)} は書けません`);
    // ランタイムが目印に使う属性は、手で書かせない(委譲のリスナーや描き直しが、本物の目印として読んでしまう)
    if (RESERVED_ATTRS.has(name.toLowerCase())) throw new Error(`${owner.id}: 属性 ${name} は Poetic が内部で使うので書けません`);
    // onclick="…" のような、文字列を実行するイベント属性は書かせない
    if (/^on/i.test(name) && !/^on[A-Z]/.test(name)) throw new Error(`${owner.id}: イベントは ${"on" + name.slice(2, 3).toUpperCase() + name.slice(3)}={actions.x} のように書きます(${name} は書けません)`);
    if (name === "ref") {
      if (!(value instanceof RefMarker)) throw new Error(`${owner.id}: ref には Refs のハンドルを渡します`);
      if (value.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの ref です`);
      if (value.tag !== node.tag) throw new Error(`${owner.id}: ref ${value.name} は <${value.tag}> のはずですが <${node.tag}> に付いています`);
      attrs.set("data-ref", value.name);
      continue;
    }
    if (/^on[A-Z]/.test(name)) {
      if (!(value instanceof ActionRef)) throw new Error(`${owner.id}: ${name} には Actions のハンドルを渡します`);
      if (value.owner !== owner) throw new Error(`${owner.id}: 別のスタンザの操作です`);
      if (value.arg) for (const b of argBindings(value.arg)) valueOf(b, owner, row);   // 束縛を使える場所かを確かめる
      events.push(`${name.slice(2).toLowerCase()}:${value.target}${value.arg ? `=${argPath(value.arg)}` : ""}`);
      continue;
    }
    if (name === "focus") {
      if (!(value instanceof Binding)) throw new Error(`${owner.id}: focus には真偽値の束縛を渡します(focus={row.bind.active})`);
      valueOf(value, owner, row);   // 束縛を使える場所かを確かめる
      binds.push(`focus:${value.path}`);
      continue;
    }
    if (value instanceof Binding) {
      const current = valueOf(value, owner, row);
      const text = current ? attrText(node.tag, name, current.value) : null;
      if (text !== null) attrs.set(name, text);
      binds.push(`${encodeURIComponent(name)}:${value.path}`);
      continue;
    }
    if (value instanceof ActionRef || value instanceof RefMarker || (typeof value === "object" && value !== null) || typeof value === "function") {
      throw new Error(`${owner.id}: 属性 ${name} に書けない値です`);
    }
    const text = attrText(node.tag, name, value);
    if (text !== null) attrs.set(name, text);
  }
  if (events.length) attrs.set("data-on", events.join(" "));
  if (binds.length) attrs.set("data-bind", binds.join(" "));
  if (options.key !== undefined) attrs.set("data-key", options.key);   // 行の根の要素だけ
  if (options.stanza) attrs.set("data-stanza", options.stanza);
  for (const [name, value] of options.extra ?? []) attrs.set(name, value);
  if (VOID.has(node.tag) && node.children.length) throw new Error(`${owner.id}: <${node.tag}> は子を持てません`);
  return elementNode(node.tag, attrs, VOID.has(node.tag) ? [] : inner);
}

/**
 * <style> と <script> の中身は書けない(style 属性と同じ安全策)。中身は HTML のエスケープが効かない生のテキストで、
 * 値を束縛すると、閉じタグで要素を抜けられる。見た目は style 欄に、値はチャネルで、振る舞いは connect に書く。
 * 中身のない <script src> や <link> は書ける。
 */
function checkRawText(node: ElementNode, owner: Def) {
  if (node.tag !== "style" && node.tag !== "script") return;
  const has = node.children.flat(Infinity as 1).some(c => c !== null && c !== undefined && typeof c !== "boolean" && c !== "");
  if (!has) return;
  throw new Error(node.tag === "style"
    ? `${owner.id}: <style> の中身は書けません。見た目は style 欄(css\`…\`)に、変わる値はチャネルで CSS 変数に渡します`
    : `${owner.id}: <script> の中身は書けません。振る舞いは connect に書きます(中身のない <script src> は書けます)`);
}

/**
 * スタンザ(とフォリオ)の CSS を @scope で包む。
 * 下限を「子のスタンザの根の子」にするので、親は子の根の要素を配置できるが、子の中身には届かない。
 * 親と子が子の根の要素に同じ詳細度で指定したら、スコープが近い子が勝つ。
 */
function scopedCss(def: Def, slotOwner: boolean): string {
  const body = def.css.join("\n").trim();
  if (!body) return "";
  checkSubjects(def, body);
  checkGlobalNames(def, body);
  const id = def.id.replace(/["\\]/g, c => "\\" + c);
  // 下限:子のスタンザの根の子と、差し込み口の子。親は子の根と差し込み口の要素までは届くが、その中身には届かない
  const limit = `(:scope [data-stanza] > *, :scope [data-slot] > *)`;
  if (!slotOwner) return `@scope ([data-stanza="${id}"]) to ${limit} {\n${body}\n}`;
  // children を渡したスタンザは、子の中にある自分の差し込み口の中にもスコープする。
  // 差し込み口の要素は置かれた側のものなので、根を主語にした規則(:scope { … })は当てない
  return `@scope ([data-stanza="${id}"], [data-slot-owner="${id}"]) to ${limit} {\n${guardRootSubjects(body)}\n}`;
}

/**
 * 主語が :scope か & のセレクタに :not([data-slot]) を付ける(差し込み口の要素に当てない)。
 * :scope が先祖の位置にあるもの(:scope .row、チャネルの is(…) の子孫の形)はそのまま。
 */
function guardRootSubjects(css: string): string {
  return css.replace(/(^|[{};])(\s*)([^{};@][^{};]*)\{/g, (_all, lead: string, space: string, prelude: string) => {
    const selectors = splitTop(prelude, c => c === ",").map(selector => {
      const trimmed = selector.trimEnd();
      const parts = splitTop(trimmed, c => /[\s>+~]/.test(c)).filter(Boolean);
      const subject = parts.at(-1) ?? "";
      if (!subject.includes(":scope") && !subject.startsWith("&")) return selector;
      const pseudo = trimmed.lastIndexOf("::");
      const at = pseudo > trimmed.length - subject.length - 1 ? pseudo : trimmed.length;
      return trimmed.slice(0, at) + ":not([data-slot])" + trimmed.slice(at) + selector.slice(trimmed.length);
    });
    return `${lead}${space}${selectors.join(",")}{`;
  });
}

/**
 * スコープの外や、スコープの根を主語にしたセレクタは、黙って効かない。ビルドエラーにする(入れ子の CSS は見ない、簡易な検査)。
 * - スタンザで html / body / :root:スコープの外。文書全体の見た目はフォリオが持つ
 * - 根の要素のクラス(:scope も & もないとき):スコープの中のセレクタは根の子孫にしか一致しない
 */
function checkSubjects(def: Def, css: string) {
  const root = rootElement(def);
  const rootClasses = String(root?.props.class ?? "").split(/\s+/).filter(Boolean);
  // フォリオ:根(<html> / <body>)は :scope で指す。<html> が根なら body は中にあるので指せる
  const outside = def.kind === "folio" && rootTag(def) === "html" ? /^(html|:root)(?![\w-])/ : /^(html|body|:root)(?![\w-])/;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of text.matchAll(/(^|[{};])\s*([^{};@][^{};]*)\{/g)) {
    for (const selector of splitTop(match[2]!, c => c === ",")) {
      const subject = splitTop(selector, c => /[\s>+~]/.test(c)).filter(Boolean).at(-1) ?? "";
      if (outside.test(subject)) {
        throw new Error(def.kind === "stanza"
          ? `${def.id}: CSS のセレクタ「${selector}」は ${subject} を指しています。スタンザの CSS は自分の領域にしか効かないので、文書全体の見た目はフォリオの css に書きます`
          : `${def.id}: CSS のセレクタ「${selector}」は ${subject} を指しています。フォリオの根の要素は :scope で指します`);
      }
      const usesScope = /:scope|&/.test(selector);
      const hit = rootClasses.find(c => new RegExp(`\\.${c.replace(/[-]/g, "\\-")}(?![\\w-])`).test(subject));
      if (hit && !usesScope) {
        throw new Error(`${def.id}: CSS のセレクタ「${selector}」は根の要素のクラス .${hit} を指しています。スコープの中では根の要素は :scope で指します`);
      }
    }
  }
}

/**
 * @keyframes、@property、@font-face は @scope の中に置いても大域になる。
 * スタンザでは、名前を useName で得たものに限る(直書きだと、同じ名前のスタンザどうしで黙って上書きし合う)。
 * フォリオは文書に 1 つだけなので直書きしてよい。
 */
function checkGlobalNames(def: Def, css: string) {
  if (def.kind === "folio") return;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const bad = (rule: string, name: string, hint: string) => {
    if (def.names.includes(name)) return;
    throw new Error(`${def.id}: ${rule} の名前「${name}」は大域です。他のスタンザと衝突しないよう、useName で得た名前を使います(${hint})。共有するものはフォリオの css に書きます`);
  };
  for (const m of text.matchAll(/@(?:-\w+-)?keyframes\s+("?)([^\s{"]+)\1/g)) bad("@keyframes", m[2]!, "const x = useName(\"x\") と css`@keyframes ${x} { … }`");
  for (const m of text.matchAll(/@property\s+--([^\s{]+)/g)) bad("@property", m[1]!, "css`@property --${x} { … }`");
  for (const m of text.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const family = /font-family\s*:\s*(?:"([^"]*)"|'([^']*)'|([^;}]+))/.exec(m[1]!);
    const name = (family?.[1] ?? family?.[2] ?? family?.[3] ?? "").trim();
    bad("@font-face", name, "css`@font-face { font-family: ${x}; … }`");
  }
}

function rootElement(def: Def): ElementNode | undefined {
  const tree = def.tree;
  const nodes = Array.isArray(tree) ? tree : [tree];
  return nodes.find((n): n is ElementNode => typeof n === "object" && n !== null && !Array.isArray(n) && (n as ElementNode).kind === "element");
}

/** 括弧と引用符の外にある区切り文字で分ける。 */
function splitTop(text: string, isSeparator: (c: string) => boolean): string[] {
  const parts: string[] = [];
  let depth = 0, quote = "", current = "";
  for (const c of text) {
    if (quote) { if (c === quote) quote = ""; current += c; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && isSeparator(c)) { parts.push(current); current = ""; continue; }
    current += c;
  }
  parts.push(current);
  return parts.map(p => p.trim());
}
