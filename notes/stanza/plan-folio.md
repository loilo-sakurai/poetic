# 計画:フォリオを入口に一本化する

2026-12-08 時点の計画。手順 1〜4 と `<Attach>` の削除を実装した。決めた経緯は log.md(「入口をフォリオに一本化し、フォリオは文書に 1 つのままにする」)、開いている問いは open-questions.md。

## 目的

部分導入も全体導入も、同じ手順でできるようにする。

いまは入口が 3 つあり、導入の段階で使い分ける。

- `createRoot`:フォリオを文書に 1 つだけ起動する。
- 単独の `mount`:フォリオなしで置ける。
- `provideStore`:フォリオなしでストアを提供する。

## 決めたこと

1. **フォリオは必須。**スタンザは必ずフォリオに属する。単独の `mount` と `provideStore` はなくす。
2. **フォリオは文書に 1 つのまま。**独立したフォリオを 1 つのページに複数置く案(Q1 の (b))は取り下げた。入口の一本化に複数は要らない。使い道(下の「複数フォリオを入れるとき」)が出てから入れる。
3. **チャネルは今と同じく `<html>` に書く。**セレクタも `:root` のまま。
4. **`<Attach to>` をなくし、`handle.mount` に吸収する。**いったん保留にした(`mounts` 欄の案と比べた)が、`mount` で置いたスタンザへの状態はストアで渡せばよいとして、なくした(log.md「Attach を消して mount に寄せた」)。フォリオの `view` は根の直下(根の末尾に足す)だけ。離れた場所には `handle.mount` で置く(log.md「フォリオの view / style は残し、Attach をなくす」)。
5. **`handle.mount` で置けるのは、フォリオが管理していない DOM だけ。**静的な HTML か、島の中。フォリオが置いたノードの中(島を除く)に置こうとしたら例外にする。島の中への `mount`(リッチテキストのメンションなど)は今と同じく使える。

## 形

```ts
// 部分導入:置き場所が散っていて、状態は既存のコードが持つ
export const Editor = folio(() => ({
  stores: [editorStore.from(app.editorLive, { open: …, save: … })],   // 外の LiveValue も受ける(provideStore の代わり)
  channels: [layout.from(state, …)],
}));
const editor = createRoot(Editor);
editor.mount(Toolbar, document.querySelector("#toolbar")!);   // 後からでも、何か所でも
editor.mount(Outline, paneEl);
editor.stop();                                                // 置いたものをすべて止めて外す

// 全体導入:手順は同じ。view で <body> を引き継ぎ、離れた場所は mount で置く(<Attach> の代わり)
const app = createRoot(App, document.body);
app.mount(NoteList, document.querySelector("#notes")!);
```

- `createRoot(フォリオ, 根?)`
  - 根を渡すと、今と同じく `view` で引き継ぐ。
  - 渡さなければ、`view` を持たない「置き場所だけのフォリオ」になる。
  - 文書に 1 回だけ(今と同じ検査)。
- `handle.mount(スタンザ, 要素, options)`
  - 今の `mount` をフォリオの持ち物にしたもの。置いたスタンザはフォリオのストアとチャネルを読む。
  - `handle.stop()` で、置いたものもまとめて止まる(W31 はこれで閉じる)。
- `channel.from(LiveValue, map)` と `store.from(LiveValue, 関数のアクション)` は実装した(log.md「チャネルの from が外の値(LiveValue)を受け取るようにした」「ストアの from も外の値を受け取るようにした」)。
  - 外の `subscribe` は `adoptSubscribe` で包む。`use(store).subscribe` も同じ包みを通るので、判断 5 は閉じた。

## 変えるところ

- **ランタイムの状態はモジュールに 1 組のまま。**フォリオのインスタンスに移す作業は要らない。
- **`mount` をフォリオの持ち物にする。**置いたノードと購読をフォリオの後片付けにつなぐ。置き場所の検査(決めたこと 5)を足す。
- **ストアの解決。**`createRoot` の時点の「提供漏れ」の検査を、`mount` のときにも行う(後から置くスタンザが、フォリオの提供していないストアを読む場合)。
- **なくすもの。**単独の `mount`、`provideStore`、`<Attach>`(と `renderFolio` の置き先ごとの組み分け、to のセレクタの検査)。
- **書き直すもの。**RULES.md 9 章、README、examples、mount とストアのテスト。

## 進め方(案)

1. ~~`store.from(LiveValue)` を足す。~~(済)
2. ~~`createRoot(フォリオ, 根?)` と `handle.mount` を足し、置き場所の検査を入れる。~~(済。log.md「createRoot(フォリオ, 根?) と handle.mount を足した」)
3. ~~単独の `mount`、`provideStore` を外し(`<Attach>` は保留)、テストと examples(keyed-list ほか)を移す。~~(済。log.md「単独の mount と provideStore を外した」)
4. ~~RULES.md、README を書き直す。~~(済。log.md「RULES.md 9 章と README を、入口が 1 つの形に書き直した」)

費用:M。

## ここに吸収するもの

- 判断 5(W16 の範囲)、W31(フォリオの中の `mount` が `stop` で止まらない)。
- W17(置き先を消されても止まらない)は、`handle.mount` の後片付けを作るときに一緒に見る。案は開発時に知らせる。W32(提供の終わりで黙って消える)は閉じた(起きなくなった)。
- W33(止めたフォリオの片付け)は HMR のときに。

## 複数フォリオを入れるとき

使い道の候補:別々に作られた部品の同居、後から読み込む機能が自分のストアを持つ、同じ契約を別の中身で 2 つ持つ。入れるときは次の形にすると決めてある。

- **ストアはフォリオごと**(Vue の `app.provide` と同じ)。同じ契約を 2 つのフォリオが提供してよく、スタンザは自分のフォリオのものだけを読む。共有するときは外の `LiveValue` を両方の `stores` に渡す(Pinia を 2 つのアプリに `use` するのと同じ)。
- **チャネルは書き手を 1 つに。**同じチャネルを書くフォリオは文書に 1 つで、2 つ目は `createRoot` で例外。読むのはどのフォリオからでもよい(CSS のセレクタは書き手を区別できず、2 つが書くと「近いほうを優先」もできないため)。
- **入れ子にしない。**`mount` は管理外の DOM だけ(決めたこと 5 と同じ)。
- このとき、ランタイムの状態(根の要素、置いたノード、チャネルの記録)をフォリオのインスタンスに移す。どこが壊れるかは log.md「stop の約束を決め、複数フォリオを調べた」で調べてある。
