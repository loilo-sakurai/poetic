// view の JSX を、静的な木にする。ビルドはこの木から HTML を書き、ブラウザは起動時にこの木から置き場所を辿る(ID を振る)。
// 構文の書き換えはしない。TS / oxc の標準の JSX 変換(jsxImportSource: "poetic")だけで動く。

import { Attach, Binding, Island, Slot, type ActionRef, type Def, type DEF, type RefMarker, type StanzaComponent } from "./define.ts";

export const Fragment = Symbol("poetic.fragment");

export interface ElementNode {
  readonly kind: "element";
  readonly tag: string;
  readonly props: Record<string, unknown>;
  readonly children: readonly Child[];
  /** <Island />:中をランタイムの外に置く要素(<div data-island>) */
  readonly island?: true;
}

export interface PlaceNode {
  readonly kind: "place";
  readonly stanza: { readonly [DEF]: Def };
  /** 子の props に渡す値 */
  readonly props: Record<string, unknown>;
  /** `<X present={束縛} />` の条件。true の間だけ DOM ごと置く */
  readonly when?: Binding<boolean>;
  /** 子の差し込み口(<Slot />)に描く中身。持ち主は置いた側 */
  readonly children: readonly Child[];
}

/** <Slot />:置かれたスタンザが、渡された children を描く位置 */
export interface SlotNode {
  readonly kind: "slot";
  readonly props: Record<string, unknown>;
}

/** `rows.map(row => …)` が返す一覧。row は行のマークアップ(根の要素 1 つ)。 */
export interface EachNode {
  readonly kind: "each";
  readonly owner: Def;
  readonly index: number;
  readonly row: Child;
}

/** `<ul present={state.bind.open}>…</ul>`:条件が true の間だけ、要素を DOM ごと置く。 */
export interface WhenNode {
  readonly kind: "when";
  readonly condition: Binding;
  readonly child: ElementNode;
}

/** フォリオの <Attach to="…">:静的な HTML の要素の中に、子を描いて足す */
export interface AttachNode {
  readonly kind: "attach";
  readonly to: string;
  readonly children: readonly Child[];
}

export type Child = string | number | boolean | null | undefined | ElementNode | PlaceNode | EachNode | WhenNode | SlotNode | AttachNode | Binding | readonly Child[];

/**
 * present 属性:束縛なら、実行中に出し入れする(要素は WhenNode、スタンザは PlaceNode の when)。
 * 真偽値なら、置くか置かないかをその場で決める。`条件 && <X />` は使えない(束縛はオブジェクトで、常に真になる)。
 */
function applyPresent(node: ElementNode | PlaceNode, present: unknown): Child {
  if (present === undefined) return node;
  if (typeof present === "boolean") return present ? node : null;
  if (!(present instanceof Binding)) throw new TypeError("present には真偽値の束縛(state.bind.open、view.bind.x.is(…) など)か真偽値を渡します");
  if (node.kind === "place") return { ...node, when: present as Binding<boolean> };
  if (node.island) throw new Error(`${present.owner.id}: Island に present は付けられません。Island を持つスタンザに present を付けます`);
  return { kind: "when", condition: present, child: node };
}

function flatten(children: unknown): Child[] {
  if (children === undefined) return [];
  return Array.isArray(children) ? children.flat(Infinity) : [children as Child];
}

export function jsx(type: unknown, props: Record<string, unknown>, key?: unknown): Child {
  // key は React の習慣。Poetic では一覧のキーを useEach が決めるので、書いても効かない。黙って捨てずに知らせる
  if (key !== undefined || "key" in props) throw new Error("key は書けません。一覧の行のキーは useEach(元, 項目の一覧, 項目 => キー) の関数で決めます");
  const { children, present, ...rest } = props;
  if (type === Fragment) {
    if (present !== undefined) throw new Error("Fragment(<>…</>)に present は付けられません。出し入れする要素かスタンザに present を付けます");
    return flatten(children);
  }
  if (typeof type === "string" && /^[a-zA-Z][^\s"'<>/=\u0000-\u001f]*$/.test(type)) return applyPresent({ kind: "element", tag: type, props: rest, children: flatten(children) }, present);
  if (type === Island) {
    if (children !== undefined) throw new Error("Island に子要素は書けません。中身は connect で外のライブラリが作ります");
    return applyPresent({ kind: "element", tag: "div", props: rest, children: [], island: true }, present);
  }
  if (type === Attach) {
    if (typeof rest.to !== "string" || !rest.to) throw new TypeError("Attach には to(置き場所の要素の CSS セレクタ)を書きます");
    if (present !== undefined) throw new Error("Attach に present は付けられません");
    return { kind: "attach", to: rest.to, children: flatten(children) };
  }
  if (type === Slot) {
    if (children !== undefined) throw new Error("Slot に子要素は書けません。中身は置き場所で渡されます");
    if (present !== undefined) throw new Error("Slot に present は付けられません。中身の出し入れは、置いた側が present で書きます");
    return { kind: "slot", props: rest };
  }
  if (typeof type === "function") {
    if ("ref" in rest) throw new Error("スタンザには ref を付けられません。ref は要素または Island に付けます");
    if ("active" in rest) throw new Error("active はなくなりました。DOM ごと出し入れするときは present={束縛} と書きます");
    return applyPresent({ kind: "place", stanza: type as typeof type & PlaceNode["stanza"], props: rest, children: flatten(children) }, present);
  }
  throw new TypeError(`JSX に使えない要素です: ${String(type)}`);
}
export const jsxs = jsx;

/** 属性に書ける値。実行時の値(関数、オブジェクト)は書けない。 */
type AttrValue = string | number | boolean | null | undefined | Binding<string | number | boolean>;

/** T はタグ名。ref はタグ名が一致する useRef("T") だけを受け付ける。 */
type Attributes<T extends string> = {
  [name: string]: AttrValue | ActionRef<[]> | RefMarker | JSX.Element;
} & {
  [event: `on${Capitalize<string>}`]: ActionRef<[]>;
} & {
  /** onclick="…" のような小文字のイベント属性は書けない。onClick={actions.x} と書く */
  [event: `on${Lowercase<string>}`]: never;
} & {
  /** 見た目は css で書き、状態はチャネルで渡す。style 属性は書けない。 */
  style?: never;
  /** React の名前は書けない。class と書く */
  className?: never;
  /** React の名前は書けない。for と書く */
  htmlFor?: never;
  /** 一覧のキーは useEach(元, 項目の一覧, 項目 => キー) で決める。key は書けない */
  key?: never;
  ref?: RefMarker<T>;
  /** true になったときにフォーカスを移す(属性は書かない)。最初の描画では動かさない */
  focus?: Binding<boolean>;
  /** true の間だけ、要素を DOM ごと置く(属性は書かない)。`条件 && <X />` の代わり */
  present?: Binding<boolean> | boolean;
  children?: JSX.Element;
};

type KnownElements = { [K in keyof HTMLElementTagNameMap]: Attributes<K> };

export declare namespace JSX {
  type Element = Child;
  type ElementType = string | typeof Island | typeof Slot | typeof Attach | StanzaComponent<any>;
  interface IntrinsicElements extends KnownElements {
    [tag: string]: Attributes<string>;
  }
  interface ElementChildrenAttribute {
    children: {};
  }
}
