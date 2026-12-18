import { test } from "node:test";
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { readFileSync } from "node:fs";
import { createCommands, COMMAND_LIMITS } from "@parachute/sdk/commands";

const minimum = { type: "integer", minimum: 100, maximum: 5000, unit: "ms" };
const aliasOf = (signature) => /· ([a-z0-9]+-[a-z0-9]{6})\(/.exec(signature)[1];

// A window with one clip. The target is opaque and carries a generation that only grows.
function editor(id = "a") {
  const state = { clip: "clip-1", revision: 1, generation: 0, preview: null, tab: "editor", available: true };
  const key = () => (state.available ? `${id}:${state.clip}:${state.revision}:${state.generation}` : null);
  const commands = createCommands({ target: key });
  const select = (clip) => {
    state.clip = clip;
    state.generation += 1;
    commands.invalidate();
  };
  commands.registerAction({
    name: "gaps",
    title: "Preview silence removal",
    kind: "preview",
    input: { minimum_ms: minimum },
    run: ({ minimum_ms }, { target }) => {
      state.preview = { minimum_ms, target };
      return `${(minimum_ms / 1000).toFixed(2)} s · ${id}`;
    },
  });
  commands.registerAction({
    name: "view",
    title: "Open export tab",
    kind: "navigate",
    run: () => {
      state.tab = "export";
      return "Export tab open";
    },
  });
  return { state, commands, key, select };
}

test("signatures are readable and a typed command returns the receipt", async () => {
  const { commands, state } = editor();
  const session = commands.open();
  assert.equal(session.signatures.length, 2);
  assert.match(session.signatures[0], /^Preview silence removal · gaps-[2-9a-z]{6}\(minimum_ms\) · integer 100–5000 ms$/);
  assert.match(session.signatures[1], /^Open export tab · view-[2-9a-z]{6}\(\)$/);
  assert.ok(Object.isFrozen(session.signatures));
  assert.equal(await session.submit(`  ${aliasOf(session.signatures[0])}( 1650 ) `), "1.65 s · a");
  assert.equal(state.preview.minimum_ms, 1650);
  assert.equal(state.preview.target, "a:clip-1:1:0");
});

test("zero-argument navigation takes empty parentheses only", async () => {
  const { commands, state } = editor();
  let s = commands.open();
  const alias = aliasOf(s.signatures[1]);
  await assert.rejects(s.submit(alias), { message: "Malformed command" });
  s = commands.open();
  await assert.rejects(s.submit(`${aliasOf(s.signatures[1])}(1)`), { message: "Wrong number of values" });
  s = commands.open();
  assert.equal(await s.submit(`${aliasOf(s.signatures[1])}()`), "Export tab open");
  assert.equal(state.tab, "export");
});

test("two windows: aliases never cross registries", async () => {
  const a = editor("a");
  const b = editor("b");
  const sa = a.commands.open();
  const sb = b.commands.open();
  const all = [...sa.signatures, ...sb.signatures].map(aliasOf);
  assert.equal(new Set(all).size, all.length);
  await assert.rejects(sb.submit(`${aliasOf(sa.signatures[0])}(500)`), { message: "Unknown command" });
  assert.equal(b.state.preview, null);
  assert.equal(a.state.preview, null);
});

test("wrong alias, a stale session and replay are refused", async () => {
  const { commands, state } = editor();
  let s = commands.open();
  await assert.rejects(s.submit("gaps-222222(500)"), { message: "Unknown command" });
  await assert.rejects(s.submit(`${aliasOf(s.signatures[0])}(500)`), { message: "Session closed" });

  const old = commands.open();
  const oldAlias = aliasOf(old.signatures[0]);
  const fresh = commands.open(); // opening again ends the earlier session
  await assert.rejects(old.submit(`${oldAlias}(500)`), { message: "Session closed" });
  await assert.rejects(fresh.submit(`${oldAlias}(500)`), { message: "Unknown command" });
  assert.equal(state.preview, null);

  s = commands.open();
  const command = `${aliasOf(s.signatures[0])}(500)`;
  assert.equal(await s.submit(command), "0.50 s · a");
  await assert.rejects(s.submit(command), { message: "Session closed" });
  const next = commands.open();
  await assert.rejects(next.submit(command), { message: "Unknown command" });
});

test("aliases roll over on every open and never repeat", () => {
  const { commands } = editor();
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    for (const signature of commands.open().signatures) {
      const alias = aliasOf(signature);
      assert.ok(!seen.has(alias));
      seen.add(alias);
    }
  }
});

