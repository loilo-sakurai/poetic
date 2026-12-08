# Poetic の書き方

Poetic では、UI の単位 **stanza** を、HTML・CSS・振る舞いを 1 つの TSX にまとめて書く。定義関数が `{ view, style, connect }` を返し、ランタイムがブラウザで**定義ごとに 1 回だけ**テンプレートと CSS に描く。インスタンスはテンプレートを複製して置き、その後は状態を data-* 属性と CSS 変数に書き込むだけである。文書は静的な `index.html` のままで、入口はフォリオ(文書に 1 つのシングルトン)だけ。フォリオが根の直下に(全体導入。既存の `<body>` を引き継ぐ)、離れた場所や既存のコードの要素にはフォリオの `mount()` で(部分導入も同じ)、スタンザを足していく。それ以外の DOM は管理しない。Vite のプラグインはなく、構文の書き換えもビルド時の評価もしない(JSX は tsconfig の `jsxImportSource: "poetic"` で、標準の変換のまま動く)。

この文書は、スタンザを書く人のための規則をまとめたもの。ライブラリは `src/`(`import … from "poetic"`)。

---

## 1. 守るべき不変条件

1. **JS は DOM の構造を作らない。**構造はすべて `view` に書き、ランタイムが定義ごとに 1 回だけテンプレートにする。`createElement`、`innerHTML`、`append` で要素を作ってはいけない。
2. **表示は状態だけで決まる。**状態はスタンザの中(`useState`)にあり、DOM は書き込むだけの写しである。DOM から状態を読み戻さない。
3. **見た目は CSS が決める。**JS は `style` を直接書かない。状態はチャネル(data-* と CSS 変数)を通して CSS に渡す。
4. **DOM を書くのはランタイムだけ。**属性・テキスト・構造・スタイルは、状態からランタイムが描く。`connect` が要素に対してしてよいのは、聞く(イベント)・測る(位置や大きさを読む)・ブラウザが持つ状態(フォーカス、選択、フォームの値、`<dialog>` の開閉、ポインタの捕捉)を動かすことだけ。`use(refs)` が生の要素ではなく取っ手を返すのはこのため(8 章)。開発中は、描き直し以外の DOM の変化をランタイムが見つけて知らせる。

---

## 2. ファイル

| ファイル | 中身 |
|---|---|
| `xxx.tsx` | スタンザ。1 ファイルに複数置いてよい |
| `app.tsx` | フォリオ(`folio(…)`。`view` がなくても `app.tsx`。文書に 1 つのルートスタンザ。根は `<body>`)。`index.html` の `<script type="module">` で `createRoot(App, document.body)` する。部分導入では `view` のないフォリオを `createRoot(App)` し、戻り値の `mount()` で置く(9 章) |
| `xxx.model.ts` | 状態の型、初期値、遷移(`(state, ...args) => state` の純粋な関数)。DOM を知らない |
| `xxx.channel.ts` | フォリオやスタンザの CSS が共有するチャネルの定義 |
| `xxx.store.ts` | フォリオが提供し、スタンザが `useStore` で読むストアの契約(型と名前だけ。9 章) |
| `index.html` | 静的な HTML。見出しや説明など振る舞いのない部分は手で書き、スタンザの置き場所(`<div id="…">`)を用意する。`<html>` は JSX に書かない |

- **`.tsx` は UI(スタンザとフォリオ)だけ。**JSX を書くのはこのファイルで、種類を表す接尾辞は付けない(スタンザかフォリオかは `stanza(…)` / `folio(…)` で分かる)。
- **`.ts` には役割を `.` で付ける**(`.model` / `.channel` / `.store`)。JSX を持たないので、Node の `--test` からそのまま読める。

ファイルの最上位に置いてよいのは、import、チャネルの定義、スタンザの定義、純粋な補助関数だけ。最上位で DOM、`window`、`localStorage` に触ってはいけない(定義関数が動く前に副作用が起きると、置く順番や既存のコードとの関係が読めなくなるため)。

---

## 3. スタンザの形

