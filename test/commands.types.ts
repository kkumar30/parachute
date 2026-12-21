import { createCommands, type Commands, type CommandSession } from "@parachute/sdk/commands";

import { mountCommands } from "@parachute/sdk/surface";

const commands: Commands = createCommands({ target: () => null });
commands.registerAction({
  name: "skip",
  title: "Preview silence removal",
  kind: "preview",
  input: { minimum_ms: { type: "integer", minimum: 100, maximum: 5000, unit: "ms" } },
  run: (input, { target, signal }) => {
    const ms: number = input.minimum_ms;
    const key: string = target;
    const aborted: boolean = signal.aborted;
    // @ts-expect-error Only declared inputs exist.
    void input.undeclared;
    return `${ms} ${key} ${aborted}`;
  },
});
commands.registerAction({
  name: "view",
  title: "Open export tab",
  kind: "navigate",
  run: async () => "Export tab open",
});
// @ts-expect-error A commit is not a kind.
commands.registerAction({ name: "save", title: "Save", kind: "commit", run: () => "x" });
// @ts-expect-error Only integer inputs.
commands.registerAction({ name: "n", title: "N", kind: "read", input: { s: { type: "string" } }, run: () => "x" });
// @ts-expect-error A receipt is a string.
commands.registerAction({ name: "r", title: "R", kind: "read", run: () => 5 });
const off: () => void = commands.registerAction(
  { name: "z", title: "Z", kind: "read", run: () => "z" },
  { signal: new AbortController().signal },
);
off();
const session: CommandSession = commands.open();
const lines: readonly string[] = session.signatures;
void lines;
// @ts-expect-error Signatures are read-only.
session.signatures.push("x");
const receipt: Promise<string> = session.submit("skip(750)");
void receipt;

const surface = mountCommands({ root: document.createElement("div"), commands, label: "Editor actions" });
surface.refresh();
surface.dispose();