test("A→B→A: a session opened on A is stale after returning to A", async () => {
  const { commands, select, state } = editor();
  const s = commands.open();
  const command = `${aliasOf(s.signatures[0])}(500)`;
  select("clip-2");
  select("clip-1");
  await assert.rejects(s.submit(command), { message: "Session closed" });

  // Same, when the host's key changes but it never calls invalidate().
  const quiet = commands.open();
  state.generation += 1;
  await assert.rejects(quiet.submit(`${aliasOf(quiet.signatures[0])}(500)`), { message: "Target changed" });
  assert.equal(state.preview, null);
});

test("a missing or broken target fails closed", async () => {
  const { commands, state } = editor();
  state.available = false;
  const s = commands.open();
  assert.deepEqual(s.signatures, []);
  await assert.rejects(s.submit("gaps-222222(500)"), { message: "No target" });
  state.available = true;
  const live = commands.open();
  state.available = false;
  await assert.rejects(live.submit(`${aliasOf(live.signatures[0])}(500)`), { message: "Target changed" });

  for (const target of [() => "", () => 7, () => "x".repeat(COMMAND_LIMITS.targetLength + 1), () => { throw Error("boom"); }]) {
    const c = createCommands({ target });
    c.registerAction({ name: "x", title: "X", kind: "read", run: () => "never" });
    assert.deepEqual(c.open().signatures, []);
  }
});

test("bounds and malformed numbers are refused without echoing the input", async () => {
  const { commands, state } = editor();
  for (const value of ["99", "5001", "-1", "1.5", "1e3", "0x10", "+500", "0500", "", "500,1", "１０００", "99999999999"]) {
    const s = commands.open();
    const error = await s.submit(`${aliasOf(s.signatures[0])}(${value})`).catch((e) => e);
    assert.ok(error instanceof Error, value);
    assert.ok(!error.message.includes(aliasOf(s.signatures[0])), value);
    if (value.length > 1) assert.ok(!error.message.includes(value) || value === "5001", value);
  }
  for (const edge of [100, 5000]) {
    const s = commands.open();
    assert.match(await s.submit(`${aliasOf(s.signatures[0])}(${edge})`), /s · a/);
  }
  assert.equal(state.preview.minimum_ms, 5000);
});

test("malformed text and oversized input are refused", async () => {
  const { commands } = editor();
  const cases = [
    (a) => `${a}(500`,
    (a) => `${a}((500))`,
    (a) => `${a}(500)\n${a}(600)`,
    (a) => a.toUpperCase() + "(500)",
    (a) => `${a}(${" ".repeat(COMMAND_LIMITS.commandLength)}500)`,
    () => 42,
    () => null,
  ];
  for (const make of cases) {
    const s = commands.open();
    await assert.rejects(s.submit(make(aliasOf(s.signatures[0]))), { message: "Malformed command" });
  }
  const s = commands.open();
  const exact = `${aliasOf(s.signatures[0])}(500)`.padEnd(COMMAND_LIMITS.commandLength, " ");
  assert.equal(exact.length, COMMAND_LIMITS.commandLength);
  assert.equal(await s.submit(exact), "0.50 s · a");
});

test("overlapping submit is refused and the first one still lands", async () => {
  const commands = createCommands({ target: () => "t" });
  const gate = Promise.withResolvers();
  let runs = 0;
  commands.registerAction({ name: "slow", title: "Slow read", kind: "read", run: async () => (runs++, await gate.promise) });
  const s = commands.open();
  const command = `${aliasOf(s.signatures[0])}()`;
  const first = s.submit(command);
  await assert.rejects(s.submit(command), { message: "Busy" });
  gate.resolve("done");
  assert.equal(await first, "done");
  assert.equal(runs, 1);
});

test("invalidation while a handler awaits aborts it and rejects", async () => {
  let seen;
  const commands = createCommands({ target: () => "t" });
  commands.registerAction({
    name: "slow",
    title: "Slow preview",
    kind: "preview",
    run: (_input, { signal }) => {
      seen = signal;
      return new Promise((resolve) => setTimeout(() => resolve("late"), 20));
    },
  });
  const s = commands.open();
  const pending = s.submit(`${aliasOf(s.signatures[0])}()`);
  commands.invalidate();
  assert.equal(seen.aborted, true);
  await assert.rejects(pending, { message: "Command cancelled" });
});

test("a target that changes during the await is caught after it", async () => {
  let key = "t1";
  const commands = createCommands({ target: () => key });
  commands.registerAction({ name: "slow", title: "Slow read", kind: "read", run: async () => ((key = "t2"), "late") });
  const s = commands.open();
  await assert.rejects(s.submit(`${aliasOf(s.signatures[0])}()`), { message: "Target changed" });
});

