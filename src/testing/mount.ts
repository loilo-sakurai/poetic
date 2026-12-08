/**
 * テストの小道具:フォリオを書かずにスタンザを置く。
 *
 * ランタイムの入口はフォリオだけ(`createRoot(App, 根?)` と、その戻り値の `mount`)。スタンザ 1 つの振る舞いを確かめるテストのために、
 * ここの `mount` は、テストごとに view のないフォリオを 1 つ起動して、その `mount` で置く。
 * - `provide(store, state, actions)` は、そのフォリオの stores に足す(最初の `mount` より前に呼ぶ)。戻り値はフォリオを止める。
 *   ストアの提供はフォリオと一緒に終わるので、止めると、そのテストで置いたものはすべて止まる。
 * - ここの `createRoot` を使うと、その後の `mount` は、そのルートの `mount` で置く。`mount` や `provide` の後には呼べない
 *   (フォリオは文書に 1 つ)。
 * - どれも afterEach で止まる(testing/dom.ts の track)。
 *
 * testing/dom.ts を先に import してから使う(このファイルも先頭で import する)。
 */

import { track } from "./dom.ts";
import { afterEach } from "node:test";
import { createRoot as startRoot, folio, type FolioComponent, type LiveValue, type Mounted, type RootHandle, type StanzaComponent } from "../index.ts";
import type { MountArgs } from "../runtime.ts";
import type { StoreActions, StoreContract, StoreProvide } from "../define.ts";

/** いま動いているルート。implicit は mount が起動した、view のないフォリオ */
let current: { handle: RootHandle; implicit: boolean } | null = null;
/** 次に mount が起動するフォリオに足すストア */
let pending: StoreProvide[] = [];

afterEach(() => { current = null; pending = []; });

function remember(handle: RootHandle, implicit: boolean): RootHandle {
  const wrapped: RootHandle = {
    get element() { return handle.element; },
    mount: (stanza, element, ...options) => handle.mount(stanza, element, ...options),
    stop() {
      if (current?.handle === wrapped) current = null;
      handle.stop();
    },
  };
  current = { handle: wrapped, implicit };
  return wrapped;
}

/** createRoot と同じ。この後の mount は、このルートの mount で置く */
export function createRoot(App: FolioComponent, el?: Element): RootHandle {
  if (current?.implicit) throw new Error("テストの小道具:mount の後には createRoot できません(フォリオは文書に 1 つ)。createRoot を先に呼びます");
  if (pending.length) throw new Error("テストの小道具:provide の後には createRoot できません。フォリオの stores に書きます");
  return remember(startRoot(App, el), false);
}

/** スタンザを 1 つ置く。ルートがなければ、view のないフォリオを起動する(provide したストアを提供する) */
export function mount<N>(stanza: StanzaComponent<any, N>, element: Element, ...options: MountArgs<N>): Mounted {
  if (!current) {
    const stores = pending;
    pending = [];
    track(remember(startRoot(folio(() => ({ stores }))), true));
  }
  return current!.handle.mount(stanza, element, ...options);
}

/** 次に mount が起動するフォリオに、外の値のストアを足す。戻り値は、そのフォリオを止める(ストアの提供が終わる) */
export function provide<S extends object, A extends StoreActions<A>>(store: StoreContract<S, A>, state: LiveValue<S>, actions: A): () => void {
  if (current) throw new Error("テストの小道具:provide は最初の mount より前に呼びます(フォリオの stores は起動の時点で決まる)");
  pending.push(store.from(state, actions));
  return () => current?.handle.stop();
}
