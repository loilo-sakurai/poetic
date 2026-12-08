// 文書と、遅い入出力のまね(読み込み・保存・送信)。純粋な関数と、signal で止まる待ち。

export interface Doc { id: string; title: string }

export const docs: Doc[] = [
  { id: "a", title: "議事録" },
  { id: "b", title: "設計メモ" },
  { id: "c", title: "買い物リスト" },
  { id: "d", title: "読書ノート" },
];

export function bodyOf(id: string): string {
  const doc = docs.find(d => d.id === id);
  return doc ? `「${doc.title}」の本文(${new Date().toLocaleTimeString()} に読み込み)` : "";
}

/** ms だけ待つ。signal が中断されたら AbortError で止まる */
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}
