// The live demo. The registry is createCommands() and the cue, the field and the inline receipt
// are mountCommands(), both from the published SDK files beside this page. Everything else here
// is the little editor those two are mounted in. Nothing writes: a preview is a picture of what
// a cut would leave.

import { detectGaps, fingerprint, interview, qualifying } from "./clip.js";

const SVG = "http://www.w3.org/2000/svg";
const $ = (id) => document.getElementById(id);
const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const hex = (n) => n.toString(16).padStart(8, "0");

// The same test the surface uses to choose its chord, so the page and the cue agree.
const apple = /mac|iphone|ipad|ipod/i.test(
  navigator.userAgentData?.platform || navigator.platform || "",
);
document.documentElement.dataset.platform = apple ? "mac" : "other";

/* Copy buttons ---------------------------------------------------------------------------- */

const timers = new WeakMap();
let lastMessage = "";

function report(button, ok) {
  const tip = button.nextElementSibling;
  clearTimeout(timers.get(button));
  button.removeAttribute("data-copied");
  button.removeAttribute("data-failed");
  let message = ok ? "Copied" : "Copy failed";
  if (message === lastMessage) message += "\u00A0"; // VoiceOver skips an identical message
  lastMessage = message;
  tip.textContent = "";
  button.setAttribute(ok ? "data-copied" : "data-failed", "");
  requestAnimationFrame(() => (tip.textContent = message));
  timers.set(
    button,
    setTimeout(() => {
      button.removeAttribute("data-copied");
      button.removeAttribute("data-failed");
      tip.textContent = "";
    }, 2000),
  );
}

function legacyCopy(text) {
  const field = Object.assign(document.createElement("textarea"), { value: text });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
  }
}

async function copy(button, target) {
  const text = target.innerText.trim();
  if (!text) return;
  try {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (!legacyCopy(text)) throw new Error("Copy failed");
    }
    report(button, true);
  } catch {
    report(button, false);
  }
}

if ("CommandEvent" in window) {
  // `command` events do not bubble: listen in the capture phase.
  document.addEventListener(
    "command",
    (event) => {
      if (event.command === "--copy") copy(event.source, event.target);
    },
    true,
  );
} else {
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.('button[command="--copy"]');
    if (!button) return;
    const target = document.getElementById(button.getAttribute("commandfor"));
    if (target) copy(button, target);
  });
}

/* The editor ------------------------------------------------------------------------------ */

const clip = interview();
const loaded = fingerprint(clip.samples);
const gaps = detectGaps(clip.samples);
const state = {
  generation: 1, // goes up at every revision change, so the target never repeats
  preview: null,
  receipt: null,
};

const target = () => `${clip.id}:r${clip.revision}:g${state.generation}`;
const where = () => `${clip.name} r${clip.revision}`;
const intact = () => fingerprint(clip.samples) === loaded;

// A new six-digit number on every receipt, so a reply can be matched to one command.
function check() {
  const [value] = crypto.getRandomValues(new Uint32Array(1));
  return String(100000 + (value % 900000));
}

const BARS = 200;
const UNIT = 1000 / BARS;
const barMs = clip.durationMs / BARS;
const peaks = Array.from({ length: BARS }, (_, i) => {
  let peak = 0;
  for (let ms = Math.floor(i * barMs); ms < (i + 1) * barMs; ms++)
    peak = Math.max(peak, Math.abs(clip.samples[ms]));
  return peak;
});

function shape(tag, name, attributes) {
  const node = document.createElementNS(SVG, tag);
  node.setAttribute("class", name);
  for (const [key, value] of Object.entries(attributes))
    node.setAttribute(key, typeof value === "number" ? value.toFixed(2) : value);
  return node;
}

const bar = (index, x) => {
  const height = Math.max(1.5, peaks[index] * 88);
  return shape("rect", "bar", { x: x + 0.9, y: 50 - height / 2, width: UNIT - 1.8, height });
};

