// The checks behind `launch.mjs --test`. They run in Electron's main process against the
// hidden demo window: keys go in as Electron input events (the path a keyboard takes into
// the page), and what happened is read back from the DOM. No model, no MCP, no network.

import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const APPLE = process.platform === "darwin";
const CHORD = APPLE ? "⇧⌘K" : "Ctrl+Shift+K";
const CHORD_KEYS = APPLE ? ["shift", "meta"] : ["shift", "control"];

const SNAPSHOT = `(() => {
  const q = (part) => document.querySelector('[data-parachute="' + part + '"]');
  const text = (node) => (node ? node.textContent : null);
  const id = (name) => document.getElementById(name);
  const active = document.activeElement;
  const cue = q("cue");
  return {
    mounted: !!q("commands"),
    cue: text(cue),
    cueTag: cue ? cue.tagName : null,
    cueFocusable: cue ? cue.tabIndex >= 0 || cue.hasAttribute("role") : null,
    cueRect: cue ? [cue.getBoundingClientRect().x + 4, cue.getBoundingClientRect().y + 4] : null,
    cueOpacity: cue ? getComputedStyle(cue).opacity : null,
    cueTitle: cue ? cue.title : null,
    dot: q("dot") ? {
      hidden: q("dot").getAttribute("aria-hidden"),
      width: q("dot").getBoundingClientRect().width,
      color: getComputedStyle(q("dot")).backgroundColor,
      first: cue.firstElementChild === q("dot"),
    } : null,
    chord: q("chord") ? q("chord").tagName + ":" + q("chord").textContent : null,
    shortcut: q("input") ? q("input").getAttribute("aria-keyshortcuts") : null,
    receipt: text(q("receipt")),
    receiptRole: q("receipt") ? q("receipt").getAttribute("role") : null,
    error: text(q("error")),
    open: !!q("panel") && q("panel").getClientRects().length > 0,
    signatures: [...document.querySelectorAll('[data-parachute="signatures"] li')].map(text),
    value: q("input") ? q("input").value : null,
    inputType: q("input") ? q("input").type : null,
    inputName: q("input") ? q("input").getAttribute("aria-label") : null,
    inputDescribed: q("input")
      ? (q("input").getAttribute("aria-describedby") || "").split(" ").every((ref) => id(ref))
      : null,
    controls: document.querySelectorAll(
      "#commands input, #commands textarea, #commands select, #commands button, #commands a, #commands [tabindex], #commands [contenteditable]",
    ).length,
    markup: document.querySelectorAll("#commands script, #commands img, #commands iframe").length,
    active: active ? active.dataset.parachute || active.id || active.tagName : null,
    tab: (document.querySelector('[role="tab"][aria-selected="true"]') || {}).id,
    exportShown: !id("panel-export").hidden,
    exportState: text(id("export-state")),
    meta: text(id("clip-meta")),
    original: text(id("original")),
    preview: text(id("preview")),
    measure: text(id("measure")),
    cuts: document.querySelectorAll("#waveform .cut").length,
    bars: document.querySelectorAll("#waveform .bar").length,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    node: typeof window.require + "/" + typeof window.process,
    modelContext: "modelContext" in document || "modelContext" in navigator,
  };
})()`;

