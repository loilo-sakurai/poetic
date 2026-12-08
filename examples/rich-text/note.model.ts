// リッチテキストの欄の状態。本文の HTML は、確定(保存)したものだけを持つ。入力中の中身は島(contenteditable)が持つ。

export interface NoteState {
  /** 保存した本文(HTML) */
  body: string;
  /** 編集欄を置いているか */
  open: boolean;
}

export const initial: NoteState = {
  body: "<p>ここに書きます。<b>太字</b>や<i>斜体</i>、箇条書きが使えます。</p><ul><li>中身は島(contenteditable)が持つ</li><li>保存すると状態に入る</li></ul>",
  open: true,
};

export const actions = {
  commit: (st: NoteState, body: string): NoteState => (st.body === body ? st : { ...st, body }),
  toggle: (st: NoteState): NoteState => ({ ...st, open: !st.open }),
  /** 保存した値を入れる。外からの入力なので、文字列でなければ無視する */
  restore: (st: NoteState, saved: unknown): NoteState => (typeof saved === "string" && saved !== st.body ? { ...st, body: saved } : st),
};

/** 編集欄の状態。書式は選択範囲から、文字数は入力のたびに、島から読んだ結果だけを入れる */
export interface EditorState {
  bold: boolean;
  italic: boolean;
  list: boolean;
  chars: number;
  /** 保存していない変更があるか */
  dirty: boolean;
}

export const editorInitial: EditorState = { bold: false, italic: false, list: false, chars: 0, dirty: false };

export type Format = Pick<EditorState, "bold" | "italic" | "list">;

export const editorActions = {
  format: (st: EditorState, f: Format): EditorState =>
    st.bold === f.bold && st.italic === f.italic && st.list === f.list ? st : { ...st, ...f },
  edited: (st: EditorState, chars: number): EditorState => ({ ...st, chars, dirty: true }),
  /** 保存した、または保存した内容に戻した */
  clean: (st: EditorState, chars: number): EditorState => ({ ...st, chars, dirty: false }),
};

export const editorView = (st: EditorState) => ({
  status: `${st.chars} 文字・${st.dirty ? "未保存" : "保存済み"}`,
  clean: !st.dirty,
});
