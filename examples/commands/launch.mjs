// node examples/commands/launch.mjs            opens the demo editor
// node examples/commands/launch.mjs --test     drives it in a hidden window and checks the page
// node examples/commands/launch.mjs --label "Actions for Skydive"
//
// Bundles the renderer against the built SDK (run `npm run build` first; the package
// scripts do), writes it to a temporary folder and starts Electron on that folder. There is
// no web server and nothing is fetched.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import electron from "electron";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const testing = args.includes("--test");
const labelAt = args.indexOf("--label");
const label = labelAt >= 0 ? (args[labelAt + 1] ?? "") : "";
const TEST_LIMIT_MS = 60_000;

const directory = await mkdtemp(join(tmpdir(), "parachute-commands-"));
let code = 1;
try {
  await build({
    entryPoints: [join(here, "renderer.mjs")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "chrome120",
    outfile: join(directory, "app.js"),
    logLevel: "warning",
  });
  await copyFile(join(here, "index.html"), join(directory, "index.html"));
  await copyFile(join(here, "app.css"), join(directory, "app.css"));

  // A shell that sets ELECTRON_RUN_AS_NODE would make the Electron binary run main.mjs as
  // plain Node, with no app to import.
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  if (testing) env.PARACHUTE_COMMANDS_TEST = "1";
  else delete env.PARACHUTE_COMMANDS_TEST;
  if (label) env.PARACHUTE_COMMANDS_LABEL = label;
  else delete env.PARACHUTE_COMMANDS_LABEL;

  const child = spawn(electron, [join(here, "main.mjs"), directory], {
    env,
    stdio: "inherit",
  });
  const stop = (signal) => child.kill(signal);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  let timedOut = false;
  const timer = testing
    ? setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, TEST_LIMIT_MS)
    : undefined;
  const [exit, signal] = await Promise.race([
    once(child, "exit"),
    once(child, "error").then(([error]) => {
      throw error;
    }),
  ]);
  clearTimeout(timer);
  process.off("SIGINT", stop);
  process.off("SIGTERM", stop);
  if (timedOut)
    console.error(`Commands test timed out after ${TEST_LIMIT_MS / 1000} s`);
  else if (signal && testing) console.error(`Electron ended on ${signal}`);
  // Closing the demo window by a signal (Ctrl-C) is an ordinary way to end it.
  code = exit ?? (testing ? 1 : 0);
} catch (error) {
  console.error(error);
} finally {
  await rm(directory, { recursive: true, force: true });
}
process.exit(code);
