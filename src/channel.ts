// チャネル:状態を data-* 属性と CSS 変数に写すための契約。
// 形(名前、値の範囲、既定値)だけを持ち、状態も DOM も知らない。
// 書くのはページの定義の channels 欄:`channels: [layout.from(state, st => ({ … }))]`。

import type { StateHandle, LiveValue } from "./define.ts";
import { allowedURL } from "./attr.ts";

/** 属性に書く値の範囲(セレクタ `is()` で読む)。 */
export interface AttrDomain<T> {
  readonly target: "attr";
  readonly default: T;
  /** 値を属性の文字列にする。範囲外なら例外。 */
  format(value: T): string;
}

/** CSS 変数に書く値の範囲(`var()` で読む)。 */
export interface VarDomain<T> {
  readonly target: "var";
  readonly default: T;
  format(value: T): string;
}

export type Domain<T> = AttrDomain<T> | VarDomain<T>;
export type Shape = Record<string, Domain<any>>;
export type ValueOf<D> = D extends Domain<infer T> ? T : never;
export type Values<S extends Shape> = { [K in keyof S]: ValueOf<S[K]> };
type KeysOf<S extends Shape, Target> = { [K in keyof S]: S[K] extends { target: Target } ? K : never }[keyof S] & string;

export function bool(options: { default: boolean }): AttrDomain<boolean> {
  return {
    target: "attr",
    default: options.default,
    format(value) {
      if (typeof value !== "boolean") throw new TypeError(`bool に真偽値以外が渡されました: ${String(value)}`);
      return String(value);
    },
  };
}

export function oneOf<const V extends string>(values: readonly V[], options: { default: V }): AttrDomain<V> {
  return {
    target: "attr",
    default: options.default,
    format(value) {
      if (!values.includes(value)) throw new TypeError(`oneOf の候補にない値です: ${String(value)}`);
      return value;
    },
  };
}

// ---- CSS 変数の種類 ----
// どれも値を検査してから CSS の値の文字列にする。CSS 変数はビルド時には <html> の style 属性に、実行中は
// style.setProperty で書くので、範囲外や形の崩れた値(「;」や「}」を含むものなど)は例外にして書かない。

function finite(kind: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`${kind} に数値以外が渡されました: ${String(value)}`);
  return value;
}
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** 浮動小数の誤差を落とした、CSS の数値の文字列 */
const numberText = (value: number) => { const n = Number(value.toFixed(6)); return Object.is(n, -0) ? "0" : String(n); };

interface Range { min: number; max: number; default: number }

/** 単位のない数値(`flex-grow`、`opacity`、`line-height`、`font-weight`、`z-index` など)。範囲外は丸めて収める。`integer` なら整数に丸める */
export function num(options: Range & { integer?: boolean }): VarDomain<number> {
  return {
    target: "var",
    default: options.default,
    format(value) {
      const n = clamp(finite("num", value), options.min, options.max);
      return numberText(options.integer ? Math.round(n) : n);
    },
  };
}

/** CSS の単位。 */
export type CssUnit =
  | "px" | "em" | "rem" | "ex" | "ch" | "cap" | "ic" | "lh" | "rlh"
  | "vw" | "vh" | "vmin" | "vmax" | "svw" | "svh" | "lvw" | "lvh" | "dvw" | "dvh"
  | "cqw" | "cqh" | "cqi" | "cqb" | "cqmin" | "cqmax"
  | "cm" | "mm" | "q" | "in" | "pt" | "pc"
  | "%" | "fr"
  | "deg" | "rad" | "grad" | "turn"
  | "s" | "ms"
  | "dpi" | "dpcm" | "dppx" | "x";
const UNITS = new Set<string>(["px", "em", "rem", "ex", "ch", "cap", "ic", "lh", "rlh", "vw", "vh", "vmin", "vmax", "svw", "svh", "lvw", "lvh", "dvw", "dvh", "cqw", "cqh", "cqi", "cqb", "cqmin", "cqmax", "cm", "mm", "q", "in", "pt", "pc", "%", "fr", "deg", "rad", "grad", "turn", "s", "ms", "dpi", "dpcm", "dppx", "x"]);

/** 数値に単位を付けた CSS 変数(`dimension("rem", …)`、`dimension("deg", …)`、`dimension("ms", …)`)。範囲外は丸めて収める */
export function dimension(unit: CssUnit, options: Range): VarDomain<number> {
  if (!UNITS.has(unit)) throw new TypeError(`dimension の単位ではありません: ${String(unit)}`);
  return {
    target: "var",
    default: options.default,
    format(value) {
      return `${numberText(clamp(finite(`dimension(${unit})`, value), options.min, options.max))}${unit}`;
    },
  };
}

