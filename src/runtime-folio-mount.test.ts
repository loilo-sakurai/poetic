// createRoot(フォリオ, 根?) と handle.mount(plan-folio.md の手順 2)。testing/dom.ts を最初に import する
import { assertDev, captureErrors, click, devStats, flush, host, live, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { bool, createChannel, createRoot, createStore, css, folio, html, Island, mount, stanza, type Props } from "./index.ts";
import { jsx } from "./jsx-runtime.ts";

type Doc = { title: string; dirty: boolean };
const docStore = createStore<Doc, { rename(title: string): void; save(): void }>("fm-doc");
const panel = createChannel("fm", { open: bool({ default: false }) });

/** ストアを読み、操作するスタンザ */
const Title = stanza(({ useStore }) => {
  const doc = useStore(docStore);
  return { view: html(jsx("div", { children: [
    jsx("output", { children: doc.bind.title }),
    jsx("button", { onClick: doc.actions.save, children: "save" }),
  ] })) };
});
/** props を受け取るスタンザ */
const Label = stanza((_tools, props: Props<{ text: string }>) => ({ view: html(jsx("p", { class: "label", children: props.bind.text })) }));

/** 外の値を docStore として提供し、外の値 open をチャネルに写す、view のないフォリオ */
const outside = () => {
  const doc = live<Doc>({ title: "a", dirty: true });
  const open = live(true);
  const App = folio(() => ({
    stores: [docStore.from(doc, { rename: title => doc.set({ ...doc.get(), title }), save: () => doc.set({ ...doc.get(), dirty: false }) })],
    channels: [panel.from(open, on => ({ open: on }))],
  }));
  return { doc, open, App };
};

test("view のないフォリオは createRoot(App) で起動し、handle.mount で置いたスタンザがフォリオのストアを読む", () => {
  const { doc, App } = outside();
  const app = track(createRoot(App));
  assert.equal(app.element, null);
  const place = host();
  const m = app.mount(Title, place);
  assert.equal(m.element.parentElement, place);
  assert.equal(place.querySelector("output")?.textContent, "a");
  click(place.querySelector("button")!);
  assert.equal(doc.get().dirty, false);
  doc.set({ title: "b", dirty: true });
  assert.equal(place.querySelector("output")?.textContent, "b");
});

test("view のないフォリオも、チャネルを <html> に書く。<body> には何も足さない", () => {
  const { open, App } = outside();
  const before = document.body.childNodes.length;
  track(createRoot(App));
  assert.equal(document.documentElement.getAttribute("data-fm-open"), "true");
  assert.equal(document.body.childNodes.length, before);
  open.set(false);
  assert.equal(document.documentElement.getAttribute("data-fm-open"), "false");
});

test("handle.mount は何か所にでも置け、props も渡せる。1 つだけ stop できる", () => {
  const { App } = outside();
  const app = track(createRoot(App));
  const a = host(), b = host();
  const ma = app.mount(Label, a, { props: { text: "A" } });
  app.mount(Label, b, { props: { text: live("B") } });
  assert.equal(a.textContent, "A");
  assert.equal(b.textContent, "B");
  ma.stop();
  assert.equal(a.textContent, "");
  assert.equal(b.textContent, "B");
});

test("フォリオを stop すると、handle.mount で置いたものも止まって外れる(W31)", () => {
  const { doc, App } = outside();
  const app = createRoot(App);
  const place = host();
  app.mount(Title, place);
  let renders = 0;
  const Watch = stanza(({ useStore }) => {
    const d = useStore(docStore);
    return { view: html(jsx("i", { children: d.bind.title })), connect: ({ use, signal }) => { use(d).subscribe(() => renders++, { signal }); } };
  });
  const other = host();
  app.mount(Watch, other);
  // ストアを読まないスタンザも(ストアの提供が終わって止まるのではなく、フォリオと一緒に止まる)
  const text = live("p");
  let subscribed = 0;
  const plain = host();
  app.mount(Label, plain, { props: { text: { get: text.get, subscribe: (l, o) => { subscribed++; const off = text.subscribe(l, o); return () => { subscribed--; off(); }; } } } });
  assert.equal(plain.textContent, "p");
  assert.equal(subscribed, 1);
  app.stop();
  assert.equal(place.childNodes.length, 0);
  assert.equal(other.childNodes.length, 0);
  assert.equal(plain.childNodes.length, 0);
  assert.equal(subscribed, 0);
  doc.set({ title: "z", dirty: false });
  assert.equal(renders, 0);
  assert.equal(document.documentElement.hasAttribute("data-fm-open"), false);
});

test("止めたフォリオの handle.mount は例外。createRoot し直せる", () => {
  const { App } = outside();
  const app = createRoot(App);
  app.stop();
  assert.throws(() => app.mount(Label, host(), { props: { text: "x" } }), /止めたフォリオには mount できません/);
  const again = track(createRoot(App));
  again.mount(Label, host(), { props: { text: "y" } });
});

test("view のあるフォリオでも handle.mount で置ける。根の直下に置いたスタンザの中には置けない", () => {
  const App = folio(() => ({ view: html(jsx("body", { children: jsx(Label, { text: "in" }) })), stores: [docStore.from(live<Doc>({ title: "t", dirty: false }), { rename() {}, save() {} })] }));
  const app = track(createRoot(App, document.body));
  const place = host();
  app.mount(Title, place);
  assert.equal(place.querySelector("output")?.textContent, "t");
  const inner = document.querySelector("p.label")!;
  assert.throws(() => app.mount(Title, inner), /mount の置き先 <p> は、スタンザ .+ が描いた要素の中です/);
  // 根そのもの(<body>)には置ける(末尾に足す)
  const m = app.mount(Label, document.body, { props: { text: "end" } });
  assert.equal(document.body.lastElementChild, m.element);
});

test("置き先の検査:スタンザが描いた要素の中は例外、島の中は置ける。単独の mount も同じ", () => {
  const { App } = outside();
  const app = track(createRoot(App));
  let island: Element | undefined;
  const Host = stanza(({ useRef }) => {
    const body = useRef(Island);
    return { view: html(jsx("div", { children: [jsx("span", { class: "drawn" }), jsx(Island, { ref: body })] })), connect: ({ use }) => { island = use(body) as unknown as Element; } };
  });
  const hostMounted = app.mount(Host, host());
  const drawn = hostMounted.element.querySelector(".drawn")!;
  assert.throws(() => app.mount(Label, drawn, { props: { text: "x" } }), /描いた要素の中です/);
  assert.throws(() => app.mount(Label, hostMounted.element, { props: { text: "x" } }), /描いた要素の中です/);
  assert.throws(() => track(mount(Label, drawn, { props: { text: "x" } })), /描いた要素の中です/);
  const inIsland = app.mount(Label, island!, { props: { text: "ok" } });
  assert.equal(inIsland.element.parentElement, island);
  // 島の中に置いたスタンザの中には置けない
  assert.throws(() => app.mount(Label, inIsland.element, { props: { text: "x" } }), /描いた要素の中です/);
});

test("createRoot の根の誤り:view のないフォリオに根を渡す、view のあるフォリオに根を渡さないと例外", () => {
  const { App } = outside();
  assert.throws(() => createRoot(App, document.body), /view のないフォリオには根を渡しません/);
  const WithView = folio(() => ({ view: html(jsx("body", {})) }));
  assert.throws(() => createRoot(WithView), /根は <body> なので.*渡されていません/);
});

test("view のないフォリオに style を書くと例外。connect は書ける(既存のコードとのつなぎ)", () => {
  const Styled = folio(() => ({ style: css`:scope { color: red; }` }));
  assert.throws(() => createRoot(Styled), /view のないフォリオには style を書けません/);
  let connected = 0;
  const Connected = folio(() => ({ connect: ({ signal }) => { connected++; signal.addEventListener("abort", () => connected--); } }));
  const app = createRoot(Connected);
  assert.equal(connected, 1);
  app.stop();
  assert.equal(connected, 0);
});

test("view のないフォリオのストアを読むスタンザを handle.mount しても、見張りは鳴らない", async () => {
  const errors = captureErrors();
  const { doc, App } = outside();
  const app = track(createRoot(App));
  assertDev();
  const place = host();
  app.mount(Title, place);
  await flush();
  doc.set({ title: "c", dirty: false });
  click(place.querySelector("button")!);
  await flush();
  assert.deepEqual(devStats().violations, {});
  assert.equal(errors.calls.length, 0);
});

test("handle.mount の型:必須の props は省けず、型が合わなければ型エラー", () => {
  const { App } = outside();
  const app = track(createRoot(App));
  // @ts-expect-error text が必須(実行時は止めない。型だけの検査、W6)
  app.mount(Label, host());
  // @ts-expect-error text は string
  app.mount(Label, host(), { props: { text: 1 } });
  app.mount(Title, host());
});
