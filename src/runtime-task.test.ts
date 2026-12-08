// useTask(非同期の操作)の振る舞い。非同期は deferred を自分で解決して制御し、実時間は待たない
import { captureErrors, click, deferred, flush, host, track } from "./testing/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { html, stanza, type Props } from "./index.ts";
import { mount } from "./testing/mount.ts";
import { jsx } from "./jsx-runtime.ts";

type Mode = "replace" | "queue" | "drop";
type Handle = { run(arg?: unknown): Promise<void>; get(): { pending: boolean; error: string | null }; subscribe(fn: (v: { pending: boolean; error: string | null }) => void, o?: { signal?: AbortSignal }): void };
type Call = { arg: unknown; signal: AbortSignal; gate: ReturnType<typeof deferred<string>> };

/**
 * タスクを 1 つ持つスタンザ。fn は呼ばれるたびに calls に記録され、gate を解決するまで終わらない。
 * log は done / fail が受け取った値。表示は pending / error / 結果。connect で use(task) した実体は live に入る。
 */
function make(mode?: Mode) {
  const calls: Call[] = [];
  const log: string[] = [];
  const live: { task?: Handle } = {};
  const S = stanza(({ useState, useTask }) => {
    const [state, actions] = useState(
      { result: "" },
      { done: (st, v: string) => { log.push(`done:${v}`); return { ...st, result: v }; }, fail: (st, m: string) => { log.push(`fail:${m}`); return st; } },
    );
    const task = useTask(async (arg: { v: string }, { signal }) => {
      const gate = deferred<string>();
      calls.push({ arg, signal, gate });
      return gate.promise;
    }, { mode, done: actions.done, fail: actions.fail });
    return {
      view: html(jsx("div", { children: [
        jsx("button", { id: "run", onClick: task.run.with({ v: "x" }), children: "run" }),
        jsx("button", { id: "bare", onClick: task.run, children: "bare" }),
        jsx("output", { id: "pending", children: task.bind.pending }),
        jsx("output", { id: "error", children: task.bind.error }),
        jsx("output", { id: "result", children: state.bind.result }),
      ] })),
      connect({ use }) { live.task = use(task); },
    };
  });
  const place = host();
  const m = track(mount(S, place));
  const text = (id: string) => place.querySelector(`#${id}`)!.textContent;
  return { calls, log, live, place, m, text, run: () => live.task!.run("a") };
}

test("run は fn を引数と { signal } で呼ぶ", async () => {
  const t = make();
  const p = t.live.task!.run("hello");
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0]!.arg, "hello");
  assert.ok(t.calls[0]!.signal instanceof AbortSignal);
  assert.equal(t.calls[0]!.signal.aborted, false);
  t.calls[0]!.gate.resolve("ok");
  await p;
});

test("pending は実行中だけ true で、束縛に反映される", async () => {
  const t = make();
  assert.equal(t.text("pending"), "false");
  assert.equal(t.live.task!.get().pending, false);
  const p = t.run();
  assert.equal(t.text("pending"), "true");
  assert.equal(t.live.task!.get().pending, true);
  t.calls[0]!.gate.resolve("ok");
  await p;
  assert.equal(t.text("pending"), "false");
  assert.equal(t.live.task!.get().pending, false);
});

test("成功すると done のアクションが結果で呼ばれ、状態に入り、error は null のまま", async () => {
  const t = make();
  const p = t.run();
  assert.equal(t.text("result"), "");
  t.calls[0]!.gate.resolve("R1");
  await p;
  assert.deepEqual(t.log, ["done:R1"]);
  assert.equal(t.text("result"), "R1");
  assert.equal(t.live.task!.get().error, null);
});

test("失敗すると error にメッセージが入り、fail が呼ばれ、done は呼ばれない", async () => {
  const t = make();
  const p = t.run();
  t.calls[0]!.gate.reject(new Error("boom"));
  await p;
  assert.deepEqual(t.log, ["fail:boom"]);
  assert.equal(t.live.task!.get().error, "boom");
  assert.equal(t.text("error"), "boom");
  assert.equal(t.live.task!.get().pending, false);
});

test("Error でない値で拒否されたときは、文字列にしたものが error になる", async () => {
  const t = make();
  const p = t.run();
  t.calls[0]!.gate.reject("plain");
  await p;
  assert.equal(t.live.task!.get().error, "plain");
  assert.deepEqual(t.log, ["fail:plain"]);
});