```tsx
import { stanza, html, css, type Props } from "poetic";
import { themeChannel } from "./theme.channel.ts";

export const ThemeSwitch = stanza(({ useRef }, props: Props<{
  dark: boolean;
  toggle: () => void;
}>) => {
  const button = useRef("button");

  return {
    view: html(
      <div class="theme-switch">
        <button type="button" aria-pressed={props.bind.dark} onClick={props.toggle} ref={button}>暗くする</button>
      </div>
    ),
    style: css`
      :scope { display: flex; }
      ${themeChannel.is("mode", "dark")} button { background: #111; color: #eee; }
    `,
    connect: ({ use, signal }) => {
      use(button).addEventListener("focus", () => { /* … */ }, { signal });
    },
  };
});
```

- `.tsx` で `export const X = stanza(定義関数)` と書く。定義関数は第 1 引数で道具(`useState`、`useRef`、`useEach`、`useDerive`、`useTask`、`useName`、`useStore`。4 章)を受け取り、`{ view, style, connect }` を返す。`view` だけが必須。他のファイルから配置するものは export する。
- 置き場所から値や操作を受け取る場合は、第 2 引数を `props: Props<…>` とする。受け取るものがなければ書かない(道具も要らなければ引数なし、props だけなら `(_, props: Props<…>)`)。定義は `<X />` として配置する。
- 返す欄:`view` は `html(<div>…</div>)` で包んだマークアップ(5 章)、`style` は `` css`…` `` で作ったスタイル(6 章)、`connect` はブラウザでの処理(8 章)。フォリオ(`folio(…)`)はこれに `channels`(7 章)と `stores`(9 章)を加えられる。ほかの欄を返すと例外になる。`channels` と `stores` を `stanza(…)` に書くと型エラー。
- **`view` は定義の時点で確定する。**JSX は定義関数の中で 1 回だけ評価され、その木からランタイムが 1 回だけテンプレートを描き、インスタンスはそれを複製する。描画のたびに作り直す関数ではない。`html(…)` は受け取った木をそのまま返すだけの包みで、`view` 欄に渡す印(`` css`…` `` と同じ)。包まずに JSX を書くと型エラーになる。
- スタンザの ID は、`createRoot` と `mount` で出会った順にランタイムが振る。ID を自分で書かない。ID を localStorage のキーなどに使わない。
- **定義関数は、初めて使われるときに 1 回だけ動く**(モジュールを読み終えた後。そのため `view` の中で、後ろで定義したスタンザや自分自身を置ける)。React の関数コンポーネントのように描画のたびに動くのではない。定義関数の中では宣言だけを行い、DOM には触らない。インスタンスごとの処理は `connect` の中に書く。
- 定義関数は同期関数にし、道具は return する前に呼ぶ(return した後に呼ぶと例外)。

---

## 4. 道具

### 4.1 名前の規則

- **道具は定義関数の第 1 引数で受け取る**:`useState`、`useRef`、`useEach`、`useDerive`、`useTask`、`useName`、`useStore`。`poetic` からは import できない。`useName` 以外は後から参照する値(ハンドル)を宣言し、`connect` の中で `use(xx)` すると実体になる(`useName` は名前の文字列を返す)。
  - **React のフックではない。**定義のときに 1 回だけ動く宣言で、`const` に代入して使う。`connect` の中で呼ぶと例外になる。
- **大文字で始まる名前は、スタンザとフォリオだけ**(`export const Sidebar = stanza(…)`、`export const App = folio(…)`)。JSX で `<Sidebar />` と置けるのも大文字の名前だから。契約を作る関数は小文字の `create*`(`createChannel`、`createStore`)、作った契約は小文字の変数(`sidebarChannel`、`editorStore`)に入れる。`poetic` が出す `Island` / `Slot` は JSX の要素として書く部品なので大文字。
- **登録は返す欄で書く**:マークアップは `view`、スタイルは `style`、振る舞いは `connect`、フォリオのチャネルは `channels`、ストアは `stores`。欄は 1 つずつで、何度も呼ぶ登録の関数はない。

### 4.2 一覧

| 道具 | 書き方 | 意味 |
|---|---|---|
| `useState` | `const [state, actions] = useState(initial, { name: fn })` | 状態と、それを変えるアクションを組で宣言する。`fn` は `(state, ...args) => 新しい state` の純粋な関数。状態を変えられるのはアクションだけ |
| `useRef` | `const button = useRef("button")` | マークアップの要素への参照を 1 つ宣言する。引数はタグ名の文字列。名前は宣言の順に振られる。`use(button)` は生の要素ではなく取っ手を返す(8 章)。`useRef(Island)` は島への参照で、`use(body)` は生の要素(8 章) |
| `props` | `stanza((_, props: Props<{ title: string }>) => …)` | 定義関数の第 2 引数で、置き場所の属性から受け取る依存を宣言する(8 章) |
| `useEach` | `const rows = useEach(state, st => items, item => item.id)` | 状態から一覧の項目を作る。第 3 引数はキー(5 章)。`use(rows)` で行の要素を引く(8 章)。受け取った props からも一覧を作れる(`useEach(props, p => p.rows, r => r.id)`) |
| `useTask` | `const save = useTask(async (arg, { signal }) => …, { mode, done })` | 非同期の操作を宣言する(下の「非同期の操作」)。`onClick={save.run}`、状態は `save.bind.pending` / `save.bind.error` |
| `useStore` | `const editor = useStore(editorStore)` | フォリオが提供するストアを読む(9 章)。`editor.bind.x` で束縛し、`editor.actions.save` で操作する。`useEach` / `useDerive` の元にもできる。`use(editor)` で `get` / `subscribe` / `actions` |
| `useDerive` | `const view = useDerive(state, st => ({ … }))` | 状態から計算した値を宣言する。`view.bind.x` で束縛する(5 章)。受け取った props からも計算できる(`useDerive(props, …)`)。`use(view)` で `get` と `subscribe`(描き直した後、浅く比べて変わったときに呼ばれる) |
| `useName` | `const spin = useName("spin")` | 大域の名前(`@keyframes`、`@property`、`@font-face`)に使う、ほかのスタンザと重ならない名前の文字列を返す(6 章)。ハンドルではない |

返す欄:

| 欄 | 書き方 | 意味 |
|---|---|---|
| `view` | `view: html(<div>…</div>)` | マークアップ(5 章)。必須。`html` は `poetic` から import する、何もしない包み |
| `style` | `` style: css`…` `` | CSS。自分の領域にだけ効く(6 章)。`css` は `poetic` から import するタグ関数 |
| `connect` | `connect: ({ use, signal, unsafeElement }) => { … }` | ブラウザでの命令的な処理(8 章) |
| `channels` | `channels: [layout.from(state, st => ({ … }))]` | `folio(…)` だけ(`stanza(…)` では型エラー)。状態か外の `LiveValue` を共有チャネルに写す(7 章) |
| `stores` | `stores: [editorStore.from(state, actions)]` | `folio(…)` だけ(`stanza(…)` では型エラー)。状態とアクションをストアとして提供する(9 章) |

- **状態とアクションは必ず組で宣言する。**アクションのない状態は定数で、アクションは状態なしに作れない。
- **単数か複数か**:アクションは 1 つの状態に対する遷移の集まりなので、まとめて宣言する。ref は要素ごとに型が違うので、1 つずつ宣言する。
- **モデルのファイルは、遷移を `actions` としてまとめて export する**(`export const actions = { toggle, resize, … }`)。スタンザは `useState(model.initial, model.actions)` と書く。モデルを作るほどでない小さいスタンザは、その場で遷移を書く(`useState({ recording: false }, { start: () => ({ recording: true }) })`)。

書く順序:ハンドル(`useStore` → `useState` → `useTask` → `useDerive` → `useRef` → `useEach` → `useName`)→ `return { view, style, connect }`。

### 4.3 非同期の操作:`useTask`

アクションは純粋な同期関数のままにし、保存・読み込み・IPC などの非同期の処理は `useTask` で宣言する。結果は `done` のアクションで状態に入れる。

```tsx
const [state, actions] = useState({ doc: null as Doc | null }, { loaded: (st, doc: Doc) => ({ ...st, doc }) });
const load = useTask(async (id: string, { signal }) => fetchDoc(id, signal), { mode: "replace", done: actions.loaded });

view: html(
  <>
    <button type="button" onClick={load.run.with(row.bind.id)}>開く</button>
    <p hidden={load.bind.pending.not()}>読み込み中…</p>
    <p hidden={load.bind.error.is(null)}>{load.bind.error}</p>
  </>
),
```

- `fn(arg, { signal })` は非同期の処理だけを書く。状態は書かない(読めもしない)。必要な値は引数で渡す(`save.run.with({ id: state.bind.id, text: state.bind.text })`)。
- `done` に成功したときの結果を、`fail` に失敗の知らせ(文字列)を受け取る操作を渡す。自分のアクションか、受け取った関数(`.with` なし)。
- `task.bind.pending`(実行中か)と `task.bind.error`(最後の失敗の知らせ、成功したら `null`)を束縛で読む。
- 実行中にもう一度呼ばれたとき(`mode`、既定は `replace`):
  - `replace`:前の実行の `signal` を中断し、結果を捨てて新しく始める。検索や文書の読み込み。
  - `queue`:前の実行が終わってから順に行う。保存。
  - `drop`:新しい呼び出しを捨てる。二重送信の防止。
- スタンザが外れたら `signal` が中断され、結果は捨てられる。
- `connect` では `use(task)` で `run(arg)`(終わったら解決する Promise)、`get`、`subscribe` を受け取る。

### 4.4 ハンドルの 2 つの顔

ハンドルは、定義関数の中では**宣言**として、`use` した後は**実体**として使う。

| ハンドル | 宣言として(`view` の中など) | 実体として(`use(handle)` の戻り値) |
|---|---|---|
| `state` | `state.bind.open`(属性の値に書く) | `get()`、`subscribe(fn, { signal })`。読むだけで、`set` はない。`subscribe` は登録したときには呼ばれないので、今の値が要るなら `get()` で読む |
| `actions` | `actions.toggle`(`onClick` などに書く) | `toggle()`、`resize(320)`(呼び出し) |
| `button`(`useRef`) | `ref={button}`(タグ名が一致する要素にだけ書ける。違えば型エラー) | 要素の取っ手(生の要素ではない。8 章) |
| `rows`(`useEach`) | `rows.map(row => …)` | `element(key)`、`ref(key, rename)`、`keyOf(event, rename?)` |
| `save`(`useTask`) | `save.run`、`save.run.with(…)`(`onClick` などに書く)、`save.bind.pending` / `save.bind.error` | `run(arg)`(終わったら解決する Promise)、`get()`、`subscribe(fn, { signal })` |
| `view`(`useDerive`) | `view.bind.x` | `get()`、`subscribe(fn, { signal })` |
| `editor`(`useStore`) | `editor.bind.x`、`editor.actions.save` | `get()`、`subscribe(fn, { signal })`、`actions` |
| `props` | `props.bind.title`(値の束縛)、`props.select`(受け取った操作) | 親から渡された値 |

`use` は `connect` の引数で受け取る。定義関数の中で `state.get()` のような実体の操作はできない。

---

## 5. マークアップ(`view`)

- JSX は**正しい TSX**で書く。属性名は HTML のまま(`class`、`for`、`tabindex`、`readonly`、`aria-*`)。
- **書ける属性は、要素ごとの許可の一覧で決まる**([src/dom-names.ts](src/dom-names.ts))。どの要素にも書ける属性(`id`、`class`、`title`、`hidden`、`tabindex`、`role` など)と、要素ごとの属性(`<a>` の `href`、`<input>` の `type` / `value`)だけが型を通る。書き間違い(`clas`)、要素に合わない属性(`<div href>`)、React の名前(`className`、`htmlFor`、`readOnly`、`tabIndex`)は型エラー。React の名前は実行時も例外。
  - `data-*` と `aria-*`(ハイフンを含む名前)は、TypeScript の JSX が照合しないので、どれでも書ける。
  - SVG と MathML、カスタム要素(`<x-foo>`)は要素ごとの一覧がないので、属性の名前は照合しない(React の名前と `style` は書けない)。
  - 一覧にない正しい HTML の属性を見つけたら、`dom-names.ts` に足す。
- 属性に書けるのは**直列化できる値だけ**:文字列、数値、真偽値、`state.bind.xxx`(状態の束縛)。関数やオブジェクトは書けない。
- `href`、`src`、`action` などの URL 属性は、描くときも実行中も属性名に応じて検査する。相対 URL と `http:`・`https:` を使え、リンク先には `mailto:`・`tel:` も使える。`data:` は `<img>` の `src` と画像候補(`srcset`、`imagesrcset`)で画像を指定する場合に使える。許可されない値の属性は省かれる。
- **`style` 属性は書けない。**見た目は `style` 欄に、値はチャネルで渡す。
- **`<style>` と `<script>` の中身は書けない**(テキストも束縛も描画エラー)。中身は HTML のエスケープが効かない生のテキストで、値を束縛すると閉じタグで要素を抜けられる。見た目は `style` 欄に、変わる値はチャネルで CSS 変数に、振る舞いは `connect` に書く。中身のない `<script src>` は書ける。
- **イベント**:`onClick={actions.toggle}` のように、`useState` で宣言したアクションだけを書ける。**引数の要る操作はそのままでは書けない**(`onClick={actions.resize}` は型エラー)。引数が 1 つで、その値が束縛にあるなら `.with(…)` で渡す:`onClick={actions.select.with(row.bind.id)}`。値はイベントのときに引く。**複数の値の要る操作は、名前付きの 1 つの値で受け取る**:`onClick={actions.open.with({ id: row.bind.id, mode: "pin" })}` と書き、操作は `open: (st, { id, mode }) => …`。欄ごとに束縛か定数(文字列・数値・真偽値・`null`)を書け、型は操作の引数の欄で縛られる。置き場所で受け取った関数(`props`)も同じように書ける:`onClick={props.select.with(props.bind.path)}`。それ以外(入力の値、現在時刻、乱数)は `connect` から呼ぶ。操作を分ける(`open` と `openPinned`)必要はない。イベント名は `on` + DOM のイベント名を語の切れ目で大文字にしたもの(`onClick`、`onDblClick`、`onKeyDown`、`onPointerDown`、`onFocusIn`)。書き方は 1 つのイベントに 1 つで、一覧(`dom-names.ts` の `EVENTS`)にない名前は型エラーで、実行時も例外(`onClik`、`onKeydown`、React の `onDoubleClick`)。泡立たないイベント(`onFocus`、`onBlur`、`onMouseEnter` など)も書ける(ランタイムが捕獲段階で受ける)。
- **参照**:`ref={button}`。`useRef("button")` で宣言したものは `<button>` にしか付けられない(型エラー)。
- **束縛**:`aria-pressed={state.bind.open}` のように、状態のキーを属性に結び付ける。`aria-*` と `data-*` は `"true"` / `"false"`、それ以外の真偽値は属性の有無になる(`hidden={state.bind.closed}`)。
- **比べる・反転する**:束縛は値ではないので、`===` や `!` は使えない(`===` は型エラー。`!x.bind.a` は型では止まらず、いつも `false` になる)。文字列や数値にもできない(`` `${x.bind.a}` ``、`"件数: " + x.bind.n` は実行時に例外。テキストは `<span>{x.bind.a}</span>` と要素のただ 1 つの子に書き、組み合わせた文字列は `useDerive` で作る)。`x.bind.kind.is("doc")` で等しいか、`x.bind.active.not()` で反転した真偽値の束縛になる。属性、テキスト、条件のどこにでも書ける(`hidden={item.bind.active.not()}`)。`is` の引数は束縛の型で縛られる(`"pdf"` のような範囲外の値は型エラー)。それ以上の計算は `useDerive` で値にする。
- **条件で出し入れする**:`<ul present={state.bind.open}>…</ul>` と書くと、条件が true の間だけ要素を DOM ごと置く。スタンザにも書ける(`<Panel present={state.bind.open} />`)。DOM ごと出し入れする書き方はこれだけ。
  - 2 つのうち 1 つを置くなら、条件と反転した条件を並べる:`<ImageView present={item.bind.kind.is("image")} />` と `<DocView present={item.bind.kind.is("image").not()} />`。種類が 3 つ以上なら `.is(…)` を並べる。
  - 値は束縛か、`.is(…)` / `.not()` を付けた束縛。真偽値の定数も書ける(`false` なら置かない)。
  - **値があるときだけ置き、子に null なしで渡すなら、束縛の `.present(…)`**:`{cur.bind.doc.present(doc => <DocEditor doc={doc} />)}`。値が `null` / `undefined` でない間だけ、関数が返した要素かスタンザを置く(`0`、`""`、`false` では外さない)。関数の引数は同じ場所を指す束縛で、型から `null` / `undefined` を外してある。子は `Props<{ doc: Doc }>` で受けられ、`?.` や `??` が要らない。関数は定義のときに 1 回だけ呼ばれる。返せるのは要素かスタンザ 1 つで、`present` 属性とは重ねられない。値がないときの表示は `present={cur.bind.doc.is(null)}` で並べる。
  - **`{state.bind.open && <ul>…</ul>}` や三項演算子で書いてはいけない。**束縛はオブジェクトなので常に真になり、型でも実行時でも止まらずに、いつも置かれる。
  - 外すと、中のスタンザのインスタンスは捨てられる。置き直すと初期状態から。
  - 見せる/隠すだけなら、CSS か `hidden={…}` で書く(DOM と状態が残る)。
- **テキストの束縛**:`<span>{state.bind.x}</span>`。束縛は**要素のただ 1 つの子**にする(他のテキストや要素と並べると描画エラー)。
- **一覧**:`useEach` で宣言し、`<ul>{rows.map(row => <li>…</li>)}</ul>` と書く。
  - `rows.map(…)` は要素のただ 1 つの子にする。行は根の要素を 1 つにする。
  - 1 つの `useEach` の `map` は 1 か所にだけ書く(2 か所目は例外)。同じ一覧を 2 か所に描くときは、同じ元とキーで `useEach` を 2 つ宣言する。
  - 行の中では `row.bind.x` で項目に束縛する。項目全体は `row.value` で束縛する。どちらもその `map` の中で使う。
  - 行はキーで使い回される。並べ替えても同じ要素が動くので、フォーカスや入力中の値が残る。新しいキーの行だけテンプレートを複製する。
  - 項目には、行に写す値をすべて入れる(選択中か、星付きかなど)。行の見た目は `data-*` に束縛して CSS で決める。行ごとに要素を出し入れしない(名前の変更中の入力欄も、最初から置いて CSS で出し分ける)。
  - 行の根にはスタンザを置ける(`rows.map(() => <X />)`。8 章の attach)。同じスタンザの中で一覧を入れ子にはできない。入れ子にするときは行をスタンザにし、その中で一覧を作る。
  - **再帰**。行のスタンザは、自分の一覧の行に自分自身を置ける(ファイルツリーの `TreeNode`)。
  - 行の中にも `ref={rename}` を書ける。行ごとにあるので、`use(rename)` ではなく `use(rows).ref(key, rename)` で引く(`use(rename)` は例外になる)。
  - 1 つの要素に置ける一覧は 1 つ。2 種類の一覧(ペインと境界線など)は、別々の要素に置いて重ねる。
- **要素ごとの数値(位置や大きさ)は `data-*` に束縛し、CSS の型付きの `attr()` で読む**:`data-x={row.bind.x}` と `left: calc(attr(data-x type(<number>), 0) * 100%)`。`style` は書けない。型付きの `attr()` は Chrome 133 以降のみ(他のブラウザは未確認)。
- **状態の初期値に、現在時刻や乱数を使わない。**初期値は定義の時点で 1 回だけ評価され、テンプレートにも、すべてのインスタンスにも同じ値が入る。時刻や乱数は `connect` で決めて操作の引数に渡す。
- **スタンザの `view` は根の要素を 1 つにする**(断片 `<>…</>` で複数の要素を並べない)。
- **派生した値**:状態から計算した値(条件、表示用の文字列)は `useDerive` で宣言し、`view.bind.x` で束縛する。テキスト、属性、`.with(…)` の引数、条件に使える。`connect` で `textContent` を書かない。
- **子のスタンザは `<Child />` と置くだけで動く。**同じスタンザを何か所に置いてもよい。子に渡す値と操作は `props` に書く。子要素は、子が `<Slot />` を持つときに渡せる(8 章)。
- **フォーカス**:状態から決まるフォーカスは `focus={pane.bind.active}` と束縛する。値が false から true になったときに、その要素へフォーカスを移す(すでに中にフォーカスがあれば動かさない)。属性は書かない。最初の描画では動かさず、後から複製した行では動かす。

---

### 5.1 描き直しは同期

状態を変えると、その場で描き直す。**操作から戻った時点で、DOM は新しい状態に揃っている。**`subscribe` の関数も、描き直した後に最後の値で呼ばれる。待つ(`queueMicrotask`、`requestAnimationFrame`)必要はない。

```ts
const id = String(current.get().nextId);
live.add(Date.now());
lines.ref(id, main)?.focus();   // 新しい行はもうある
```

- まず宣言で書けないかを考える(`focus={…}` の束縛など)。`connect` で要素に触るのは、宣言で言えないもの(入力欄に今の値を入れて全選択する、測ってから決める)だけにする。
- 描き直しの最中に状態が変わったら、終わってからもう一度描く。描き直しと `subscribe` の中で状態を変え続けると例外になる。
- 1 つのイベントで操作を何度も呼ぶと、その回数だけ描き直す。
- **例外:ブラウザが描き直しの前の DOM を必要とするとき**は、1 フレーム遅らせてよい。`dragstart` でドラッグ中の印(半透明など)を付けると、ブラウザがドラッグ像を撮る前に描き直されて、像まで半透明になる。この場合は `requestAnimationFrame(() => live.dragStart(id))` と、操作の呼び出しを遅らせる(遅らせるのは操作で、DOM を直接書かない)。

## 6. CSS(`style`)

スタンザの `style` は、ランタイムが `@scope` で包み、カスケードレイヤー `poetic` に入れる。**自分の領域にだけ効き、子のスタンザの中身には効かない。**

```css
@layer poetic {
  @scope ([data-stanza="<このスタンザの ID>"]) to (:scope [data-stanza] > *, :scope [data-slot] > *) { /* 書いた CSS */ }
}
```

- **スタンザの CSS は既定の見た目で、導入先の CSS が上書きできる。**レイヤーの外にある導入先の CSS(Tailwind v3、既存アプリの CSS)は、詳細度に関係なくスタンザに勝つ。`@scope` はスタンザの CSS を外へ漏らさないだけで、外の CSS が中に効くのは止めない。
  - 導入先のリセット(`button { padding: 0 }` など)も勝つ。スタンザの見た目を残したいリセットは、`poetic` より前のレイヤーに入れる(`@layer base, poetic;` と宣言してから `@layer base { … }`。`examples/shared.css`)。
  - ランタイムはレイヤーの順序を宣言しない。スタンザのシートは文書のシートより後ろに並ぶので、導入先が宣言したレイヤーには、何もしなければスタンザが勝つ。Tailwind v4 は、宣言に `poetic` を書いて、preflight には勝ち、ユーティリティには負ける位置に置く:`@layer theme, base, poetic, components, utilities;` を `@import "tailwindcss";` の前に書く。
  - スタンザの CSS に `!important` を書かない。レイヤーの中の `!important` は順序が反転し、導入先から上書きできなくなる。

- **根の要素は `:scope` で指す。**スコープの中のセレクタは根の子孫にしか一致しないので、根の要素のクラス(`.sidebar { … }`)では指せない(描画エラー)。`:scope { … }` か `&.sidebar { … }` と書く。
- **自分の中の要素は、そのままクラスやタグで指す**(`.resizer`、`ul`)。クラス名は他のスタンザと衝突しない。
- **子のスタンザの根の要素は、親が配置できる**(`grid-column`、`margin` など)。子の中身には届かない。親と子が子の根の要素に同じ詳細度で指定したら、子が勝つ。中身の見た目は子が決め、置き場所は親が決める。
- **`html`、`body`、`:root` はスタンザの CSS で指せない**(描画エラー)。文書全体の見た目(`body` の grid、ドラッグ中のカーソルなど)はフォリオの `style` に書く。フォリオの `style` も同じように包まれ、フォリオの根(`<body>` か `<html>`)は `:scope` で指す(9 章)。
- **フォリオやスタンザの CSS でチャネルの状態を読むには `channel.is(key, value)` を使う。**単独で書けば自分の根の要素、後ろに子孫セレクタを続ければ自分の中の要素を指す。

```css
${layoutChannel.is("dense", true)} { gap: 4px; }               /* 根の要素 */
${layoutChannel.is("dense", true)} .item { padding: 2px; }     /* 自分の中の要素 */
```

**children の中身**(8 章)は、DOM の上では枠の中にあるが、見た目は書いた側が決める。

```css
/* children を渡したスタンザは、枠の中にある自分の差し込み口にもスコープする */
@scope ([data-stanza="<ID>"], [data-slot-owner="<ID>"]) to (:scope [data-stanza] > *, :scope [data-slot] > *) { … }
```

- **書いた側の CSS は、枠の中の中身に効く**(`.line b { … }`)。
- **枠の CSS は、差し込み口の要素までで止まる。**中身には届かない(枠の `button { width: 100% }` は中身のボタンに効かない)。子の根の要素を親が配置するのと同じで、差し込み口の要素は「中身を持たない子」として枠が並べ方を決める。
- **差し込み口の要素は枠のもの。**書いた側の、根を主語にした規則(`:scope { … }`、`&.x { … }`、`${ch.is(…)} { … }`)は差し込み口に当たらない(ランタイムが `:not([data-slot])` を付ける)。差し込み口の中では、先祖の位置の `:scope` は差し込み口の要素を指す(`:scope > p` は中身の最上位の `p`)。
- 継承する値(`color`、`font`、CSS 変数)は木に沿って枠から中身へ継承される。枠から中身へ見た目の調整値を渡すなら CSS 変数を使う。
- **`@media`、`@supports`、`@container`、`@layer` は書ける**(中のセレクタにも `@scope` が掛かる)。**`@keyframes`、`@property`、`@font-face` は大域**で、`@scope` の中に書いても外に効き、同じ名前を書いた別のスタンザと黙って上書きし合う。スタンザでは名前に `useName` の戻り値を使う(直書きは描画エラー)。フォリオの `style` は直書きしてよい。

```tsx
stanza(({ useName }) => {
  const spin = useName("spin");     // "spin-3" のように、ほかのスタンザと重ならない名前
  const angle = useName("angle");
  return {
    view: …,
    style: css`
      @keyframes ${spin} { to { rotate: 1turn } }
      @property --${angle} { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
      .icon { animation: ${spin} 1s linear infinite; }
    `,
  };
});
```

  名前は CSS のためのもの。状態の保存のキーなどには使わない。

---

## 7. チャネル

チャネルは、フォリオの状態(または既存のコードが持つ外の値)を `<html>` の `data-*` 属性と CSS 変数に写す契約。定義を export し、フォリオやスタンザの CSS から同じ定義を import して読む。状態を書き込むのはフォリオで、定義関数が返す `channels` に `channel.from(state, 写す関数)` を並べる。

```ts
// layout.channel.ts
import { createChannel, oneOf, px } from "poetic";

export const layout = createChannel("layout", {
  mode: oneOf(["list", "grid"], { default: "list" }),
  gap: px({ min: 0, max: 32, default: 8 }),
});
```

```tsx
// app.tsx
import { folio, html } from "poetic";
import { layout } from "./layout.channel.ts";
import { List } from "./list.tsx";

export const App = folio(({ useState }) => {
  const initial: { mode: "list" | "grid"; gap: number } = { mode: "list", gap: 8 };
  const [state] = useState(initial, {});

  return {
    view: html(<body><List /></body>),
    channels: [layout.from(state, st => ({ mode: st.mode, gap: st.gap }))],
  };
});
```

読み手のスタンザは、配置の深さにかかわらず同じ `layout` を import し、CSS で使う。

```tsx
style: css`
  :scope { gap: ${layout.var("gap")}; }
  ${layout.is("mode", "grid")} { display: grid; }
`,
```

- `from` に渡すのは、フォリオの状態か、外の変わる値(`LiveValue`:`get` と `subscribe` を持つ値)。写す関数はチャネルのキーをすべて返す。同じチャネルを `channels` に 2 回書くと例外。複数の文書で同じチャネル定義を共有できる。
- **既存のコードが持つ状態は、そのまま写せる**(フォリオに移さなくてよい)。外の値が知らせたら、そのチャネルだけを `<html>` に書き直す(フォリオは描き直さない)。購読はフォリオの `stop()` で外れる(`subscribe` が返す解除関数も呼ぶ)。

  ```tsx
  export const App = folio(() => ({
    view: html(<body><Editor /></body>),
    channels: [theme.from(app.themeLive, t => ({ mode: t.mode, accent: t.accent }))],
  }));
  ```
- `channels` は `folio(…)` の欄。`stanza(…)` に書くと型エラー(実行時も例外)。
- `bool` と `oneOf` は属性に写り、`is()` で読む。ほかは CSS 変数に写り、`var()` で読む。属性名は `data-<チャネル名>-<キー>`、CSS 変数名は `--<チャネル名>-<キー>`。
- CSS 変数の種類。どれも値を検査してから書き、形の崩れた値は例外になる(`;` や `}` で宣言を抜けることはできない)。数値の種類は範囲外を丸めて収める。

| 種類 | 状態の値 | CSS の値 | 使いどころ |
|---|---|---|---|
| `px({ min, max, default })` | 数値 | `12px`(整数に丸める) | 幅、間隔 |
| `dimension(単位, { min, max, default })` | 数値 | `1.25rem`、`90deg`、`150ms`、`2fr` | 長さ、角度、時間、比。単位は CSS の単位(`CssUnit`) |
| `percent({ min, max, default })` | 数値 | `50%` | 比率 |
| `num({ min, max, default, integer? })` | 数値 | `0.3` | `flex-grow`、`opacity`、`line-height`、`font-weight` |
| `color({ default })` | 文字列 | `#245cc5`、`oklch(70% 0.1 250)` | テーマの色。16 進、色の名前、`rgb()` / `hsl()` / `hwb()` / `lab()` / `lch()` / `oklab()` / `oklch()` / `color()`(中は数値と `none` だけ) |
| `fontFamily({ default })` | 文字列の配列 | `"Hiragino Sans", sans-serif` | 書体。総称名は引用符なし、ほかは文字列にする |
| `keyword(候補, { default })` | 候補のどれか | `dashed` | `border-style` など、語で決まる値を `var()` で読むとき(`oneOf` は属性に写り `is()` で読む) |
| `text({ default, maxLength? })` | 文字列 | `"…"`(引用符で囲み、逃がす) | `content` |
| `image({ default })` | URL か `null` | `url("…")` / `none` | 壁紙。URL は `<img src>` と同じ規則(相対、`http(s)`、画像の `data:`) |

  テーマのように変数の名前が決まっているものは、チャネルに静的に宣言し、値を状態から渡す(`theme.from(state, st => st.theme)`)。`<style>` を注入しない。
- CSS は `is(key, value)` で条件を読み、`var(key)` で長さを読む。キーと値の型、名前、既定値は共有定義から決まる。
- 子の処理がフォリオの値や操作を必要とするときは、置き場所の props で渡す。

### 一時的な表示

ドラッグ中の幅などは、一時的な状態として確定値と分けて持つ。CSS に渡す値は `from` の写す関数で選び、保存や購読には確定値を使う。サイドバーはドラッグ中の幅があればそれを CSS に渡し、ドラッグ終了時に幅の確定と一時状態の消去を同じ操作で行う。

行や要素の範囲で完結する値は、`data-*` など自分の DOM に束縛する。文書全体の CSS で使う値は、フォリオの状態からチャネルを通して `<html>` に写す。

---

## 8. connect と子のスタンザ

`connect` の相手は、自分の DOM とブラウザの API。道具は `use`、`signal`、`unsafeElement`。書くのは、連続するジェスチャー、ポインターの捕捉、`focus()` などのブラウザの API、Observer、タイマー、`fetch`、グローバルなキー、保存。子のスタンザの DOM には触らない。子への依存は、置き場所の属性で渡す(下の「依存」)。

- `connect` のリスナーや購読には、必ず `{ signal }` を付ける(取っ手の `addEventListener` は、`signal` がないと例外)。

### 要素の取っ手

`use(ref)` と `use(rows)` が返すのは、見た目を作らない操作だけを持つ取っ手。型は `useRef` のタグ名で決まる。

| 取っ手 | 操作 |
|---|---|
| すべての要素 | `addEventListener`(`signal` 必須)、`focus`、`blur`、`scrollIntoView`、`getBoundingClientRect`、`setPointerCapture` / `releasePointerCapture` / `hasPointerCapture`、`contains` |
| `input`、`textarea` | 上に加えて `value`、`selectionStart` / `selectionEnd`(読むだけ)、`select()`、`setSelectionRange()`(`input` は `checked` も) |
| `select` | 上に加えて `value` |
| `dialog` | 上に加えて `showModal()`、`close()`、`open`(読むだけ) |

- `textContent`、`setAttribute`、`classList`、`querySelector`、`parentElement` はない。表示は束縛で書き、別の要素は `ref` を付けて引く。
- **一覧の行**は `use(rows)` で引く:`element(key)` は行の根、`ref(key, rename)` は行の中の ref。イベントがどの行で起きたかは `keyOf(event)`、どの行のどの ref かは `keyOf(event, rename)`(その ref の中で起きたときだけキーを返す)。
- **フォームの値はブラウザが持つ。**入力中の値を状態に写さない。始めるときに `value` を入れ、確定のときに読んで操作に渡す。
  - **入力中の値から計算した表示**(文字数、頻出語)は、`input` のリスナーで `value` を読んで計算し、**結果だけ**を操作で状態に入れてよい。値そのものは状態に入れない。
  - 数の決まった入力欄(エディタ A と B)は、`useRef("textarea")` を欄の数だけ書く。初めの値はマークアップに書いてよい(`<textarea>{model.texts.a}</textarea>`)。
  - 一覧の行の入力欄に初めの値を入れるときは、`connect` で `use(rows).ref(key, field).value = …` と入れる。行の項目をテキストとして束縛しない(ユーザーが入力した後は効かない)。
  - **取っ手で `value` を書けるのは、利用者が編集する値を持つ欄だけ**(テキストの類の `input`、`range`、`color`、日付の類、`textarea`、`select`)。`input` の `type` が `checkbox` / `radio` / `hidden` / `button` / `submit` / `reset` / `image` / `file` のとき、取っ手に `value` を書くと例外になる(読むことはできる)。これらの `value` は属性に映るか、書けない。JSX の属性に書き、変わる値は状態から束縛する(`<input type="checkbox" value={state.bind.id} />`)。チェックの状態は `checked` で動かす。
- `event.target` は生の要素なので、書けてしまう。書かない。行や ref を知りたいときは `keyOf` を使う。
- 生の要素がどうしても要るとき(`MutationObserver` で観察する)は `unsafeElement(handle)` で取り出す。読むだけに使う。書けば開発中に知らせが出る。
- **開発時の見張り**:描き直し以外で DOM が変わると、スタンザの ID を付けて `console.error` に出し、`window.__stanza.violations` にスタンザごとの数を数える。`<dialog>` / `<details>` の `open` はブラウザが書くので数えない。本番の束には入らない。
### 島:`Island`

外のライブラリ(コードエディタ、地図、リッチテキスト)や `contenteditable` のように、**ランタイム以外が DOM の構造を作る部分**は、島に置く。

```tsx
import { Island } from "poetic";

const body = useRef(Island);

return {
  view: html(
    <div class="editor">
      <Island ref={body} class="body" contenteditable="true" role="textbox" aria-label="本文" />
    </div>
  ),
  connect: ({ use, signal }) => {
    const el = use(body);                                   // 生の要素(IslandElement)
    el.setTrustedHTML(sanitize(use(props).body));             // HTML の書き込みは TrustedHTML だけ
    el.addEventListener("input", () => use(actions).edited(count(el)), { signal });
    use(save).addEventListener("click", () => use(props).commit(sanitizeText(el.innerHTML)), { signal });
  },
};
```

- `<Island />` は `<div data-island>` になる。中身は描かれず、空で始まる。
- **島の中はランタイムの外。**ランタイムは中を描かず、開発時の見張りも数えない。`use(body)` は取っ手ではなく生の要素を返し、中の要素は何をしてもよい(外のライブラリを `new Editor(el)` で作るなど)。島の外の要素は、これまでどおり書いてはいけない。
- 島に書けるのは `ref`(必須)と、束縛でない属性(`class`、`contenteditable`、`aria-*` など)だけ。束縛、イベント、`focus`、子要素は書けない(型エラーか描画エラー)。島そのものの属性も外のライブラリが書きうるからである。イベントは `connect` で `el.addEventListener` する。
- **境界の約束**:中から外へは、イベントを受けて**結果だけ**をアクションで状態に入れる(文字数、書式、確定した中身)。入力中の中身は島が持つ(フォームの値と同じ)。外から中へは、`connect` で `get` と `subscribe` を読んでライブラリに渡す。
- 島はスタンザや一覧の行の根にはできない(要素で包む)。**条件で出し入れする要素(`<div present={x}>…</div>`)の中にも置けない**(置き直したときに `connect` が動き直さず、空のままになる)。出し入れするときは、島を持つスタンザを条件で置く(`<Editor present={open} />`)。外すと `signal` が切れるので、そこでライブラリを破棄する。
- 一覧の行の中の島は `use(rows).ref(key, body)` で引く(生の要素)。
- スタンザの `style` は島の中にも効く(`.body p { … }`)。外のライブラリが持つ大域の CSS は、フォリオか静的な CSS に置く。
- **島への HTML の書き込みは `setTrustedHTML(html: TrustedHTML)` だけ。**`use(body)` の型(`IslandElement`)では、`innerHTML` と `outerHTML` は読み取り専用で、`insertAdjacentHTML` と `setHTMLUnsafe` は持たない。文字列は `TrustedHTML` に代入できないので、書き込みは型エラーになる。読む(保存のときに `el.innerHTML` を読む)のはそのまま書ける。`outerHTML` の書き込みは島自体を置き換えて `connect` の前提を壊すので、代わりの API は設けない。
- 保存した HTML などの文字列を島に入れるときは、スクリプトになりうるものを外し、その結果をポリシー(`trustedTypes.createPolicy`)で `TrustedHTML` にして渡す。どの書式を許すかはポリシーが決める(`examples/rich-text`)。
- 型で止められるのは `IslandElement` を通した書き込みだけ。`document.querySelector` などで取った生の DOM には効かない。実行時にも止めるには、配信側で CSP の `require-trusted-types-for 'script'` を付ける(文字列を受け入れるデフォルトポリシーは置かない)。サニタイザーが `DOMParser` に渡す文字列も対象になるので、`examples/rich-text` では内部ポリシー `rich-text-parse` を通している。
- HTML の文字列を表示するだけでも島を使う(束縛はテキストしか書けない)。

- **単発のクリックやキーは `connect` ではなく、アクションと `onClick` で書く。**依存(`props`)で受け取った関数も `onClick={props.x}` と書ける。DOM の値を読む操作は、その要素を持つスタンザの `connect` のリスナーで書く。
- 起動時は、すでに置かれた子を起動し、自分の最初の描画を終えてから `connect` を呼ぶ。一覧や条件で追加された子は、配置されたときに起動する。

### 依存:`props` と置き場所の属性

```tsx
import { stanza, html, type Props } from "poetic";

export const Header = stanza((_, props: Props<{ title: string; close: () => void }>) => ({
  view: html(<header><h2>{props.bind.title}</h2><button onClick={props.close}>閉じる</button></header>),
}));
```

親は、子を置くところで属性として渡す。属性の型は、子の `Props<…>` の型引数から決まる。

```tsx
<Header title={state.bind.title} close={actions.close} />
<AppearancePanel settings={state} setMode={actions.setMode} />
{rows.map(row => <ShortcutRow id={row.bind.id} label={row.bind.label} combo={row.bind.combo} setCombo={actions.setCombo} />)}
```

| 子の型 | 渡すもの | 子が受け取るもの |
|---|---|---|
| 関数 | 自分のアクション(`actions.x`、`actions.x.with(row.bind.id)`)、または自分が受け取った関数(`props.x`。子にそのまま渡す) | その関数を呼ぶ関数 |
| `StateView<S>` | 自分の状態(`state`) | 読むだけの状態(`get`、`subscribe`) |
| 文字列、数、真偽値、`null` | その値、または自分の束縛(`title={row.bind.title}`、`fontSize={state.bind.fontSize}`、`props.bind.x`) | その値。束縛なら、値が変わったときに子も描き直す |
| オブジェクト | 自分の束縛(`item={row.value}`、`doc={row.bind.doc}`、`doc={cur.bind.doc}`、`doc={props.bind.doc}`) | そのオブジェクト。子は `props.bind.doc.bind.title` と欄を束縛する |

- 渡せるのはこの 4 種類。依存は描くときに `data-stanza-needs` に書き出され、ランタイムがそこから組み立てる(クロージャは渡せない)。
- 他のスタンザが持つハンドルは渡せない(描画エラー)。
- 定義関数が第 2 引数で `props` を受け取る場合は、置き場所に属性が要る。受け取り口のないスタンザに依存の属性を渡すと描画エラーになる。
- **受け取った値をマークアップで束縛する(props)**:`<span>{props.bind.title}</span>`、`<img src={props.bind.src} />`、オブジェクトなら欄まで下りて `{props.bind.doc.bind.title}`(途中が `null` なら空)。`connect` では `use(props).title` で今の値を読める(読むたびに親の値を引く)。
- 受け取った値から計算するときは `useDerive(props, d => ({ … }))`。変わったことを `connect` で知るには、その派生の値を `use(view).subscribe(…)` する。
- 条件(`<X present={x} />`)を付けても、型から `null` は外れない。親の束縛が `Doc | null` なら、子も `doc: Doc | null` と受け取る。

### 描き直しの差分

親が描き直したとき、子(一覧の行のスタンザと、束縛を受け取った子)は**入力が変わったときだけ**描き直す。束縛で受け取った各値を `Object.is` で比べる。

- **モデルは、変えていないオブジェクトをそのまま返す。**変えた項目だけ `{ ...doc, title }` と作り直す。すべてを作り直すと(`docs.map(d => ({ ...d }))`)、すべての子が描き直される(型でもビルドでも止まらない)。
- `row.bind.x` を渡した場合、項目を作り直しても欄の値が同じなら描き直さない。`row.value` を渡した場合は項目全体の参照を比べる。
- 開発時は `window.__stanza.renders` にスタンザごとの描き直しの回数が出る。

### 子要素:children と `Slot`

置かれた側に `<Slot />` があれば、置く側は子要素(children)を渡せる。中身を知らない枠(開閉する枠、カード、ダイアログの枠)を、中身を変えて使い回すためのもの。

```tsx
import { stanza, html, Slot, css, type Props } from "poetic";

// 枠:中身を知らない
export const Collapsible = stanza(({ useState }, props: Props<{ title: string }>) => {
  const [state, actions] = useState({ open: true }, { toggle: st => ({ open: !st.open }) });
  return {
    view: html(
      <section data-open={state.bind.open}>
        <button type="button" onClick={actions.toggle}>{props.bind.title}</button>
        <Slot class="body" />
      </section>
    ),
    style: css`:scope[data-open="false"] .body { display: none; }`,
  };
});

// 置く側:中身を書く
view: html(
  <div>
    <Collapsible title="カウンター">
      <p>回数:<b>{state.bind.count}</b></p>
      <button type="button" onClick={actions.inc}>+1</button>
      <Counter value={state.bind.count} reset={actions.reset} />
    </Collapsible>
  </div>
),
```

- **中身の持ち主は書いた側(置いた側)。**DOM の上では枠の中に入るが、中の束縛・イベント・一覧・ref・置いたスタンザは、すべて書いた側のもの。上の `state`、`actions`、`<Counter>` の依存は、置いた側のものである。React で children が書いた側の値を閉じ込めるのと同じ。
- 枠は中身に何も渡さないし、中身から何も受け取らない。枠が中身に値を渡したくなったら、それは children ではなく依存(`props`)で受け取る子にする。
- `<Slot />` は `<div data-slot data-slot-owner="置いた側の ID">` になる。書けるのは `class` だけ。中身の並べ方(`display: grid`、`gap`)は、枠がこの要素に書く。
- `<Slot />` は 1 つのスタンザに 1 つだけ。**条件で出し入れする要素と一覧の行の中には置けない**(出し入れは、置いた側が中身に条件を書くか、枠を条件で置く)。置いたスタンザの children の中にも書けない(差し込み口を先へ渡せない)。どれも描画エラー。
- `<Slot />` のないスタンザに子要素を渡すと描画エラー。`<Slot />` があって子要素を渡さなければ、空の差し込み口になる。
- children を渡したスタンザも条件つきで置ける(`<Card present={x}>…</Card>`)。外すと、中身に置いたスタンザも止まる。
- 一覧の行のスタンザ(`rows.map(() => <X>…</X>)`)には子要素を渡せない。
- 枠の中に枠を入れ子にしてよい。中身はどの深さでも書いた側のもの。

### 一覧の行にある要素を操作する

`rows.map` の中で付けた要素 ref は、一覧のキーと組にして引く。たとえば分割エディタでは、ペインとツールバーを同じスタンザに置き、クリック時に選択中の行の入力欄を引く。

```tsx
const field = useRef("textarea");
// panes.map(row => <section><textarea ref={field} /></section>) で配置する

connect: ({ use, signal }) => {
  const current = use(state);
  const rows = use(panes);
  use(button).addEventListener("click", () => {
    rows.ref(current.get().focused, field)?.focus();
  }, { signal });
},
```

### 兄弟で状態を共有する

- **分けなくてよいなら、1 つのスタンザにする。**同じ状態から描く部分(エディタ、パネル、ステータスバー)は、使い回さないなら 1 つのスタンザに置くのがいちばん短い。
- 分けるときは、状態を共通の親(フォリオでもよい)に置き、`settings={state}` と `setMode={actions.setMode}` で子に渡す。
- 子が表示に使う値は、状態ごとではなく値の束縛で渡す(`fontSize={state.bind.fontSize}`、子は `props.bind.fontSize`)。状態ごと渡す(`settings={state}`)のは、子が `connect` で `get()` や `subscribe` を使うときだけ。
- **文書全体の値は、フォリオのストアで配る**(9 章の「ストア」)。使うスタンザが `useStore` で読み、間のスタンザは何も中継しない。部分木ごとに値を変える仕組み(Context)はない。
- 局所的な受け渡し(一覧 → 行、パネル → 中身)は、置き場所の依存で渡す。間にあるスタンザは、受け取った依存をそのまま先へ渡せる(`<DocRow select={props.select} />`)。一覧も受け取った値から作れる(`useEach(props, d => d.rows, r => r.id)`)。
- 中継が長くなるなら、間のスタンザを枠(children)にできないかを考える。children の中身は書いた側のものなので、枠は何も中継しなくてよい。

---

### 子の寿命と条件付きの配置

| 書き方 | DOM | 振る舞い(`connect`) | 状態 |
|---|---|---|---|
| `<X />` | いつもある | 親と同じ寿命 | 保つ |
| `<X present={view.bind.flag} />` | 条件が true の間だけ | 条件が true の間だけ | 外すと捨てる。置き直すと初期状態から |
| `rows.map(() => <X />)` | 行の数だけ | 行ごとのインスタンス | 行ごと |

- 条件が false になると DOM を外し、子孫の `connect` に渡した `signal` も中断する。あとで表示を戻したときに要る値は、置く側の状態に持ち、属性で渡す。
- DOM を保ったまま表示を切り替えるときは `hidden` や CSS を使う。
- **一覧の行に置くスタンザ**も、置き場所の属性で `props` を受け取る。表示などに必要な欄は `rows.map(row => <Row title={row.bind.title} />)`、項目全体が要る場合は `rows.map(row => <TreeNode item={row.value} />)` と書く。属性の型は TypeScript で確認できる。
  - 行ごとの一時的な状態(記録中かどうかなど)は、そのスタンザの `useState` に持ち、自分の根の要素の `data-*` に束縛する。他から見たければ CSS の `:has()` で読む。チャネルは使わない(チャネルは `:root` に 1 つしか書けない)。
  - 操作に行のキーが要るなら、`id={row.bind.id}` と渡し、子で `props.pick.with(props.bind.id)` と書く。置く側で `pick={actions.pick.with(row.bind.id)}` と引数を束縛してもよい。

## 9. フォリオ

文書は静的な `index.html` のまま。Poetic の入口はフォリオ(文書に 1 つのシングルトン)だけで、スタンザは必ずフォリオに属する。フォリオは、根の直下と、`createRoot` の戻り値の `mount()` で渡した要素の中にスタンザを足す。それ以外の DOM は Poetic の管理の外で、静的な HTML と既存のコードが自由に書いてよい。

部分導入も全体導入も、手順は同じ:フォリオを定義し、`createRoot` で起動し、要るところに `mount` で置く。違うのは `view` を書くかどうかだけ。

```ts
// 部分導入:置き場所が散っていて、状態は既存のコードが持つ
export const Editor = folio(() => ({
  stores: [editorStore.from(app.editorLive, { open: id => app.open(id), save: () => app.save() })],
  channels: [theme.from(app.themeLive, t => ({ mode: t.mode }))],
}));
const editor = createRoot(Editor);
editor.mount(Toolbar, document.querySelector("#toolbar")!);
editor.mount(Outline, paneEl);

// 全体導入:view で <body> を引き継ぐ。離れた場所や後からできる要素には、同じく mount で置く
const app = createRoot(App, document.body);
app.mount(NoteList, document.querySelector("#notes")!);
```

| | 部分導入 | 全体導入 |
|---|---|---|
| `view` | 書かない | 根は `<body>` か `<html>` 1 つ |
| 起動 | `createRoot(App)` | `createRoot(App, document.body)` |
| スタンザを置くところ | `mount` だけ | 根の直下と `mount` |
| `style` | 書けない(効かせる根がない) | 根を `:scope` で指す |
| `stores`、`channels`、`connect`、状態 | 書ける | 書ける |

部分導入から全体導入へは、`view` を足して `createRoot` に根を渡すだけ。`useStore` する側も、`mount` で置いた側も変わらない。

### フォリオを定義する:`folio`

- **フォリオ(folio:写本や詩集の 1 葉)は、文書に 1 つのルートスタンザ。**既存の紙面(`<body>`)を引き継ぎ、そこにスタンザを書き足す。
- **フォリオは `folio(定義関数)` で定義する。**欄と道具はスタンザと同じで、`channels` と `stores` を加えられる。props は受け取らない。
- **`stanza(…)` と型で分かれる。**`folio(…)` の戻り値(`FolioComponent`)は `createRoot` だけが受け取り、JSX に置くと型エラー。`stanza(…)` の根を `<html>` / `<body>` にすると例外、`channels` / `stores` を書くと型エラー。フォリオは `mount` で置けない(`createRoot` に渡す)。
- **`channels` は常に `<html>` に書く**(根が `<body>` でも、`view` がなくても)。外の値(`LiveValue`)からも書ける(7 章)。

### 起動と停止:`createRoot`

- **`createRoot(App, 根?)` で起動する。**文書に 1 回だけ(2 回目は例外)。`view` があれば根の要素を渡し、`view` がなければ渡さない。合わなければ例外。根は `view` の根と同じタグ(`<body>` なら `document.body`、`<html>` なら `document.documentElement`)。
- **戻り値は `{ element, mount, stop }`。**`element` は根(`view` がなければ `null`)。
- **`stop()` で、フォリオに属するものをまとめて外す。**根の直下に足したもの、`mount` で置いたもの、`<html>` に書いたチャネルの値、外の値の購読。止めた後は、もう一度 `createRoot` できる。止めたフォリオの `mount` は例外。
- **ストアの提供が終わるのも、フォリオの `stop()` のときだけ。**ストアだけを先に終える手段はない。

### 根を引き継ぐ:`view`(全体導入)

```html
<!-- index.html -->
<body>
  <header>…手で書いた見出し…</header>
  <main><div id="notes"></div></main>
  <script type="module">
    import { createRoot } from "poetic";
    import { App } from "./app.tsx";
    import { Notes } from "./notes.tsx";
    const app = createRoot(App, document.body);
    app.mount(Notes, document.querySelector("#notes"));   // 離れた場所は mount で置く
  </script>
</body>
```

```tsx
// app.tsx
import { folio, html, css } from "poetic";
import { Sidebar } from "./sidebar.tsx";
import { sidebar } from "./sidebar.channel.ts";   // createChannel("sidebar", { open: bool({ default: true }) })

export const App = folio(({ useState }) => {
  const [state, actions] = useState({ open: true }, { toggle: st => ({ open: !st.open }) });
  return {
    view: html(
      <body>
        <Sidebar open={state.bind.open} toggle={actions.toggle} />   {/* <body> の末尾に足す */}
      </body>
    ),
    style: css`:scope { margin: 0; }`,
    channels: [sidebar.from(state, st => ({ open: st.open }))],
  };
});
```

- **`view` の根は `<html>` か `<body>` 1 つ**で、それ以外は例外。根の要素は作らずに、`createRoot` に渡した要素そのものを引き継ぐ。根に属性は書けない(描画エラー)。`<html>` と `<body>` は、フォリオの根の位置にだけ書ける。
- **根の直下に書いた子(要素やスタンザ)は、根の末尾に足す。**
- 根の直下に置いたスタンザには、フォリオの状態と操作を props で渡せる。
- **離れた場所(根の中の既存の要素)には、戻り値の `mount` で置く**(下の「置く:`mount`」)。`mount` で置いたスタンザに、フォリオの `useState` を束縛で渡す手段はない。共有する状態と操作はストアにして、`useStore` で読む。
- **管理するのは、根の直下に足した中身(と `mount` で置いたスタンザ)だけ。**根の中のほかの DOM は読みも書きもせず、開発中の見張りも見ない。`<head>` や、振る舞いのない見出し・説明文は `index.html` に手で書く。
- **フォリオの `style` は根を `:scope` で指す。**`@scope` の根は `<body>`(または `<html>`)なので、足した中身の外の静的な要素にも効く(子のスタンザの中には効かない)。根が `<body>` なら `body { … }` は描画エラーで、`:scope { … }` と書く。`@keyframes` などの大域の名前は直書きしてよい。
- `channels` の値は、`stop()` したとき(と、起動に失敗したとき)に外す。フォリオが書いた名前の属性と CSS 変数を外し(同じ名前の属性がもとからあっても、上書き前の値には戻さない)、ほかの属性は残す。

### 置く:`mount`

既存の命令的なコードが持つ要素や、後からできる要素には、`createRoot` の戻り値の `mount` でスタンザを置く。全体を書き直さずに、少しずつ入れるための入口でもある。

```ts
import { createRoot } from "poetic";
import { Editor } from "./app.tsx";              // view のないフォリオ(stores と channels だけ)
import { Outline } from "./outline.tsx";

const app = createRoot(Editor);
const outline = app.mount(Outline, document.getElementById("outline")!, {
  props: {
    headings: headingStore,          // get と subscribe を持つ値(変わったら描き直す)
    jump: (id: string) => editor.jump(id),
    label: "目次",                    // 定数
  },
});
outline.stop();                      // 止めて DOM から外す
```

- **置いたスタンザはフォリオに属し、フォリオのストアを読む。**フォリオの `stop()` で一緒に止まる。
- **置き先は、どのスタンザも描いていない要素か、島(`Island`)の中だけ。**静的な HTML、既存のコードの要素、フォリオの根(末尾に足す)。スタンザが描いた要素(根を含む)の中に置くと例外。
- テンプレートと CSS は定義ごとに 1 回だけ作り、`mount` のたびに複製する。同じスタンザを何か所にも置ける。
- テンプレートは `view` の木から `createElement` / `createElementNS` で直接作る(HTML の文字列を経ない)。文字列を解析しないので、Trusted Types のポリシーは要らない。CSP の `require-trusted-types-for 'script'` を付けても、ランタイムの描画は止まらない(止まるのは島への書き込みで、これは `setTrustedHTML` で渡す)。SVG と MathML の要素は名前空間付きで作る。
- `props` には、関数、定数、変わる値(`{ get(), subscribe(listener, { signal }) }`、`StateView` と同じ形)を渡す。変わる値が知らせたら、そのインスタンスを描き直す。型はスタンザの `Props<…>` から決まる。
- `element` は置いた側(既存のコード)のもの。スタンザはその中に根の要素を足すだけで、外は書かない。開発中の見張りも、スタンザの中だけを見る。
- `signal` を渡すと、中断したときに外す。`stop()` は何度呼んでもよい。

### ストア:`createStore` / `stores` / `useStore`

文書に 1 つの状態と操作(開いている文書、選択、設定)は、フォリオがストアとして提供し、どの深さのスタンザでも `useStore` で読む。props の中継が要らない。

```ts
// editor.store.ts — 契約。型と名前だけ(チャネルと同じ)
import { createStore } from "poetic";
export const editorStore = createStore<{ activeId: string | null; dirty: boolean }, { open(id: string): void; save(): void }>("editor");
```

```tsx
// app.tsx — 提供するのはフォリオ
export const App = folio(({ useState }) => {
  const [state, actions] = useState(model.initial, model.actions);
  return { view: html(<body><Workbench /></body>), stores: [editorStore.from(state, actions)] };
});

// status-bar.tsx — 何段下でも
export const StatusBar = stanza(({ useStore, useDerive }) => {
  const editor = useStore(editorStore);
  const view = useDerive(editor, st => ({ label: st.activeId ?? "(なし)" }));
  return { view: html(
    <footer>
      <span>{view.bind.label}</span>
      <button onClick={editor.actions.save} disabled={editor.bind.dirty.not()}>保存</button>
    </footer>
  ) };
});
```

- **契約は `createStore<状態, アクション>(名前)`。**アクションは引数を受け取って何も返さない関数の型で書く(interface でよい)。
- **提供はフォリオの `stores` 欄。**`store.from(state, actions)` の状態とアクションの型が契約と合わなければ型エラー。同じストアを 2 回書くと例外。`stanza(…)` に `stores` を書くと型エラー。
- **既存のコードが持つ状態も、フォリオから提供できる**(`useState` に移さなくてよい)。`store.from(外の値, アクションの関数)` と書く。外の値は `get` / `subscribe` を持つ値(`LiveValue`)、アクションは契約の名前ごとの関数。外の値が知らせたら、`useStore` したスタンザを描き直す。購読はフォリオの `stop()` で外れる(`subscribe` が返す解除関数も呼ぶ)。

  ```tsx
  export const App = folio(() => ({
    view: html(<body><Workbench /></body>),
    stores: [editorStore.from(app.editorLive, { open: id => app.open(id), save: () => app.save() })],
  }));
  ```
- **読むのは `useStore(store)`。**`editor.bind.x` は自分の状態と同じように束縛・条件・`.with(…)` の引数に使え、`useEach(editor, …)` / `useDerive(editor, …)` の元にできる。`editor.actions.x` は操作(`.with(…)` も可、子の props にも渡せる)。`connect` では `use(editor)` で `get()` / `subscribe()` / `actions`。
- **ストアが変わると、`useStore` したスタンザを描き直す。**値の変わらない束縛は DOM を書かない。一覧の行のように数の多いスタンザは `useStore` せず、一覧が `useStore` して行に props で渡す(行は差分で描き直される)。
- **提供は文書にストアごと 1 つ。**`createRoot` の時点で、フォリオから辿ったスタンザが `useStore` するストアをフォリオが提供していなければ例外。`mount` で置いたスタンザは、置いた時点で提供がなければ例外。
- **ストアの提供は、フォリオと一緒に終わる**(上の「起動と停止」)。

```ts
// 既存のコードが持つ一覧を、ストアとして提供する(フォリオの useState に移さなくてよい)
export const Legacy = folio(() => ({
  stores: [itemsStore.from({
    get: () => ({ items: legacy.get() }),
    subscribe: (listener, options) => legacy.subscribe(list => listener({ items: list }), options),
  }, { clear: () => legacy.set([]), pop: () => legacy.pop() })],
}));
const app = createRoot(Legacy);
app.mount(Toolbar, document.querySelector("#toolbar")!);   // Toolbar は useStore(itemsStore) で読む
```

---

## 10. 保存(PoC 1 の仮の方針)

localStorage への保存は、状態を持つスタンザの `connect` で行う。起動時に読んで検証してから `restore` のような操作で入れ、`subscribe` で確定した変更のたびに書く。ドラッグ中の値と保存する値が同じ状態にあるときは、保存する部分だけを `useDerive` で取り出して購読する。保存した値は外部からの入力として、model の関数で検証する。

---

## 11. 確かめ方

```bash
npx tsc            # 型エラーがないこと
npx vite build     # ビルドが通ること(静的な index.html を束ねる)
npm test           # ライブラリのテスト
```

- 開発サーバー(`npm run serve`)でページを操作し、コンソールに `[stanza] … 描き直し以外で DOM が変わりました` が出ないこと。数は `window.__stanza.violations` で見られる。

型エラーや描画エラー(定義を初めて描くとき、`createRoot` / `mount` で投げる例外)を、`as any`、`@ts-ignore`、`as unknown as` で黙らせてはいけない。取っ手に操作がないからといって、`unsafeElement` や `event.target` で書いてもいけない。規則に合う書き方に直す。
