import { createCommands } from "@parachute/sdk/commands";
import { mountCommands } from "@parachute/sdk/surface";
import { clips, detectGaps, fingerprint, qualifying } from "./fixture.mjs";

// A small editor. It owns the clips, the selection, the revision counter and the tab.
// Nothing here writes: a preview is a picture of what a cut would leave, there is no
// commit and no approval, and Export Presets is a tab that exports no file.

const SVG = "http://www.w3.org/2000/svg";
const $ = (id) => document.getElementById(id);
const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const library = clips();
const loaded = new Map(
  library.map((clip) => [clip.id, fingerprint(clip.samples)]),
);
const state = {
  clip: library[0],
  generation: 1, // goes up at every selection or revision change, so A→B→A is a new target
  tab: "timeline",
  preview: null,
  measure: null,
};

const target = () =>
  `${state.clip.id}:r${state.clip.revision}:g${state.generation}`;
const where = () => `${state.clip.name} r${state.clip.revision}`;
const intact = (clip) => fingerprint(clip.samples) === loaded.get(clip.id);

// A new six-digit number on every receipt, so a reply can be matched to one command.
function check() {
  const [value] = crypto.getRandomValues(new Uint32Array(1));
  return String(100000 + (value % 900000));
}

function live(context) {
  if (context.target !== target()) throw new Error("Target changed");
  return state.clip;
}

// Three actions with plain, stable names. What is typed is exactly what is registered:
// skip(750), measure(1500), view(). The same text works in every session and on every clip;
// the session it is typed into decides which clip it reaches.
const minimum = { type: "integer", minimum: 100, maximum: 5000, unit: "ms" };
const commands = createCommands({ target });

commands.registerAction({
  name: "skip",
  title: "Preview silence removal",
  kind: "preview",
  input: { minimum_ms: minimum },
  run({ minimum_ms }, context) {
    const clip = live(context);
    state.preview = qualifying(clip, minimum_ms);
    render();
    const { cuts, durationMs } = state.preview;
    return `Preview · ${where()} · ${seconds(minimum_ms)} · ${count(cuts.length, "cut")} · ${seconds(durationMs)} · original ${seconds(clip.durationMs)} ${intact(clip) ? "unchanged" : "CHANGED"} · Check ${check()}`;
  },
});

commands.registerAction({
  name: "measure",
  title: "Measure qualifying silence",
  kind: "read",
  input: { minimum_ms: minimum },
  run({ minimum_ms }, context) {
    state.measure = qualifying(live(context), minimum_ms);
    render();
    const { cuts, removedMs } = state.measure;
    return `Measured · ${where()} · at least ${seconds(minimum_ms)} · ${count(cuts.length, "gap")} · ${seconds(removedMs)} of silence · Check ${check()}`;
  },
});

commands.registerAction({
  name: "view",
  title: "Open Export Presets tab",
  kind: "navigate",
  run(_input, context) {
    live(context);
    state.tab = "export"; // the tab is not part of the target: the clip is the same clip
    render();
    return `Opened Export Presets · ${where()} · no file exported · Check ${check()}`;
  },
});

function retarget(change) {
  change();
  state.generation += 1;
  state.preview = null;
  state.measure = null;
  commands.invalidate();
  surface?.refresh();
  render();
}

