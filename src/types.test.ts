// 型だけの検査(tsc で確かめる。実行時は何もしない)。通ってはいけない書き方に @ts-expect-error を付け、通るべき書き方と並べる。
// 型の穴を塞いだ型を戻すと、@ts-expect-error が「未使用」になって tsc が落ちる。
import { test } from "node:test";
import { html, stanza } from "./index.ts";
import { mount } from "./testing/mount.ts";
import type { JSX } from "./jsx-runtime.ts";

type Div = JSX.IntrinsicElements["div"];
type Label = JSX.IntrinsicElements["label"];
type Custom = JSX.IntrinsicElements["x-custom"];

test("JSX の属性:React の名前(className、htmlFor、小文字の on*、key)は型エラー。class、for、onClick は通る", () => {
  // 実行時は呼ばない(型だけ)
  void (() => {
    const actions = { go: null as unknown as Div["onClick"] };
    const ok: Div = { class: "a", onClick: actions.go, id: "a" };   // data-* / aria-* は JSX でだけ照合されない(jsx-types.check.tsx)
    const okLabel: Label = { for: "a" };
    void ok; void okLabel;

    // @ts-expect-error className ではなく class
    const a: Div = { className: "a" };
    // @ts-expect-error htmlFor ではなく for
    const b: Label = { htmlFor: "a" };
    // @ts-expect-error 小文字の on*(文字列を実行するイベント属性)は書けない
    const c: Div = { onclick: "alert(1)" };
    // @ts-expect-error 小文字の on* は ActionRef でも書けない
    const d: Div = { onclick: actions.go };
    // @ts-expect-error key は書けない(一覧のキーは useEach で決める)
    const e: Div = { key: "a" };
    // @ts-expect-error 知らないタグでも同じ
    const f: Custom = { className: "a" };
    void [a, b, c, d, e, f];
  });
});

test("mount:必須の props は省けない。必須の欄がなければ省ける", () => {
  void (() => {
    const place = null as unknown as Element;
    const NoProps = stanza(() => ({ view: html(null) }));
    const Optional = stanza<{ label?: string }>((_, _props) => ({ view: html(null) }));
    const Required = stanza<{ label: string; count?: number }>((_, _props) => ({ view: html(null) }));

    mount(NoProps, place);
    mount(NoProps, place, {});
    mount(Optional, place);
    mount(Optional, place, { signal: AbortSignal.abort() });
    mount(Optional, place, { props: { label: "a" } });
    mount(Required, place, { props: { label: "a" } });
    mount(Required, place, { props: { label: "a", count: 1 }, signal: AbortSignal.abort() });

    // @ts-expect-error 必須の props があるのに options を省いた
    mount(Required, place);
    // @ts-expect-error 必須の props があるのに props を省いた
    mount(Required, place, {});
    // @ts-expect-error 必須の props があるのに props を省いた
    mount(Required, place, { signal: AbortSignal.abort() });
    // @ts-expect-error 必須の欄を省いた
    mount(Required, place, { props: { count: 1 } });
  });
});