function drawOriginal() {
  const scale = 1000 / clip.durationMs;
  const cut = new Set((state.preview?.cuts ?? []).map((gap) => gap.startMs));
  const nodes = gaps.map((gap) =>
    shape("rect", cut.has(gap.startMs) ? "cut" : "gap", {
      x: gap.startMs * scale,
      y: 3,
      width: gap.lengthMs * scale,
      height: 94,
    }),
  );
  for (let i = 0; i < BARS; i++) nodes.push(bar(i, i * UNIT));
  $("original-wave").replaceChildren(...nodes);
  $("original-wave").setAttribute(
    "aria-label",
    `Original waveform, ${seconds(clip.durationMs)}, with silences of ${gaps
      .map((gap) => `${gap.lengthMs} ms at ${seconds(gap.startMs)}`)
      .join(", ")}${cut.size ? `. ${count(cut.size, "silence")} marked to cut in the preview.` : ""}`,
  );

  $("gap-labels").replaceChildren(
    ...gaps.map((gap) => {
      const label = document.createElement("span");
      label.textContent = `${gap.lengthMs} ms`;
      if (cut.has(gap.startMs)) label.className = "is-cut";
      label.style.left = `${((gap.startMs + gap.lengthMs / 2) / clip.durationMs) * 100}%`;
      return label;
    }),
  );
}

function drawPreview() {
  const { preview } = state;
  const wave = $("preview-wave");
  $("preview-empty").hidden = preview !== null;
  $("saved").hidden = !preview || preview.removedMs === 0;
  if (!preview) {
    wave.replaceChildren();
    wave.setAttribute("aria-label", "No preview yet");
    return;
  }
  const scale = 1000 / clip.durationMs;
  const nodes = [];
  let removed = 0;
  let next = 0;
  for (let i = 0; i < BARS; i++) {
    const ms = i * barMs;
    while (next < preview.cuts.length && ms >= preview.cuts[next].startMs + preview.cuts[next].lengthMs) {
      removed += preview.cuts[next].lengthMs;
      const x = (preview.cuts[next].startMs + preview.cuts[next].lengthMs - removed) * scale;
      nodes.push(shape("line", "seam", { x1: x, x2: x, y1: 2, y2: 98 }));
      next += 1;
    }
    const inside = next < preview.cuts.length && ms >= preview.cuts[next].startMs;
    if (!inside) nodes.push(bar(i, (ms - removed) * scale));
  }
  wave.replaceChildren(...nodes);
  wave.setAttribute(
    "aria-label",
    `Preview waveform, ${seconds(preview.durationMs)}, with ${count(preview.cuts.length, "silence")} of at least ${preview.minimumMs} ms removed`,
  );
  const saved = $("saved");
  saved.style.width = `${(preview.removedMs / clip.durationMs) * 100}%`;
  saved.textContent = `−${seconds(preview.removedMs)}`;
  saved.title = `${seconds(preview.removedMs)} shorter than the original`;
}

function drawRuler() {
  const marks = [];
  for (let ms = 0; ms <= clip.durationMs; ms += 5000) {
    const mark = document.createElement("span");
    mark.textContent = `${ms / 1000} s`;
    mark.style.left = `${(ms / clip.durationMs) * 100}%`;
    marks.push(mark);
  }
  $("ruler").replaceChildren(...marks);
}

function field(label, value) {
  const term = document.createElement("dt");
  term.textContent = label;
  const detail = document.createElement("dd");
  detail.textContent = value;
  return [term, detail];
}