function waveform() {
  const { clip, preview } = state;
  const svg = $("waveform");
  const scale = 1000 / clip.durationMs;
  const nodes = [];
  const rect = (name, x, y, width, height) => {
    const node = document.createElementNS(SVG, "rect");
    node.setAttribute("class", name);
    node.setAttribute("x", x.toFixed(2));
    node.setAttribute("y", y.toFixed(2));
    node.setAttribute("width", width.toFixed(2));
    node.setAttribute("height", height.toFixed(2));
    nodes.push(node);
  };
  const gaps = detectGaps(clip.samples);
  const removed = new Set((preview?.cuts ?? []).map((cut) => cut.startMs));
  for (const gap of gaps)
    rect(
      removed.has(gap.startMs) ? "cut" : "gap",
      gap.startMs * scale,
      6,
      gap.lengthMs * scale,
      138,
    );
  const step = clip.durationMs / 200;
  for (let i = 0; i < 200; i++) {
    let peak = 0;
    for (let ms = Math.floor(i * step); ms < (i + 1) * step; ms++)
      peak = Math.max(peak, Math.abs(clip.samples[ms]));
    const height = Math.max(1.5, peak * 124);
    rect("bar", i * 5 + 0.9, 75 - height / 2, 3.2, height);
  }
  svg.replaceChildren(...nodes);
  svg.setAttribute(
    "aria-label",
    `Waveform of ${clip.name}, ${seconds(clip.durationMs)}, with ${count(gaps.length, "silence")}`,
  );

  const marks = [];
  const mark = (text, ms, name) => {
    const node = document.createElement("span");
    node.textContent = text;
    if (name) node.className = name;
    node.style.left = `${(ms / clip.durationMs) * 100}%`;
    marks.push(node);
  };
  for (let ms = 0; ms <= clip.durationMs; ms += 5000)
    mark(`${ms / 1000} s`, ms, "");
  if (clip.durationMs % 5000)
    mark(seconds(clip.durationMs), clip.durationMs, "");
  $("ruler").replaceChildren(...marks);
  for (const gap of gaps) {
    const node = document.createElement("span");
    node.textContent = seconds(gap.lengthMs);
    node.className = removed.has(gap.startMs) ? "length removed" : "length";
    node.style.left = `${((gap.startMs + gap.lengthMs / 2) / clip.durationMs) * 100}%`;
    // After the last tick, so the first and last ticks keep their edge alignment.
    $("ruler").insertBefore(node, $("ruler").lastChild);
  }
}

// Built once, so a focused clip button is still in the page after a render.
const clipButtons = new Map(
  library.map((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.id = `clip-${item.id}`;
    const length = document.createElement("span");
    length.textContent = seconds(item.durationMs);
    button.append(item.name, length);
    button.addEventListener("click", () => {
      if (item !== state.clip) retarget(() => (state.clip = item));
    });
    return [item, button];
  }),
);
$("clips").replaceChildren(...clipButtons.values());

function render() {
  const { clip, preview, measure, tab } = state;
  $("clip-name").textContent = clip.name;
  $("clip-meta").textContent =
    `Revision ${clip.revision} · ${seconds(clip.durationMs)}`;
  for (const name of ["timeline", "export"]) {
    $(`tab-${name}`).setAttribute("aria-selected", String(tab === name));
    $(`panel-${name}`).hidden = tab !== name;
  }
  for (const [item, button] of clipButtons)
    button.setAttribute("aria-pressed", String(item === clip));
  $("original").textContent =
    `${seconds(clip.durationMs)} · ${intact(clip) ? "unchanged" : "changed"}`;
  $("preview").textContent = preview
    ? `${seconds(preview.minimumMs)} · ${count(preview.cuts.length, "cut")} · ${seconds(preview.durationMs)}`
    : "None";
  $("measure").textContent = measure
    ? `At least ${seconds(measure.minimumMs)} · ${count(measure.cuts.length, "gap")} · ${seconds(measure.removedMs)}`
    : "Not measured";
  waveform();
}

$("tab-timeline").addEventListener(
  "click",
  () => ((state.tab = "timeline"), render()),
);
$("tab-export").addEventListener(
  "click",
  () => ((state.tab = "export"), render()),
);
$("new-revision").addEventListener("click", () =>
  retarget(() => (state.clip.revision += 1)),
);

const query = new URLSearchParams(location.search);
let surface;
function mount(label) {
  surface?.dispose();
  surface = mountCommands({
    root: $("commands"),
    commands,
    ...(label ? { label } : {}),
  });
}
mount(query.get("label") ?? undefined);
render();

// The test asks the page to take the surface down and put it back under another name.
if (query.has("test")) {
  window.demo = {
    mount,
    dispose() {
      surface?.dispose();
      surface = undefined;
    },
  };
}