test("closing the session, registration changes and disposal abort what is in flight", async () => {
  const signals = [];
  const commands = createCommands({ target: () => "t" });
  commands.registerAction({
    name: "hang",
    title: "Hang",
    kind: "read",
    run: (_i, { signal }) => (signals.push(signal), new Promise(() => {})),
  });
  let s = commands.open();
  let pending = s.submit(`${aliasOf(s.signatures[0])}()`);
  s.close();
  await assert.rejects(pending, { message: "Command cancelled" });

  s = commands.open();
  pending = s.submit(`${aliasOf(s.signatures[0])}()`);
  const off = commands.registerAction({ name: "other", title: "Other", kind: "read", run: () => "x" });
  await assert.rejects(pending, { message: "Command cancelled" });

  s = commands.open();
  pending = s.submit(`${aliasOf(s.signatures[0])}()`);
  off();
  await assert.rejects(pending, { message: "Command cancelled" });

  s = commands.open();
  pending = s.submit(`${aliasOf(s.signatures[0])}()`);
  commands.dispose();
  await assert.rejects(pending, { message: "Command cancelled" });
  assert.ok(signals.every((signal) => signal.aborted));
  assert.equal(signals.length, 4);

  const after = commands.open();
  assert.deepEqual(after.signatures, []);
  await assert.rejects(after.submit("hang-222222()"), { message: "Commands closed" });
  assert.throws(() => commands.registerAction({ name: "late", title: "Late", kind: "read", run: () => "x" }), /disposed/);
  commands.dispose();
});

test("unregister and an abort signal remove the action and end open sessions", async () => {
  const { commands } = editor();
  const lifetime = new AbortController();
  const off = commands.registerAction({ name: "info", title: "Clip info", kind: "read", run: () => "20 s" }, { signal: lifetime.signal });
  let s = commands.open();
  assert.equal(s.signatures.length, 3);
  const alias = aliasOf(s.signatures[2]);
  lifetime.abort();
  await assert.rejects(s.submit(`${alias}()`), { message: "Session closed" });
  s = commands.open();
  assert.equal(s.signatures.length, 2);
  off(); // idempotent after the signal
  assert.equal(commands.open().signatures.length, 2);
  // Same name may be registered again once the first is gone.
  commands.registerAction({ name: "info", title: "Clip info", kind: "read", run: () => "20 s" });
  // An already aborted signal registers nothing.
  commands.registerAction({ name: "gone", title: "Gone", kind: "read", run: () => "x" }, { signal: AbortSignal.abort() });
  assert.equal(commands.open().signatures.length, 3);
});

test("invalid registration options leave the current session and catalog intact", async () => {
  const { commands } = editor();
  const open = commands.open();
  const action = { name: "bad", title: "Bad", kind: "read", run: () => "must never run" };
  for (const options of [{ signal: {} }, { signal: null }, { signal: Object.create(AbortSignal.prototype) }, { extra: true }]) {
    assert.throws(() => commands.registerAction(action, options), TypeError);
  }
  assert.equal(await open.submit(`${aliasOf(open.signatures[1])}()`), "Export tab open");
  assert.equal(commands.open().signatures.length, 2);
});

test("unregister and disposal release external registration listeners", () => {
  const { commands } = editor();
  const { signal } = new AbortController();
  const register = (name) => commands.registerAction({ name, title: name, kind: "read", run: () => "ok" }, { signal });
  const off = register("first");
  const offAfterDispose = register("second");
  assert.equal(getEventListeners(signal, "abort").length, 2);
  off();
  assert.equal(getEventListeners(signal, "abort").length, 1);
  commands.dispose();
  offAfterDispose();
  assert.equal(getEventListeners(signal, "abort").length, 0);
});

test("completion and handler failure release the submit abort listener and consume the session", async () => {
  for (const succeeds of [true, false]) {
    const commands = createCommands({ target: () => "t" });
    let held;
    commands.registerAction({
      name: "info", title: "Info", kind: "read",
      run: (_, { signal }) => {
        held = signal;
        if (!succeeds) throw new Error("private");
        return "OK";
      },
    });
    const session = commands.open();
    const text = `${aliasOf(session.signatures[0])}()`;
    if (succeeds) assert.equal(await session.submit(text), "OK");
    else await assert.rejects(session.submit(text), { message: "Command failed" });
    assert.equal(getEventListeners(held, "abort").length, 0);
    await assert.rejects(session.submit(text), { message: "Session closed" });
  }
});

