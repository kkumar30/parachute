// Bundled only for the hidden Electron tests. All actions use the real SDK.
import { createCommands } from "@parachute/sdk/commands";
import { mountCommands } from "@parachute/sdk/surface";

const $ = (part) => document.querySelector(`[data-parachute="${part}"]`);
const root = document.getElementById("primary");
const results = [];
const check = (name, ok, detail) => results.push({ name, ok, detail });
const turn = () => new Promise((resolve) => setTimeout(resolve, 0));
const key = (element, name, options = {}) =>
  element.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...options }));
const chord = () => {
  const apple = /mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform);
  key(document.activeElement, "K", { code: "KeyK", shiftKey: true, metaKey: apple, ctrlKey: !apple });
};
const signatures = () => $("signatures").textContent;
const submit = (text) => {
  $("input").value = text;
  key($("input"), "Enter");
};

let target = "window/clip/revision1";
const commands = createCommands({ target: () => target });
const fieldNames = ["first_threshold", "second_threshold", "third_threshold", "fourth_threshold"]
  .map((name) => name.padEnd(24, "x"));
commands.registerAction({
  name: "validatedpreview",
  title: "X".repeat(60),
  kind: "preview",
  input: Object.fromEntries(fieldNames.map((name) => [
    name, { type: "integer", minimum: -1000000000, maximum: 1000000000, unit: "abcdefgh" }
  ])),
  run: () => "Four parameters accepted",
});
const pending = [];
commands.registerAction({
  name: "slow",
  title: "Pending preview",
  kind: "preview",
  run(_input, { signal }) {
    return new Promise((resolve) => pending.push({ resolve, signal }));
  },
});
commands.registerAction({
  name: "gated",
  title: "Delivered later by the host",
  kind: "preview",
  run: () => "Old successful receipt",
});
for (let index = 0; index < 13; index += 1) {
  commands.registerAction({
    name: `read${index}`,
    title: `Inspect item ${index + 1}`,
    kind: "read",
    run: () => ((reads += 1), "Item inspected"),
  });
}

let reads = 0;
let deliver;
const surfaceCommands = {
  open() {
    const session = commands.open();
    return {
      signatures: session.signatures,
      close: () => session.close(),
      async submit(text) {
        const receipt = await session.submit(text);
        // Delay delivery after the underlying SDK has already returned success.
        return text.startsWith("gated(")
          ? new Promise((resolve) => { deliver = () => resolve(receipt); })
          : receipt;
      },
    };
  },
};
const surface = mountCommands({ root, commands: surfaceCommands });

window.runSurfaceChecks = async () => {
  chord();
  const list = $("signatures");
  const first = list.firstElementChild.textContent;
  const expected = [
    "X".repeat(60),
    `validatedpreview(${fieldNames.join(", ")})`,
    fieldNames.map((name) => `${name} integer -1000000000 to 1000000000 abcdefgh`).join(", "),
  ].join(" · ");
  check("all fields, bounds and units of a long valid signature remain visible in full", first === expected, first);
  const bounds = $("input").getBoundingClientRect();
  const initialScroll = list.scrollTop;
  list.scrollTop = list.scrollHeight;
  check(
    "16 signatures scroll without horizontal overflow or pushing the input below the viewport",
    list.childElementCount === 16 && list.scrollTop > initialScroll &&
      bounds.bottom <= innerHeight && bounds.left >= 0 && bounds.right <= innerWidth &&
      list.scrollWidth <= list.clientWidth && document.documentElement.scrollWidth === innerWidth,
    { bounds: bounds.toJSON(), scrollHeight: list.scrollHeight, clientHeight: list.clientHeight },
  );
  submit("validatedpreview(1000000000,-1000000000,12,34)");
  await turn();
  check("the displayed four-parameter action accepts all four values", $("receipt").textContent === "Four parameters accepted");

  submit("slow()");
  $("input").value = "read0(";
  target = "window/clip/revision2";
  commands.invalidate();
  surface.refresh();
  check("refresh empties a half-typed command", $("input").value === "", $("input").value);
  const refreshed = signatures();
  const nextCommand = "slow()";
  submit(nextCommand);
  pending[0].resolve("Cancelled result");
  await turn();
  check(
    "refresh aborts the old submission without changing the new signatures, input, busy state, or receipt",
    pending[0].signal.aborted && pending.length === 2 && signatures() === refreshed &&
      $("input").value === nextCommand && $("input").getAttribute("aria-busy") === "true" &&
      $("error").textContent === "" && $("receipt").textContent === "Four parameters accepted",
  );
  pending[1].resolve("Current receipt");
  await turn();
  check("a new command succeeds immediately after refresh", $("receipt").textContent === "Current receipt");

  submit("slow()");
  key($("input"), "Escape");
  chord();
  const reopened = signatures();
  $("input").value = "new draft";
  pending[2].resolve("Cancelled after Escape");
  await turn();
  check(
    "Escape and reopen isolate an aborted submission from the new session",
    pending[2].signal.aborted && signatures() === reopened && $("input").value === "new draft" &&
      $("error").textContent === "" && $("receipt").textContent === "Current receipt",
  );

  // A host that changes its target and tells nobody: the command typed for the old target
  // is refused, and it is not left in the field one Return away from the new target.
  $("input").value = "";
  target = "window/clip/revision3";
  submit("read0()");
  await turn();
  const refusal = $("error").textContent;
  const left = $("input").value;
  key($("input"), "Enter");
  await turn();
  check(
    "a command typed before an unannounced target change is refused and cleared, and a second Return sends nothing",
    refusal === "Target changed" && left === "" && reads === 0 && $("receipt").textContent === "Current receipt",
    { refusal, left, reads },
  );
  submit("read0()");
  await turn();
  check("the same name typed again for the new target runs", reads === 1 && $("receipt").textContent === "Item inspected");
  submit("slow()");
  pending[3].resolve("Current receipt");
  await turn();

  submit("gated()");
  await turn();
  if (!deliver) throw new Error("The gated command did not reach the SDK");
  key($("input"), "Escape");
  chord();
  const beforeDelivery = signatures();
  $("input").value = "newer draft";
  deliver();
  await turn();
  check(
    "a successful receipt delivered late cannot replace the reopened session state",
    signatures() === beforeDelivery && $("input").value === "newer draft" &&
      $("error").textContent === "" && $("receipt").textContent === "Current receipt",
  );

  const otherRoot = document.getElementById("secondary");
  let duplicateError;
  try {
    mountCommands({ root: otherRoot, commands });
  } catch (error) {
    duplicateError = error.message;
  }
  check("a second mount in the document fails clearly", /dispose the existing surface/.test(duplicateError));
  surface.dispose();
  const nextSurface = mountCommands({ root: otherRoot, commands });
  chord();
  check(
    "the document chord works after disposing and remounting",
    document.querySelectorAll(".pc-panel:not([hidden])").length === 1 && !$("panel").hidden,
  );
  nextSurface.dispose();
  commands.dispose();
  return results;
};