test("次の実行が成功すると error は null に戻る", async () => {
  const t = make();
  let p = t.run();
  t.calls[0]!.gate.reject(new Error("boom"));
  await p;
  assert.equal(t.text("error"), "boom");
  p = t.run();
  // 実行中は前の失敗が残る(成功か失敗が決まるまで消さない)
  assert.equal(t.live.task!.get().error, "boom");
  t.calls[1]!.gate.resolve("ok");
  await p;
  assert.equal(t.live.task!.get().error, null);
  assert.equal(t.text("error"), "");
});

test("fn が同期的に throw しても、失敗として扱われ run は解決する", async () => {
  const log: string[] = [];
  let h: Handle | undefined;
  const S = stanza(({ useState, useTask }) => {
    const [, actions] = useState({ n: 0 }, { failed: (st, m: string) => { log.push(m); return st; } });
    const task = useTask((): Promise<void> => { throw new Error("sync"); }, { fail: actions.failed });
    return { view: html(jsx("p", {})), connect({ use }) { h = use(task); } };
  });
  track(mount(S, host()));
  await h!.run();
  assert.deepEqual(log, ["sync"]);
  assert.equal(h!.get().error, "sync");
});

test("done も fail も省略できる(結果は捨てられ、状態だけ動く)", async () => {
  let live: Handle | undefined;
  const gate = deferred<number>();
  const S = stanza(({ useTask }) => {
    const task = useTask(async () => gate.promise);
    return { view: html(jsx("p", {})), connect({ use }) { live = use(task); } };
  });
  track(mount(S, host()));
  const p = live!.run();
  assert.equal(live!.get().pending, true);
  gate.resolve(1);
  await p;
  assert.deepEqual(live!.get(), { pending: false, error: null });
});

test("既定の mode は replace(前の実行の signal が中断される)", async () => {
  const t = make();
  const p1 = t.run();
  const p2 = t.run();
  assert.equal(t.calls[0]!.signal.aborted, true);
  assert.equal(t.calls[1]!.signal.aborted, false);
  t.calls[0]!.gate.resolve("a");
  t.calls[1]!.gate.resolve("b");
  await Promise.all([p1, p2]);
});

test("replace:前の実行の結果は、後から終わっても捨てられ、新しい結果だけが反映される", async () => {
  const t = make("replace");
  const p1 = t.run();
  const p2 = t.run();
  t.calls[1]!.gate.resolve("new");
  await p2;
  t.calls[0]!.gate.resolve("old");
  await p1;
  assert.deepEqual(t.log, ["done:new"]);
  assert.equal(t.text("result"), "new");
  // 古い実行が最後に終わっても、pending は false に戻る(true のまま固着しない)
  assert.equal(t.live.task!.get().pending, false);
  assert.equal(t.text("pending"), "false");
});

test("replace:前の実行が先に終わっても(中断済みなので)捨てられ、pending は新しい実行が終わるまで true", async () => {
  const t = make("replace");
  const p1 = t.run();
  const p2 = t.run();
  t.calls[0]!.gate.resolve("old");
  await p1;
  assert.deepEqual(t.log, []);
  assert.equal(t.live.task!.get().pending, true);
  t.calls[1]!.gate.resolve("new");
  await p2;
  assert.deepEqual(t.log, ["done:new"]);
  assert.equal(t.live.task!.get().pending, false);
});

test("replace:中断された前の実行の失敗は、error にも fail にも反映されない", async () => {
  const t = make("replace");
  const p1 = t.run();
  const p2 = t.run();
  t.calls[0]!.gate.reject(new Error("aborted"));
  await p1;
  assert.equal(t.live.task!.get().error, null);
  assert.deepEqual(t.log, []);
  t.calls[1]!.gate.resolve("ok");
  await p2;
});

test("queue:前の実行が終わるまで次の fn は始まらず、順に実行される", async () => {
  const t = make("queue");
  const p1 = t.live.task!.run("1");
  const p2 = t.live.task!.run("2");
  await flush();
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0]!.arg, "1");
  assert.equal(t.live.task!.get().pending, true);
  t.calls[0]!.gate.resolve("r1");
  await p1;
  await flush();
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1]!.arg, "2");
  assert.equal(t.calls[0]!.signal.aborted, false);
  // 1 つ目が終わっても、待ちがある間は pending のまま
  assert.equal(t.live.task!.get().pending, true);
  t.calls[1]!.gate.resolve("r2");
  await p2;
  assert.deepEqual(t.log, ["done:r1", "done:r2"]);
  assert.equal(t.live.task!.get().pending, false);
});