test("declarative getters are rejected without invoking them", () => {
  const commands = createCommands({ target: () => "t" });
  const action = { name: "info", title: "Info", kind: "read", run: () => "ok" };
  let accessed = false;
  const get = () => { accessed = true; return undefined; };
  const accessor = (base, key) => Object.defineProperty(base, key, { get });
  for (const key of ["name", "title", "kind", "run", "input"]) {
    assert.throws(() => commands.registerAction(accessor({ ...action }, key)), TypeError);
  }
  for (const key of ["type", "minimum", "maximum", "unit"]) {
    assert.throws(() => commands.registerAction({ ...action, input: { ms: accessor({ ...minimum }, key) } }), TypeError);
  }
  assert.throws(() => commands.registerAction(action, accessor({}, "signal")), TypeError);
  assert.throws(() => createCommands(accessor({}, "target")), TypeError);
  assert.equal(accessed, false);
  assert.deepEqual(commands.open().signatures, []);
});

test("a failing handler or bad receipt yields a short safe error", async () => {
  const commands = createCommands({ target: () => "t" });
  const receipts = { throws: null, long: "x".repeat(201), multi: "a\nb", empty: "", number: 5, bidi: "ok\u202e" };
  for (const name of Object.keys(receipts)) {
    commands.registerAction({
      name,
      title: name,
      kind: "read",
      run: () => {
        if (name === "throws") throw new Error("secret path /Users/someone/clip.wav");
        return receipts[name];
      },
    });
  }
  for (const name of Object.keys(receipts)) {
    const s = commands.open();
    const signature = s.signatures.find((line) => line.startsWith(`${name} ·`));
    const error = await s.submit(`${aliasOf(signature)}()`).catch((e) => e);
    assert.equal(error.message, name === "throws" ? "Command failed" : "Invalid receipt");
  }
});

test("registration is validated strictly", () => {
  const commands = createCommands({ target: () => "t" });
  const ok = { name: "gaps", title: "Preview", kind: "preview", input: { ms: minimum }, run: () => "x" };
  const bad = [
    null,
    { ...ok, name: "Gaps" },
    { ...ok, name: "previewSilence" },
    { ...ok, name: "a".repeat(17) },
    { ...ok, name: "ga-ps" },
    { ...ok, title: "" },
    { ...ok, title: " padded" },
    { ...ok, title: "two\nlines" },
    { ...ok, title: "a · b" },
    { ...ok, title: "x".repeat(61) },
    { ...ok, kind: "commit" },
    { ...ok, run: "code" },
    { ...ok, extra: 1 },
    { ...ok, input: [] },
    { ...ok, input: { ms: { ...minimum, type: "string" } } },
    { ...ok, input: { ms: { type: "integer", minimum: 0, maximum: 10, pattern: ".*" } } },
    { ...ok, input: { ms: { ...minimum, minimum: 1.5 } } },
    { ...ok, input: { ms: { ...minimum, minimum: 10, maximum: 1 } } },
    { ...ok, input: { ms: { ...minimum, maximum: 2e9 } } },
    { ...ok, input: { ms: { ...minimum, unit: "m s" } } },
    { ...ok, input: { "Bad Name": minimum } },
    { ...ok, input: { a: minimum, b: minimum, c: minimum, d: minimum, e: minimum } },
    { ...ok, input: { get ms() { return minimum; } } },
    { ...ok, input: { [Symbol("x")]: minimum } },
  ];
  for (const action of bad) assert.throws(() => commands.registerAction(action), TypeError);
  commands.registerAction(ok);
  assert.throws(() => commands.registerAction(ok), /Duplicate action/);
  for (let i = 1; i < COMMAND_LIMITS.actions; i++) commands.registerAction({ ...ok, name: `a${i}` });
  assert.throws(() => commands.registerAction({ ...ok, name: "full" }), /Too many actions/);
  assert.throws(() => createCommands({}), TypeError);
  assert.throws(() => createCommands(Object.create({ target: () => "t" })), TypeError);
});

test("several inputs and negative ranges read clearly", async () => {
  const commands = createCommands({ target: () => "t" });
  commands.registerAction({
    name: "move",
    title: "Go to frame",
    kind: "navigate",
    input: { frame: { type: "integer", minimum: 0, maximum: 100 }, offset_db: { type: "integer", minimum: -60, maximum: 0, unit: "dB" } },
    run: ({ frame, offset_db }) => `frame ${frame} at ${offset_db} dB`,
  });
  const s = commands.open();
  assert.match(s.signatures[0], /^Go to frame · move-[2-9a-z]{6}\(frame, offset_db\) · frame integer 0–100, offset_db integer -60 to 0 dB$/);
  assert.equal(await s.submit(`${aliasOf(s.signatures[0])}(12, -6)`), "frame 12 at -6 dB");
});

test("the module is browser-safe: no imports, no Node or Electron, no eval", () => {
  const source = readFileSync(new URL("../dist/commands.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bimport\b|\brequire\(/);
  assert.doesNotMatch(source, /node:|electron|process\.|Buffer|\beval\b|new Function|fetch\(|XMLHttpRequest|WebSocket/);
});
