/// <reference types="vite/client" />

/**
 * 開発時か。DEV を読むのはここだけ(runtime.ts の見張りと描き直しの数え上げ)。
 * Vite では import.meta.env.DEV に静的に置き換わり、本番の束では false に畳まれて見張りのコードごと消える。
 * Vite を通さない実行(node --test)では import.meta.env がないので、globalThis.__POETIC_DEV__ が true のときだけ開発時にする
 * (この値はこのモジュールを読む前に決めておく。テストの基盤 src/testing/dom.ts が決める)。
 */
export const DEV: boolean = import.meta.env ? import.meta.env.DEV : (globalThis as { __POETIC_DEV__?: boolean }).__POETIC_DEV__ === true;