test("queue:前の実行が失敗しても、次の実行は始まる", async () => {
  const t = make("queue");
  const p1 = t.live.task!.run("1");
  const p2 = t.live.task!.run("2");
  await flush();
  t.calls[0]!.gate.reject(new Error("e1"));
  await p1;
  await flush();
  assert.equal(t.calls.length, 2);
  t.calls[1]!.gate.resolve("r2");
  await p2;
  assert.deepEqual(t.log, ["fail:e1", "done:r2"]);
  assert.equal(t.live.task!.get().error, null);
});

test("drop:実行中の呼び出しは捨てられ(fn は呼ばれず、Promise は解決する)、終われば再び実行できる", async () => {
  const t = make("drop");
  const p1 = t.live.task!.run("1");
  await t.live.task!.run("2");
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0]!.signal.aborted, false);
  t.calls[0]!.gate.resolve("r1");
  await p1;
  assert.deepEqual(t.log, ["done:r1"]);
  const p3 = t.live.task!.run("3");
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1]!.arg, "3");
  t.calls[1]!.gate.resolve("r3");
  await p3;
  assert.deepEqual(t.log, ["done:r1", "done:r3"]);
});

test("スタンザを止めると signal が中断され、後から終わった結果は反映されない", async () => {
  const t = make();
  const p = t.run();
  const { signal } = t.calls[0]!;
  assert.equal(signal.aborted, false);
  t.m.stop();
  assert.equal(signal.aborted, true);
  t.calls[0]!.gate.resolve("late");
  await p;
  assert.deepEqual(t.log, []);
  assert.equal(t.live.task!.get().error, null);
});

test("スタンザを止めた後の失敗は fail を呼ばない", async () => {
  const t = make();
  const p = t.run();
  t.m.stop();
  t.calls[0]!.gate.reject(new Error("late"));
  await p;
  assert.deepEqual(t.log, []);
});

test("止めた後の run は fn を呼ばず、解決する", async () => {
  const t = make();
  t.m.stop();
  await t.run();
  assert.equal(t.calls.length, 0);
});

test("queue:止めた後は、待っていた実行の結果も失敗も反映されない", async () => {
  const t = make("queue");
  const p1 = t.live.task!.run("1");
  const p2 = t.live.task!.run("2");
  await flush();
  t.m.stop();
  assert.equal(t.calls[0]!.signal.aborted, true);
  t.calls[0]!.gate.resolve("r1");
  await flush();
  // 2 つ目が始まっていれば終わらせる(始まるかどうかは次の todo)
  t.calls[1]?.gate.resolve("r2");
  await Promise.all([p1, p2]);
  assert.deepEqual(t.log, []);
  assert.ok(t.calls.every(c => c.signal.aborted));
});

test("queue:止めた後は、待っていた実行の fn は呼ばれない", async () => {
  const t = make("queue");
  const p1 = t.live.task!.run("1");
  const p2 = t.live.task!.run("2");
  await flush();
  t.m.stop();
  t.calls[0]!.gate.resolve("r1");
  await flush();
  assert.equal(t.calls.length, 1);
  t.calls[1]?.gate.resolve("r2");
  await Promise.all([p1, p2]);
});

test("onClick={task.run.with({ … })} で、値を引数に実行される", async () => {
  const t = make();
  click(t.place.querySelector("#run")!);
  assert.equal(t.calls.length, 1);
  assert.deepEqual(t.calls[0]!.arg, { v: "x" });
  assert.equal(t.text("pending"), "true");
  t.calls[0]!.gate.resolve("clicked");
  await flush();
  assert.equal(t.text("result"), "clicked");
  assert.equal(t.text("pending"), "false");
});

test("onClick={task.run}(.with なし)で実行できる", async () => {
  const t = make();
  click(t.place.querySelector("#bare")!);
  assert.equal(t.calls.length, 1);
  t.calls[0]!.gate.resolve("ok");
  await flush();
  assert.equal(t.text("result"), "ok");
});

test("task.run.with に束縛でも欄のオブジェクトでもない値を渡すと例外", () => {
  assert.throws(() => mount(stanza(({ useTask }) => {
    const t = useTask(async (_: string) => 1);
    return { view: html(jsx("button", { onClick: t.run.with("x" as never) })) };
  }), host()), /with には束縛か、欄ごとの値のオブジェクト/);
});

test("束縛の値(state.bind)を .with で引数に渡せ、押した時点の値で実行される", async () => {
  const seen: unknown[] = [];
  const S = stanza(({ useState, useTask }) => {
    const [state, actions] = useState({ id: "a" }, { setId: (_st, { id }: { id: string }) => ({ id }) });
    const load = useTask(async (id: string) => { seen.push(id); return id; });
    return {
      view: html(jsx("div", { children: [
        jsx("button", { id: "go", onClick: load.run.with(state.bind.id), children: "go" }),
        jsx("button", { id: "set", onClick: actions.setId.with({ id: "b" }), children: "set" }),
      ] })),
    };
  });
  const place = host();
  track(mount(S, place));
  click(place.querySelector("#go")!);
  click(place.querySelector("#set")!);
  click(place.querySelector("#go")!);
  await flush();
  assert.deepEqual(seen, ["a", "b"]);
});

