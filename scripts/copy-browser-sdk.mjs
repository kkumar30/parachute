import { copyFile, mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const output = new URL("../docs/sdk/", import.meta.url);
await mkdir(output, { recursive: true });
const license = await readFile(new URL("../LICENSE", import.meta.url), "utf8");
await Promise.all([
  ...["index.js", "commands.js", "surface.js"].map((name) =>
    copyFile(new URL(`../dist/${name}`, import.meta.url), new URL(name, output)),
  ),
  build({
    entryPoints: [fileURLToPath(new URL("../src/index.ts", import.meta.url))],
    outfile: fileURLToPath(new URL("../docs/parachute.global.js", import.meta.url)),
    bundle: true,
    platform: "browser",
    format: "iife",
    globalName: "Parachute",
    target: "es2022",
    minify: true,
    sourcemap: false,
    legalComments: "inline",
    banner: { js: `/*!\n${license.trim()}\n*/` },
  }),
]);