/** 数値を px の CSS 変数にする。範囲外の値は丸めて範囲に収める(整数に丸める)。 */
export function px(options: Range): VarDomain<number> {
  return {
    target: "var",
    default: options.default,
    format(value) {
      return `${Math.round(clamp(finite("px", value), options.min, options.max))}px`;
    },
  };
}

/** 百分率(`50` → `50%`)。 */
export function percent(options: Range): VarDomain<number> {
  return dimension("%", options);
}

const NAMED_COLORS = new Set(("aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor").split(" "));
const COLOR_FUNCTIONS = new Set(["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color"]);
const COLOR_SPACES = new Set(["srgb", "srgb-linear", "display-p3", "a98-rgb", "prophoto-rgb", "rec2020", "xyz", "xyz-d50", "xyz-d65"]);
const COLOR_NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?(%|deg|rad|grad|turn)?$/i;

/** 色の文字列として受け付けるか。#rgb〜#rrggbbaa、色の名前、rgb() / hsl() / hwb() / lab() / lch() / oklab() / oklch() / color()(中は数値と none だけ) */
export function isColor(text: string): boolean {
  const value = text.trim().toLowerCase();
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(value)) return true;
  if (NAMED_COLORS.has(value)) return true;
  const fn = /^([a-z]+)\(([^()]*)\)$/.exec(value);
  if (!fn || !COLOR_FUNCTIONS.has(fn[1]!)) return false;
  const tokens = fn[2]!.split(/[\s,/]+/).filter(Boolean);
  if (fn[1] === "color" && !COLOR_SPACES.has(tokens.shift() ?? "")) return false;
  return tokens.length >= 3 && tokens.length <= 4 && tokens.every(t => t === "none" || COLOR_NUMBER.test(t));
}

/** 色(テーマの色など)。`#245cc5`、`rebeccapurple`、`oklch(70% 0.1 250)` などを受け付け、それ以外は例外 */
export function color(options: { default: string }): VarDomain<string> {
  const domain: VarDomain<string> = {
    target: "var",
    default: options.default,
    format(value) {
      if (typeof value !== "string" || !isColor(value)) throw new TypeError(`color に色ではない値が渡されました: ${String(value)}`);
      return value.trim();
    },
  };
  domain.format(options.default);
  return domain;
}

/** CSS の文字列にする(引用符で囲み、\ と " と改行を逃がす)。制御文字は捨てる */
function cssString(text: string): string {
  return `"${text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").replace(/[\\"]/g, c => "\\" + c).replace(/\n/g, "\\a ")}"`;
}

const GENERIC_FAMILIES = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "math", "emoji", "fangsong"]);

/** 書体の並び(`["Hiragino Sans", "sans-serif"]` → `"Hiragino Sans", sans-serif`)。総称の書体名は引用符なし、ほかは文字列にする */
export function fontFamily(options: { default: readonly string[] }): VarDomain<readonly string[]> {
  const domain: VarDomain<readonly string[]> = {
    target: "var",
    default: options.default,
    format(value) {
      if (!Array.isArray(value) || value.length === 0 || value.some(v => typeof v !== "string" || !v.trim())) {
        throw new TypeError(`fontFamily には書体名の配列を渡します: ${String(value)}`);
      }
      return value.map(v => GENERIC_FAMILIES.has(v.trim().toLowerCase()) ? v.trim().toLowerCase() : cssString(v.trim())).join(", ");
    },
  };
  domain.format(options.default);
  return domain;
}

/** 決まった語のどれか(`keyword(["solid", "dashed"], …)`)を CSS 変数に書く。属性に書く oneOf と違い、var() で値として読む */
export function keyword<const V extends string>(values: readonly V[], options: { default: V }): VarDomain<V> {
  for (const v of values) if (!/^-?[a-z][a-z0-9-]*$/i.test(v)) throw new TypeError(`keyword の候補は CSS の識別子にします: ${v}`);
  return {
    target: "var",
    default: options.default,
    format(value) {
      if (!values.includes(value)) throw new TypeError(`keyword の候補にない値です: ${String(value)}`);
      return value;
    },
  };
}

/** 文字列(`content` などで読む)。CSS の文字列として引用符で囲む。`maxLength` を超えたら例外 */
export function text(options: { default: string; maxLength?: number }): VarDomain<string> {
  const max = options.maxLength ?? 1000;
  return {
    target: "var",
    default: options.default,
    format(value) {
      if (typeof value !== "string") throw new TypeError(`text に文字列以外が渡されました: ${String(value)}`);
      if (value.length > max) throw new TypeError(`text が長すぎます(${value.length} > ${max})`);
      return cssString(value);
    },
  };
}