test("実行中(pending が true の間)も、前の結果は消えずに残る", async () => {
  const t = make();
  let p = t.run();
  t.calls[0]!.gate.resolve("v1");
  await p;
  p = t.run();
  assert.equal(t.text("pending"), "true");
  assert.equal(t.text("result"), "v1");
  t.calls[1]!.gate.resolve("v2");
  await p;
  assert.equal(t.text("result"), "v2");
});

test("subscribe は signal で解除できる", async () => {
  const seen: string[] = [];
  let live: Handle | undefined;
  const gate = deferred<void>();
  const S = stanza(({ useTask }) => {
    const task = useTask(async () => gate.promise);
    return { view: html(jsx("p", {})), connect({ use }) { live = use(task); } };
  });
  track(mount(S, host()));
  const ac = new AbortController();
  live!.subscribe(v => seen.push(`p:${v.pending}`), { signal: ac.signal });
  const p = live!.run();
  gate.resolve();
  await p;
  assert.deepEqual(seen, ["p:true", "p:false"]);
  ac.abort();
  // 解除後は通知されない(同じ gate は解決済みなので、実行は即座に終わる)
  await live!.run();
  assert.deepEqual(seen, ["p:true", "p:false"]);
});

test("done の結果が undefined(戻り値なし)でも、done は呼ばれる", async () => {
  const calls: unknown[] = [];
  let live: Handle | undefined;
  const S = stanza(({ useState, useTask }) => {
    const [, actions] = useState({ n: 0 }, { finished: (st, v: unknown) => { calls.push(v); return st; } });
    const task = useTask(async () => {}, { done: actions.finished });
    return { view: html(jsx("p", {})), connect({ use }) { live = use(task); } };
  });
  track(mount(S, host()));
  await live!.run();
  assert.deepEqual(calls, [undefined]);
});

test("同期の戻り値を返す fn でも動く", async () => {
  const log: unknown[] = [];
  let live: Handle | undefined;
  const S = stanza(({ useState, useTask }) => {
    const [, actions] = useState({ n: 0 }, { got: (st, v: number) => { log.push(v); return st; } });
    const task = useTask((n: number) => n * 2, { done: actions.got });
    return { view: html(jsx("p", {})), connect({ use }) { live = use(task); } };
  });
  track(mount(S, host()));
  await live!.run(21);
  assert.deepEqual(log, [42]);
});

test("使えるのは自分のスタンザのタスクだけ:別のスタンザのタスクを use するとエラー", () => {
  let other: unknown;
  const Other = stanza(({ useTask }) => { other = useTask(async () => 1); return { view: html(jsx("p", {})) }; });
  track(mount(Other, host()));
  const S = stanza(() => ({ view: html(jsx("p", {})), connect({ use }) { use(other as never); } }));
  assert.throws(() => mount(S, host()), /別のスタンザ\(.*\)のハンドルを use しています/);
});

test("fail に .with 付きのアクションを渡すと例外", () => {
  assert.throws(() => mount(stanza(({ useState, useTask }) => {
    const [, a] = useState({ n: 0 }, { x: (st, _m: { k: string }) => st });
    useTask(async () => 1, { fail: a.x.with({ k: "k" }) as never });
    return { view: html(jsx("p", {})) };
  }), host()), /fail には自分のアクション/);
});

test("done / fail に、置き場所で受け取った関数を渡すと、結果とメッセージで呼ばれる", async () => {
  const got: string[] = [];
  let h: Handle | undefined;
  const gates: ReturnType<typeof deferred<string>>[] = [];
  const S = stanza(({ useTask }, props: Props<{ ok: (v: string) => void; ng: (m: string) => void }>) => {
    const task = useTask(async () => { const g = deferred<string>(); gates.push(g); return g.promise; }, { done: props.ok, fail: props.ng });
    return { view: html(jsx("p", {})), connect({ use }) { h = use(task); } };
  });
  track(mount(S, host(), { props: { ok: v => { got.push(`ok:${v}`); }, ng: m => { got.push(`ng:${m}`); } } }));
  let p = h!.run();
  gates[0]!.resolve("R");
  await p;
  p = h!.run();
  gates[1]!.reject(new Error("E"));
  await p;
  assert.deepEqual(got, ["ok:R", "ng:E"]);
});

