import { test } from "node:test";
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { readFileSync } from "node:fs";
import { createCommands, COMMAND_LIMITS } from "@parachute/sdk/commands";

const minimum = { type: "integer", minimum: 100, maximum: 5000, unit: "ms" };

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
    name: "skip",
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
  assert.deepEqual(session.signatures, [
    "Preview silence removal · skip(minimum_ms) · integer 100–5000 ms",
    "Open export tab · view()",
  ]);
  assert.ok(Object.isFrozen(session.signatures));
  assert.equal(await session.submit("  skip( 1650 ) "), "1.65 s · a");
  assert.equal(state.preview.minimum_ms, 1650);
  assert.equal(state.preview.target, "a:clip-1:1:0");
});

test("zero-argument navigation takes empty parentheses only", async () => {
  const { commands, state } = editor();
  let s = commands.open();
  await assert.rejects(s.submit("view"), { message: "Malformed command" });
  s = commands.open();
  await assert.rejects(s.submit("view(1)"), { message: "Wrong number of values" });
  s = commands.open();
  assert.equal(await s.submit("view()"), "Export tab open");
  assert.equal(state.tab, "export");
});

test("two windows: the same name runs only where it was typed", async () => {
  const a = editor("a");
  const b = editor("b");
  const sa = a.commands.open();
  const sb = b.commands.open();
  assert.deepEqual(sa.signatures, sb.signatures);
  assert.equal(await sb.submit("skip(500)"), "0.50 s · b");
  assert.equal(b.state.preview.target, "b:clip-1:1:0");
  assert.equal(a.state.preview, null);
  assert.equal(await sa.submit("skip(900)"), "0.90 s · a");
});

test("an unknown name, a stale session and a used session are refused", async () => {
  const { commands, state } = editor();
  let s = commands.open();
  await assert.rejects(s.submit("trim(500)"), { message: "Unknown command" });
  await assert.rejects(s.submit("skip(500)"), { message: "Session closed" }); // one attempt each

  // A name is the registered name and nothing else: no suffix, no prefix match.
  for (const text of ["skip-(500)", "ski(500)", "skips(500)"]) {
    await assert.rejects(commands.open().submit(text), { message: /^(Malformed|Unknown) command$/ });
  }

  const old = commands.open();
  const fresh = commands.open(); // opening again ends the earlier session
  await assert.rejects(old.submit("skip(500)"), { message: "Session closed" });
  assert.equal(state.preview, null);
  assert.equal(await fresh.submit("skip(500)"), "0.50 s · a");
  await assert.rejects(fresh.submit("skip(500)"), { message: "Session closed" });
});

test("names are stable: every open shows the same signatures, and a repeat in a fresh session runs", async () => {
  const { commands, state } = editor();
  const first = commands.open().signatures;
  for (let i = 0; i < 20; i++) assert.deepEqual(commands.open().signatures, first);
  for (const value of [500, 500, 750]) {
    assert.equal(await commands.open().submit(`skip(${value})`), `${(value / 1000).toFixed(2)} s · a`);
  }
  assert.equal(state.preview.minimum_ms, 750);
});

test("a session keeps the catalog it showed", async () => {
  const commands = createCommands({ target: () => "t" });
  const off = commands.registerAction({ name: "info", title: "Clip info", kind: "read", run: () => "first" });
  const s = commands.open();
  off();
  commands.registerAction({ name: "info", title: "Something else", kind: "read", run: () => "second" });
  await assert.rejects(s.submit("info()"), { message: "Session closed" });
  assert.equal(await commands.open().submit("info()"), "second");
});

test("A→B→A: a session opened on A is stale after returning to A", async () => {
  const { commands, select, state } = editor();
  const s = commands.open();
  const command = "skip(500)";
  select("clip-2");
  select("clip-1");
  await assert.rejects(s.submit(command), { message: "Session closed" });

  // Same, when the host's key changes but it never calls invalidate().
  const quiet = commands.open();
  state.generation += 1;
  await assert.rejects(quiet.submit("skip(500)"), { message: "Target changed" });
  assert.equal(state.preview, null);
});