function render() {
  const { preview, receipt } = state;
  const original = `${seconds(clip.durationMs)} · ${intact() ? "unchanged" : "CHANGED"}`;
  $("clip-meta").textContent = `${clip.name} · revision ${clip.revision} · ${seconds(clip.durationMs)}`;
  $("original-fact").textContent = `${original} · fingerprint ${hex(fingerprint(clip.samples))}`;
  $("preview-fact").textContent = preview
    ? `at least ${preview.minimumMs} ms · ${count(preview.cuts.length, "cut")} · ${seconds(preview.durationMs)}`
    : "None yet";
  $("r-threshold").textContent = preview ? `${preview.minimumMs} ms` : "—";
  $("r-cuts").textContent = preview ? String(preview.cuts.length) : "—";
  $("r-duration").textContent = preview ? seconds(preview.durationMs) : "—";
  $("r-original").textContent = original;
  $("replay").disabled = !preview;
  $("clear").disabled = !preview;

  $("receipt-empty").hidden = receipt !== null;
  $("receipt-fields").hidden = receipt === null;
  $("receipt-line").hidden = receipt === null;
  if (receipt) {
    $("receipt-fields").replaceChildren(...receipt.fields.flatMap(([label, value]) => field(label, value)));
    $("receipt-line").textContent = receipt.line;
  }
  drawOriginal();
  drawPreview();
}

/* Replay: two playheads at the same speed. The original's jumps each cut. ------------------- */

const still = matchMedia("(prefers-reduced-motion: reduce)");
let frame = 0;

function stopReplay() {
  cancelAnimationFrame(frame);
  $("original-head").hidden = true;
  $("preview-head").hidden = true;
}

function landed() {
  const app = $("app");
  app.classList.remove("landed");
  void app.offsetWidth; // restart the CSS animation
  app.classList.add("landed");
}

function replay() {
  stopReplay();
  const { preview } = state;
  if (!preview) return;
  landed();
  if (still.matches) return;
  const heads = [$("original-head"), $("preview-head")];
  for (const head of heads) head.hidden = false;
  const length = preview.durationMs / 5; // five times real speed
  const started = performance.now();
  const step = (now) => {
    const played = Math.min(1, (now - started) / length) * preview.durationMs;
    let source = played;
    for (const gap of preview.cuts) if (source >= gap.startMs) source += gap.lengthMs;
    heads[0].style.left = `${(source / clip.durationMs) * 100}%`;
    heads[1].style.left = `${(played / clip.durationMs) * 100}%`;
    if (played < preview.durationMs && state.preview === preview) frame = requestAnimationFrame(step);
    else stopReplay();
  };
  frame = requestAnimationFrame(step);
}

/* The SDK --------------------------------------------------------------------------------- */

const root = $("commands");
let sdk = null;
try {
  sdk = await import("../sdk/index.js");
} catch {
  sdk = null;
}

let commands;
let surface;

if (typeof sdk?.createCommands === "function" && typeof sdk?.mountCommands === "function") {
  const minimum = { type: "integer", minimum: 100, maximum: 5000, unit: "ms" };
  commands = sdk.createCommands({ target });

  const live = (context) => {
    if (context.target !== target()) throw new Error("Target changed");
  };

  commands.registerAction({
    name: "gaps",
    title: "Preview silence removal",
    kind: "preview",
    input: { minimum_ms: minimum },
    run({ minimum_ms }, context) {
      live(context);
      const preview = qualifying(clip, minimum_ms);
      const { cuts, durationMs } = preview;
      const number = check();
      const original = `${seconds(clip.durationMs)} ${intact() ? "unchanged" : "CHANGED"}`;
      const line = `Preview · ${where()} · ${minimum_ms} ms · ${count(cuts.length, "cut")} · ${seconds(durationMs)} · original ${original} · Check ${number}`;
      state.preview = preview;
      state.receipt = {
        line,
        fields: [
          ["Action", "Preview silence removal"],
          ["Clip", where()],
          ["Threshold", `${minimum_ms} ms`],
          [
            "Cuts",
            cuts.length
              ? `${cuts.length}: ${cuts.map((gap) => `${gap.lengthMs} ms at ${seconds(gap.startMs)}`).join(", ")}`
              : "0: no silence is that long",
          ],
          ["Preview length", seconds(durationMs)],
          ["Original", original],
          ["Check", number],
        ],
      };
      render();
      replay();
      return line;
    },
  });

  commands.registerAction({
    name: "measure",
    title: "Measure qualifying silence",
    kind: "read",
    input: { minimum_ms: minimum },
    run({ minimum_ms }, context) {
      live(context);
      const { cuts, removedMs } = qualifying(clip, minimum_ms);
      const number = check();
      const line = `Measured · ${where()} · at least ${minimum_ms} ms · ${count(cuts.length, "gap")} · ${seconds(removedMs)} of silence · Check ${number}`;
      state.receipt = {
        line,
        fields: [
          ["Action", "Measure qualifying silence"],
          ["Clip", where()],
          ["Threshold", `${minimum_ms} ms`],
          ["Gaps", String(cuts.length)],
          ["Silence", seconds(removedMs)],
          ["Check", number],
        ],
      };
      render();
      return line;
    },
  });

  surface = sdk.mountCommands({ root, commands, label: "Actions" });
} else {
  $("sdk-missing").hidden = false;
  $("open").disabled = true;
}