/** 画像の URL(`background-image` などで読む)。`url("…")`、null なら `none`。URL は <img src> と同じ規則(相対、http(s)、画像の data:)で、それ以外は例外 */
export function image(options: { default: string | null }): VarDomain<string | null> {
  const domain: VarDomain<string | null> = {
    target: "var",
    default: options.default,
    format(value) {
      if (value === null) return "none";
      if (typeof value !== "string" || !allowedURL(value, false, true)) throw new TypeError(`image に使えない URL です: ${String(value)}`);
      return `url(${cssString(value)})`;
    },
  };
  domain.format(options.default);
  return domain;
}

/** チャネルへの書き込み:元(フォリオの状態か、外の LiveValue)と、そこからチャネルの値への写し。`channel.from(state, map)` が作る */
export class ChannelWrite {
  readonly channel: ChannelValue<Shape>;
  readonly state: unknown;
  readonly map: (state: any) => Record<string, unknown>;
  constructor(channel: ChannelValue<Shape>, state: unknown, map: (state: any) => Record<string, unknown>) {
    this.channel = channel;
    this.state = state;
    this.map = map;
  }
}

const kebab = (name: string) => name.replace(/[A-Z]/g, c => "-" + c.toLowerCase());

export interface ChannelValue<S extends Shape> {
  readonly name: string;
  readonly shape: S;
  /**
   * その値のときに一致するセレクタ。既定値なら、まだ書かれていない状態も含める。
   * 単独で書けば自分の根の要素、後ろに子孫セレクタを続ければ自分の中の要素を指す。
   */
  is<K extends KeysOf<S, "attr">>(key: K, value: ValueOf<S[K]>): string;
  /** 既定値をフォールバックに持つ `var()`。 */
  var<K extends KeysOf<S, "var">>(key: K): string;
  /**
   * 状態をこのチャネルに写す。フォリオの定義の channels 欄に並べる。map はチャネルのキーをすべて返す。
   * 元はフォリオの useState の状態か、外の変わる値(LiveValue:既存のコードが持つ状態)
   */
  from<T extends object>(state: StateHandle<T>, map: (state: T) => Values<S>): ChannelWrite;
  from<T>(source: LiveValue<T>, map: (value: T) => Values<S>): ChannelWrite;
  /** 内部用:キーに対応する属性名か CSS 変数名。 */
  slot(key: keyof S & string): { target: "attr" | "var"; name: string };
}

export function createChannel<const S extends Shape>(name: string, shape: S): ChannelValue<S> {
  if (new.target) throw new TypeError("createChannel は new なしで呼びます: createChannel(name, shape)");
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new TypeError(`チャネルの名前は小文字の英数字とハイフンにします: ${name}`);
  const slot = (key: string) => {
    const domain = shape[key];
    if (!domain) throw new TypeError(`チャネル ${name} にキー ${key} はありません`);
    return domain.target === "attr"
      ? { target: "attr" as const, name: `data-${name}-${kebab(key)}` }
      : { target: "var" as const, name: `--${name}-${kebab(key)}` };
  };
  const channel: ChannelValue<S> = {
    name,
    shape,
    slot,
    from(state: unknown, map: (state: any) => Values<S>) {
      return new ChannelWrite(channel as unknown as ChannelValue<Shape>, state, map as (state: any) => Record<string, unknown>);
    },
    is(key, value) {
      const domain = shape[key]!;
      const attr = slot(key).name;
      const text = CSS_escape(domain.format(value));
      const root = value === domain.default
        ? `:root:is([${attr}="${text}"], :not([${attr}]))`
        : `:root[${attr}="${text}"]`;
      // CSS はスタンザごとの @scope の中に置かれる。スコープの中のセレクタは、:scope を含まないと
      // 暗黙に「スコープの根の子孫」に限られ、外側の <html> を条件にできない。
      // そこで「スコープの根が、条件を満たす <html> 自身か、その子孫であること」として書く。
      // 根が <html> のページでも、入れ子のスタンザでも同じ形で一致する。
      return `:scope:where(${root}, ${root} *)`;
    },
    var(key) {
      const domain = shape[key]!;
      return `var(${slot(key).name}, ${domain.format(domain.default)})`;
    },
  };
  return channel;
}

// ビルド時(Node)には CSS.escape がないので、属性値に使う範囲だけを自前で逃がす。
function CSS_escape(text: string) {
  return text.replace(/["\\]/g, c => "\\" + c);
}