test("1 つのスタンザに useTask が 2 つあっても、pending / error は取り違えない", async () => {
  const gates: Record<string, ReturnType<typeof deferred<void>>> = { a: deferred<void>(), b: deferred<void>() };
  let ha: Handle | undefined, hb: Handle | undefined;
  const S = stanza(({ useTask }) => {
    const a = useTask(async () => gates.a!.promise);
    const b = useTask(async () => gates.b!.promise);
    return {
      view: html(jsx("div", { children: [
        jsx("button", { id: "ra", onClick: a.run, children: "a" }),
        jsx("button", { id: "rb", onClick: b.run, children: "b" }),
        jsx("output", { id: "pa", children: a.bind.pending }),
        jsx("output", { id: "pb", children: b.bind.pending }),
        jsx("output", { id: "ea", children: a.bind.error }),
        jsx("output", { id: "eb", children: b.bind.error }),
      ] })),
      connect({ use }) { ha = use(a); hb = use(b); },
    };
  });
  const place = host();
  track(mount(S, place));
  const text = (id: string) => place.querySelector(`#${id}`)!.textContent;
  click(place.querySelector("#ra")!);
  assert.equal(text("pa"), "true");
  assert.equal(text("pb"), "false");
  gates.a!.reject(new Error("A失敗"));
  await flush();
  assert.equal(text("ea"), "A失敗");
  assert.equal(text("eb"), "");
  assert.equal(hb!.get().error, null);
  click(place.querySelector("#rb")!);
  assert.equal(text("pb"), "true");
  assert.equal(ha!.get().pending, false);
  gates.b!.resolve();
  await flush();
  assert.equal(text("pb"), "false");
  assert.equal(text("ea"), "A失敗");
});

test("queue:done が例外を投げても、待っていた次の実行は続く", async () => {
  const calls: ReturnType<typeof deferred<string>>[] = [];
  const seen: string[] = [];
  let h: Handle | undefined;
  const S = stanza(({ useState, useTask }) => {
    const [, actions] = useState({ n: 0 }, { done: (st, v: string) => { seen.push(v); if (v === "r1") throw new Error("done 失敗"); return st; } });
    const task = useTask(async () => { const g = deferred<string>(); calls.push(g); return g.promise; }, { mode: "queue", done: actions.done });
    return { view: html(jsx("p", {})), connect({ use }) { h = use(task); } };
  });
  track(mount(S, host()));
  const cap = captureErrors();
  const p1 = h!.run().catch(() => {});
  const p2 = h!.run().catch(() => {});
  await flush();
  calls[0]!.resolve("r1");
  await p1;
  await flush();
  assert.equal(calls.length, 2);
  calls[1]!.resolve("r2");
  await p2;
  assert.deepEqual(seen, ["r1", "r2"]);
  assert.equal(h!.get().pending, false);
  cap.restore();
});

test("subscribe は値が変わらない更新を通知しない(replace で実行中にもう一度 run しても pending:true は 1 回だけ)", async () => {
  const seen: string[] = [];
  const t = make("replace");
  t.live.task!.subscribe(v => seen.push(`p:${v.pending}`));
  const p1 = t.run();
  const p2 = t.run();
  assert.deepEqual(seen, ["p:true"]);
  t.calls[0]!.gate.resolve("a");
  t.calls[1]!.gate.resolve("b");
  await Promise.all([p1, p2]);
  assert.deepEqual(seen, ["p:true", "p:false"]);
});

test("replace:新しい実行が先に終わっても、中断された古い実行が終わるまで pending は true のまま(現状の挙動を固定)", async () => {
  const t = make("replace");
  const p1 = t.run();
  const p2 = t.run();
  t.calls[1]!.gate.resolve("new");
  await p2;
  assert.deepEqual(t.log, ["done:new"]);
  assert.equal(t.live.task!.get().pending, true);
  t.calls[0]!.gate.resolve("old");
  await p1;
  assert.deepEqual(t.log, ["done:new"]);
  assert.equal(t.live.task!.get().pending, false);
});

test("drop:捨てられた呼び出しは pending を増やさず、実行中の 1 本が終われば pending は false になる", async () => {
  const t = make("drop");
  const p1 = t.live.task!.run("1");
  await t.live.task!.run("2");
  await t.live.task!.run("3");
  assert.equal(t.text("pending"), "true");
  t.calls[0]!.gate.resolve("r1");
  await p1;
  assert.equal(t.live.task!.get().pending, false);
  assert.equal(t.text("pending"), "false");
  assert.deepEqual(t.log, ["done:r1"]);
});