/* The guide beside the editor --------------------------------------------------------------- */

// The button sends the document the chord as a keydown, which is all the surface listens for.
// It does not open, fill or submit anything itself.
$("open").addEventListener("click", () => {
  document.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "K",
      code: "KeyK",
      shiftKey: true,
      metaKey: apple,
      ctrlKey: !apple,
      bubbles: true,
      cancelable: true,
    }),
  );
  root.scrollIntoView({ block: "nearest", behavior: still.matches ? "auto" : "smooth" });
});

const EXAMPLES = [
  ["gaps", 750, "Preview all three cuts from the video"],
  ["gaps", 1000, "The 1400 and 2200 ms silences"],
  ["gaps", 2000, "Only the 2200 ms silence"],
  ["measure", 1000, "Measure silence without changing the preview"],
  ["gaps", 50, "Try a value below the 100 ms minimum"],
];

// The aliases are whatever the surface is showing right now, read from the screen as an
// agent would read them.
function aliases() {
  const panel = root.querySelector('[data-parachute="panel"]');
  const found = new Map();
  if (!panel || panel.hidden) return found;
  for (const node of panel.querySelectorAll(".pc-alias")) {
    const match = /^(([a-z][a-z0-9]*)-[a-z0-9]+)\(/.exec(node.textContent ?? "");
    if (match) found.set(match[2], match[1]);
  }
  return found;
}

let shownAliases = "";
function showExamples() {
  const current = aliases();
  const key = [...current.values()].join(" ");
  if (key === shownAliases) return;
  shownAliases = key;
  $("typed").textContent = "";
  const box = $("examples");
  box.hidden = current.size === 0;
  $("examples-help").textContent =
    current.size === 0
      ? "The aliases are random and change after every attempt, so the examples appear here once the actions are open."
      : "These use the aliases on screen right now. Pick one to put it in the field, or type your own number, then press Return.";
  box.replaceChildren(
    ...EXAMPLES.filter(([name]) => current.has(name)).map(([name, value, note]) => {
      const text = `${current.get(name)}(${value})`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "example";
      const code = document.createElement("code");
      code.textContent = text;
      const caption = document.createElement("span");
      caption.textContent = note;
      button.append(code, caption);
      button.addEventListener("click", () => {
        const input = root.querySelector('[data-parachute="input"]');
        if (!input) return;
        input.value = text;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
        $("typed").textContent = `${text} is in the field. Press Return to send it.`;
      });
      return button;
    }),
  );
}

new MutationObserver(showExamples).observe(root, {
  subtree: true,
  childList: true,
  attributes: true,
  attributeFilter: ["hidden"],
});

$("replay").addEventListener("click", replay);

$("clear").addEventListener("click", () => {
  stopReplay();
  state.preview = null;
  render();
});

// A new revision is a new target: the session ends, a command in flight is cancelled and the
// surface shows fresh aliases. The audio is not touched.
$("revision").addEventListener("click", () => {
  stopReplay();
  clip.revision += 1;
  state.generation += 1;
  state.preview = null;
  commands?.invalidate();
  surface?.refresh();
  render();
});

drawRuler();
render();