test("a missing or broken target fails closed", async () => {
  const { commands, state } = editor();
  state.available = false;
  const s = commands.open();
  assert.deepEqual(s.signatures, []);
  await assert.rejects(s.submit("skip(500)"), { message: "No target" });
  state.available = true;
  const live = commands.open();
  state.available = false;
  await assert.rejects(live.submit("skip(500)"), { message: "Target changed" });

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
    const error = await s.submit(`skip(${value})`).catch((e) => e);
    assert.ok(error instanceof Error, value);
    if (value.length > 1) assert.ok(!error.message.includes(value) || value === "5001", value);
  }
  for (const edge of [100, 5000]) {
    const s = commands.open();
    assert.match(await s.submit(`skip(${edge})`), /s · a/);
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
    await assert.rejects(s.submit(make("skip")), { message: "Malformed command" });
  }
  const s = commands.open();
  const exact = "skip(500)".padEnd(COMMAND_LIMITS.commandLength, " ");
  assert.equal(exact.length, COMMAND_LIMITS.commandLength);
  assert.equal(await s.submit(exact), "0.50 s · a");
});

test("overlapping submit is refused and the first one still lands", async () => {
  const commands = createCommands({ target: () => "t" });
  const gate = Promise.withResolvers();
  let runs = 0;
  commands.registerAction({ name: "slow", title: "Slow read", kind: "read", run: async () => (runs++, await gate.promise) });
  const s = commands.open();
  const command = "slow()";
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
  const pending = s.submit("slow()");
  commands.invalidate();
  assert.equal(seen.aborted, true);
  await assert.rejects(pending, { message: "Command cancelled" });
});

test("a target that changes during the await is caught after it", async () => {
  let key = "t1";
  const commands = createCommands({ target: () => key });
  commands.registerAction({ name: "slow", title: "Slow read", kind: "read", run: async () => ((key = "t2"), "late") });
  const s = commands.open();
  await assert.rejects(s.submit("slow()"), { message: "Target changed" });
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
  let pending = s.submit("hang()");
  s.close();
  await assert.rejects(pending, { message: "Command cancelled" });

  s = commands.open();
  pending = s.submit("hang()");
  const off = commands.registerAction({ name: "other", title: "Other", kind: "read", run: () => "x" });
  await assert.rejects(pending, { message: "Command cancelled" });

  s = commands.open();
  pending = s.submit("hang()");
  off();
  await assert.rejects(pending, { message: "Command cancelled" });

  s = commands.open();
  pending = s.submit("hang()");
  commands.dispose();
  await assert.rejects(pending, { message: "Command cancelled" });
  assert.ok(signals.every((signal) => signal.aborted));
  assert.equal(signals.length, 4);

  const after = commands.open();
  assert.deepEqual(after.signatures, []);
  await assert.rejects(after.submit("hang()"), { message: "Commands closed" });
  assert.throws(() => commands.registerAction({ name: "late", title: "Late", kind: "read", run: () => "x" }), /disposed/);
  commands.dispose();
});

test("unregister and an abort signal remove the action and end open sessions", async () => {
  const { commands } = editor();
  const lifetime = new AbortController();
  const off = commands.registerAction({ name: "info", title: "Clip info", kind: "read", run: () => "20 s" }, { signal: lifetime.signal });
  let s = commands.open();
  assert.equal(s.signatures.length, 3);
  lifetime.abort();
  await assert.rejects(s.submit("info()"), { message: "Session closed" });
  await assert.rejects(commands.open().submit("info()"), { message: "Unknown command" });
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
  assert.equal(await open.submit("view()"), "Export tab open");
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
    const text = "info()";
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
    const error = await s.submit(`${name}()`).catch((e) => e);
    assert.equal(error.message, name === "throws" ? "Command failed" : "Invalid receipt");
  }
});

test("registration is validated strictly", () => {
  const commands = createCommands({ target: () => "t" });
  const ok = { name: "skip", title: "Preview", kind: "preview", input: { ms: minimum }, run: () => "x" };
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
  assert.equal(s.signatures[0], "Go to frame · move(frame, offset_db) · frame integer 0–100, offset_db integer -60 to 0 dB");
  assert.equal(await s.submit("move(12, -6)"), "frame 12 at -6 dB");
});

test("the module is browser-safe: no imports, no Node or Electron, no eval, no randomness", () => {
  const source = readFileSync(new URL("../dist/commands.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bimport\b|\brequire\(/);
  assert.doesNotMatch(source, /node:|electron|process\.|Buffer|\beval\b|new Function|fetch\(|XMLHttpRequest|WebSocket/);
  assert.doesNotMatch(source, /crypto|getRandomValues|Math\.random|alias/i);
});