export async function run(window, { blocked }) {
  const contents = window.webContents;
  let failures = 0;
  let step = 0;
  const check = (name, ok, detail) => {
    step += 1;
    if (!ok) failures += 1;
    console.log(
      `${ok ? "ok" : "not ok"} ${step} - ${name}${ok ? "" : `\n  ${JSON.stringify(detail)}`}`,
    );
  };

  const page = (source) => contents.executeJavaScript(source, true);
  const snapshot = () => page(SNAPSHOT);
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function until(test, what) {
    let last;
    for (let waited = 0; waited < 3000; waited += 20) {
      last = await snapshot();
      if (test(last)) return last;
      await pause(20);
    }
    throw new Error(`Timed out waiting for ${what}: ${JSON.stringify(last)}`);
  }
  /** Long enough for an input event that should change nothing to have changed something. */
  const settle = async () => (await pause(150), snapshot());

  // PARACHUTE_COMMANDS_SHOTS=<folder> keeps pictures of the hidden window, to look at the layout.
  async function shot(name) {
    const folder = process.env.PARACHUTE_COMMANDS_SHOTS;
    if (!folder) return;
    const image = await contents.capturePage();
    await writeFile(join(folder, `commands-${name}.png`), image.toPNG());
  }

  function key(keyCode, modifiers = [], repeat = false) {
    contents.sendInputEvent({ type: "keyDown", keyCode, modifiers });
    if (repeat)
      contents.sendInputEvent({
        type: "keyDown",
        keyCode,
        modifiers: [...modifiers, "isAutoRepeat"],
      });
    contents.sendInputEvent({ type: "keyUp", keyCode, modifiers });
  }
  const chord = () => key("K", CHORD_KEYS);
  const type = (text) => {
    for (const character of text)
      contents.sendInputEvent({ type: "char", keyCode: character });
  };
  async function submit(text, done, what) {
    type(text);
    await until((s) => s.value === text, `"${text}" in the field`);
    key("Enter", [], true); // a held Return must dispatch once
    return until(done, what);
  }

  try {
    // 1. The cue, before anything is pressed.
    await page('document.getElementById("tab-timeline").focus()');
    let s = await until((x) => x.mounted, "the surface");
    check(
      "default cue names the chord",
      s.cue === `Actions · ${CHORD}` && s.chord === `KBD:${CHORD}`,
      s,
    );
    check(
      "a small bright dot leads the cue and is hidden from assistive technology",
      s.dot &&
        s.dot.first &&
        s.dot.hidden === "true" &&
        s.dot.width >= 5 &&
        s.dot.width <= 10 &&
        s.dot.color === "rgb(255, 90, 54)",
      s.dot,
    );
    check(
      "the shortcut is spelled out for a pointer and for assistive technology",
      s.cueTitle ===
        `Press ${APPLE ? "Shift+Command+K" : CHORD} to type an action in this window` &&
        s.shortcut === (APPLE ? "Meta+Shift+K" : "Control+Shift+K"),
      s,
    );
    check(
      "cue is plain text, not a control",
      s.cueTag === "SPAN" && s.cueFocusable === false,
      s,
    );
    check("cue is readable", Number(s.cueOpacity) >= 0.7, s.cueOpacity);
    const clipRows = await page(`Array.from(document.querySelectorAll("#clips button"), row => {
      const title = document.createRange();
      title.selectNode(row.firstChild);
      const duration = document.createRange();
      duration.selectNodeContents(row.querySelector("span"));
      return title.getClientRects().length === 1 && duration.getClientRects().length === 1
        && row.scrollWidth === row.clientWidth;
    })`);
    check("desktop clip names and durations each stay on one line", clipRows.length === 2 && clipRows.every(Boolean), clipRows);
    check(
      "field and signatures are hidden",
      !s.open && s.signatures.length === 0,
      s,
    );
    check(
      "no receipt yet, and it is a status region",
      s.receipt === "" && s.receiptRole === "status",
      s,
    );
    contents.sendInputEvent({
      type: "mouseDown",
      x: s.cueRect[0],
      y: s.cueRect[1],
      button: "left",
      clickCount: 1,
    });
    contents.sendInputEvent({
      type: "mouseUp",
      x: s.cueRect[0],
      y: s.cueRect[1],
      button: "left",
      clickCount: 1,
    });
    s = await settle();
    check(
      "clicking the cue opens nothing and takes no focus",
      !s.open && s.active !== "input",
      s,
    );
    // The click put focus on the page body, as a click on any plain text does.
    await page('document.getElementById("tab-timeline").focus()');

    // 2. The chord opens one field.
    chord();
    s = await until(
      (x) => x.open && x.active === "input",
      "the field after the chord",
    );
    check(
      "chord reveals three signatures",
      s.signatures.length === 3,
      s.signatures,
    );
    check(
      "signatures carry title, plain name and range",
      s.signatures.join("\n") ===
        [
          "Preview silence removal · skip(minimum_ms) · integer 100–5000 ms",
          "Measure qualifying silence · measure(minimum_ms) · integer 100–5000 ms",
          "Open Export Presets tab · view()",
        ].join("\n"),
      s.signatures,
    );
    check(
      "one focused, named, plain text field and no other control",
      s.controls === 1 &&
        s.inputType === "text" &&
        s.inputName === "Command" &&
        s.inputDescribed &&
        s.markup === 0,
      s,
    );
    chord();
    const again = await settle();
    check(
      "a second chord keeps the same session",
      again.open && again.signatures.join() === s.signatures.join(),
      again,
    );

    // 3. Preview at 0.75 s: three cuts, 15.60 s, and the original as it was.
    const bars = s.bars;
    const shown = s.signatures.join();
    s = await submit(
      "skip(750)",
      (x) => x.receipt.startsWith("Preview"),
      "the preview receipt",
    );
    check(
      "preview receipt: 0.75 s, 3 cuts, 15.60 s",
      /^Preview · Interview r1 · 0\.75 s · 3 cuts · 15\.60 s · original 20\.00 s unchanged · Check \d{6}$/.test(
        s.receipt,
      ),
      s.receipt,
    );
    check(
      "the editor shows the preview",
      s.preview === "0.75 s · 3 cuts · 15.60 s" && s.cuts === 3,
      s,
    );
    check(
      "the original is intact",
      s.original === "20.00 s · unchanged" &&
        s.bars === bars &&
        s.meta === "Revision 1 · 20.00 s",
      s,
    );
    check(
      "one dispatch for a held Return",
      s.error === "" && s.value === "" && s.active === "input",
      s,
    );
    check(
      "the signatures are the same after a command",
      s.signatures.join() === shown,
      s.signatures,
    );

    // 4. The same command again is a new attempt in a new session, and it runs.
    await page(
      'document.getElementById("preview").textContent = "cleared by the test"',
    );
    s = await submit(
      "skip(750)",
      (x) => x.preview === "0.75 s · 3 cuts · 15.60 s",
      "the same command to run again",
    );
    check(
      "the same plain command runs again",
      s.error === "" && s.value === "" && s.receipt.startsWith("Preview"),
      s,
    );
    const receipt = s.receipt;

    // Refusals leave the receipt alone, and the next keystroke clears the message.
    s = await submit(
      "trim(750)",
      (x) => x.error !== "",
      "a refusal of a name that is not registered",
    );
    check(
      "an unregistered name is refused",
      s.error === "Unknown command" && s.receipt === receipt && s.cuts === 3,
      s,
    );
    await page("document.querySelector('[data-parachute=\"input\"]').select()");
    s = await submit(
      "skip(50)",
      (x) => x.error !== "Unknown command" && x.error !== "",
      "a refusal of 50 ms",
    );
    check(
      "typing cleared the old message; 50 ms is out of range",
      /minimum_ms must be integer 100–5000 ms/.test(s.error) &&
        s.receipt === receipt,
      s,
    );
    await page("document.querySelector('[data-parachute=\"input\"]').select()");
    s = await submit(
      "delete everything",
      (x) => x.error === "Malformed command",
      "a refusal of free text",
    );
    check(
      "free text is refused",
      s.receipt === receipt && s.preview === "0.75 s · 3 cuts · 15.60 s",
      s,
    );

    // An Enter that belongs to an IME composition must not dispatch. Electron cannot send a
    // real composition, so this one event is synthetic.
    await page("document.querySelector('[data-parachute=\"input\"]').select()");
    type("measure(1500)");
    s = await until(
      (x) => x.value === "measure(1500)",
      "the measure command in the field",
    );
    check("typing clears the stale message", s.error === "", s.error);
    await page(
      'document.querySelector(\'[data-parachute="input"]\').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true }))',
    );
    s = await settle();
    check(
      "Return inside a composition does not dispatch",
      s.receipt === receipt && s.value === "measure(1500)",
      s,
    );
    key("Enter");
    s = await until(
      (x) => x.receipt.startsWith("Measured"),
      "the measurement receipt",
    );
    check(
      "measure(1500): 1 gap, 2.20 s",
      /^Measured · Interview r1 · at least 1\.50 s · 1 gap · 2\.20 s of silence · Check \d{6}$/.test(
        s.receipt,
      ) && s.error === "",
      s,
    );
    check(
      "measuring kept the preview",
      s.preview === "0.75 s · 3 cuts · 15.60 s" &&
        s.measure === "At least 1.50 s · 1 gap · 2.20 s",
      s,
    );

    // 5. A new revision retires what was on screen, a half-typed command included.
    type("skip(75");
    await until((x) => x.value === "skip(75", "a half-typed command");
    await page('document.getElementById("new-revision").click()');
    s = await until((x) => x.meta === "Revision 2 · 20.00 s", "revision 2");
    check(
      "a new revision drops the old preview and the half-typed command",
      s.value === "" && s.preview === "None" && s.cuts === 0 && s.open,
      s,
    );
    type("0)");
    await until((x) => x.value === "0)", "the rest of the command");
    key("Enter");
    s = await until((x) => x.error !== "", "a refusal of the leftover text");
    check(
      "the rest of that command reaches nothing on revision 2",
      s.error === "Malformed command" && s.preview === "None",
      s,
    );
    await page("document.querySelector('[data-parachute=\"input\"]').select()");
    s = await submit(
      "skip(1250)",
      (x) => x.receipt.startsWith("Preview"),
      "a preview on revision 2",
    );
    check(
      "revision 2 preview: 1.25 s, 2 cuts, 16.40 s",
      /^Preview · Interview r2 · 1\.25 s · 2 cuts · 16\.40 s · original 20\.00 s unchanged · Check \d{6}$/.test(
        s.receipt,
      ) && s.cuts === 2,
      s,
    );

    // 6. Selection: text typed for one clip is never sent to another, and A to B and back
    // to A is a new target.
    type("skip(125");
    await until((x) => x.value === "skip(125", "a half-typed command");
    await page('document.getElementById("clip-roomtone").click()');
    s = await until((x) => x.meta === "Revision 1 · 12.00 s", "the second clip");
    check(
      "selecting another clip empties the field",
      s.value === "" && s.error === "" && s.active === "input",
      s,
    );
    type("0)");
    await until((x) => x.value === "0)", "the rest of the command");
    key("Enter");
    s = await until((x) => x.error !== "", "a refusal on the second clip");
    check(
      "the half-typed command never reaches the second clip",
      s.error === "Malformed command" && s.preview === "None" && s.cuts === 0,
      s,
    );
    await page('document.getElementById("clip-interview").click()');
    s = await until(
      (x) => x.meta === "Revision 2 · 20.00 s",
      "the first clip again",
    );
    check(
      "coming back shows a clean field and no preview",
      s.value === "" && s.error === "" && s.preview === "None",
      s,
    );
    s = await submit(
      "skip(1250)",
      (x) => x.preview !== "None",
      "a preview after reselecting",
    );
    check(
      "the same name works after reselecting",
      s.preview === "1.25 s · 2 cuts · 16.40 s" && s.error === "",
      s,
    );

    await shot("wide");

    // 7. Navigation with no value: the tab changes, the preview stays, nothing is exported.
    check(
      "timeline tab is showing before navigation",
      s.tab === "tab-timeline" && !s.exportShown,
      s,
    );
    s = await submit(
      "view()",
      (x) => x.receipt.startsWith("Opened"),
      "the navigation receipt",
    );
    check(
      "navigation opens Export Presets",
      s.tab === "tab-export" &&
        s.exportShown &&
        /^Opened Export Presets · Interview r2 · no file exported · Check \d{6}$/.test(
          s.receipt,
        ),
      s,
    );
    check(
      "navigation kept the preview and exported nothing",
      s.preview === "1.25 s · 2 cuts · 16.40 s" &&
        s.original === "20.00 s · unchanged" &&
        s.exportState === "Nothing has been exported.",
      s,
    );
    check(
      "the field is still open and focused",
      s.open && s.active === "input" && s.signatures.length === 3,
      s,
    );

    // 8. Narrow window: nothing runs off the side.
    window.setContentSize(340, 600);
    s = await settle();
    await shot("narrow");
    check("no horizontal overflow at 340 px", s.overflow <= 0, s.overflow);
    window.setContentSize(900, 600);

    // 9. Escape closes the field, returns focus and leaves the receipt.
    const navigated = s.receipt;
    key("Escape");
    s = await until((x) => !x.open, "the field to close");
    check(
      "Escape hides the field and its signatures",
      s.signatures.length === 0 && s.value === "",
      s,
    );
    check(
      "Escape returns focus to where it was",
      s.active === "tab-timeline",
      s.active,
    );
    check(
      "the receipt stays after Escape",
      s.receipt === navigated && s.cue === `Actions · ${CHORD}`,
      s,
    );

    // 10. Dispose removes everything, the listener included.
    await page("window.demo.dispose()");
    s = await snapshot();
    check("dispose removes the surface", !s.mounted && s.controls === 0, s);
    chord();
    s = await settle();
    check(
      "the chord does nothing after dispose",
      !s.mounted && !s.open && s.active === "tab-timeline",
      s,
    );

    // 11. A branded cue.
    await page('window.demo.mount("Actions for Skydive")');
    s = await snapshot();
    check(
      "branded cue",
      s.cue === `Actions for Skydive · ${CHORD}` && !s.open,
      s.cue,
    );
    await page('window.demo.mount("Shortcut for Skydive")');
    s = await snapshot();
    check(
      "a second brand, and one surface only",
      s.cue === `Shortcut for Skydive · ${CHORD}` && s.controls === 1,
      s,
    );
    chord();
    s = await until((x) => x.open && x.active === "input", "the branded field");
    check(
      "the branded surface opens on the same chord",
      s.signatures.length === 3,
      s.signatures,
    );
    key("Escape");
    s = await until((x) => !x.open, "the branded field to close");
    check("and closes on Escape", s.active === "tab-timeline", s.active);

    // 12. What the page could reach.
    check("renderer has no Node", s.node === "undefined/undefined", s.node);
    check("no WebMCP in the page", s.modelContext === false, s.modelContext);

    // Add a separate catalog with maximum-size signatures and controllable pending actions.
    // Bundle the built SDK into the same temporary, sandboxed fixture directory.
    const directory = dirname(fileURLToPath(contents.getURL()));
    const testPage = join(directory, "surface-test.html");
    await build({
      entryPoints: [fileURLToPath(new URL("surface-test.mjs", import.meta.url))],
      bundle: true,
      format: "iife",
      platform: "browser",
      target: "chrome120",
      outfile: join(directory, "surface-test.js"),
      logLevel: "silent",
    });
    await writeFile(testPage, `<!doctype html>
      <meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="stylesheet" href="app.css">
      <main class="app"><header></header><div class="work"></div>
      <footer class="status"><div id="primary"></div><div id="secondary"></div></footer>
      </main><script src="surface-test.js"></script>`);
    window.setContentSize(375, 420);
    await window.loadFile(testPage);
    for (const outcome of await page("window.runSurfaceChecks()"))
      check(outcome.name, outcome.ok, outcome.detail);
    check(
      "nothing outside the demo folder was requested",
      blocked.length === 0,
      blocked,
    );
  } catch (error) {
    failures += 1;
    console.log(`not ok ${step + 1} - ${error.message}`);
  }
  console.log(
    failures === 0
      ? `\nCommands demo: all ${step} checks passed`
      : `\nCommands demo: ${failures} failed`,
  );
  return failures;
}
