# Parachute

Give people and screen agents typed commands for the current selection in your app. Register a preview, read, or navigation action once. Parachute shows its signature, checks the arguments, and displays the result in the app.

## Demo and install

[Live demo](https://kkumar30.github.io/parachute/) · [Download a single HTML file](https://github.com/kkumar30/parachute/releases/download/v0.2.0/parachute-quickstart.html) · [15-second SDK demo](https://github.com/kkumar30/parachute/releases/download/v0.2.0/parachute-demo.mp4)

[Electron timeline demo](./examples/commands/) · [Browser starter](./examples/quickstart/) · [React starter](./examples/react/)

![Parachute showing a typed preview command and its result](./docs/social.png)

### Install for a bundled app

```sh
npm install https://github.com/kkumar30/parachute/releases/download/v0.2.0/parachute-sdk-0.2.0.tgz
```

With the app focused, press **Shift–Command–K** on macOS or **Ctrl–Shift–K** elsewhere. If the app shows `gaps-ptkrhr(minimum_ms)`, type `gaps-ptkrhr(750)` and press Return. The receipt appears next to the command cue in the app as `Preview: 15.60 s · 3 cuts · Original unchanged`. Use the alias displayed for the active session and selection. Submitting consumes the session, and reopening the field gives you fresh aliases. The input names a registered action and supplies its arguments. The app runs the handler you registered.

### Run without npm or a server

Download [the standalone HTML starter](https://github.com/kkumar30/parachute/releases/download/v0.2.0/parachute-quickstart.html) and open it in your browser. The one file works offline. To see the scripts separately, download the [source archive](https://github.com/kkumar30/parachute/archive/refs/tags/v0.2.0.zip), extract it, and double-click `examples/quickstart/index.html`. Keep the archive’s directory structure so the starter can load its local browser bundle.

For an app that uses classic scripts, download [the standalone browser bundle](https://github.com/kkumar30/parachute/releases/download/v0.2.0/parachute.global.js), keep a local copy with your app, and load it before your own script.

```html
<script defer src="./parachute.global.js"></script>
<script defer src="./app.js"></script>
```

In `app.js` use `Parachute.createCommands` and `Parachute.mountCommands`. The local files are sufficient at runtime.

## Register a command

Paste this into a browser module in your app. The fixed target is suitable for this single-clip example.

```js
import { createCommands, mountCommands } from "@parachute/sdk";

const root = document.createElement("div");
document.body.append(root);
const commands = createCommands({ target: () => "interview:1" });

commands.registerAction({
  name: "gaps",
  title: "Preview silence removal",
  kind: "preview",
  input: {
    minimum_ms: { type: "integer", minimum: 100, maximum: 5000, unit: "ms" },
  },
  run({ minimum_ms }) {
    const gaps = [800, 1400, 2200].filter((gap) => gap >= minimum_ms);
    const removed = gaps.reduce((total, gap) => total + gap, 0);
    return `Preview: ${((20_000 - removed) / 1000).toFixed(2)} s · ${gaps.length} ${gaps.length === 1 ? "cut" : "cuts"} · Original unchanged`;
  },
});

const surface = mountCommands({ root, commands });
window.addEventListener("pagehide", (event) => {
  if (event.persisted) return;
  surface.dispose();
  commands.dispose();
  root.remove();
});
```

The root package exports both functions. You can also import the registry from `@parachute/sdk/commands` and the DOM surface from `@parachute/sdk/surface`. Mount one surface per document. Pass `label` to `mountCommands` to customize the noninteractive cue. In a component, dispose the surface and registry when the component unmounts.

### Add a navigation command

Insert this before `mountCommands` in the example above. Use the current `exporttab` alias with empty parentheses, for example `exporttab-ptkrhr()`. The handler reveals and focuses the Export heading. It writes no file.

```js
const exportSection = document.createElement("section");
exportSection.hidden = true;

const exportHeading = document.createElement("h2");
exportHeading.textContent = "Export";
exportHeading.tabIndex = -1;
exportSection.append(exportHeading);
root.before(exportSection);

commands.registerAction({
  name: "exporttab",
  title: "Open Export",
  kind: "navigate",
  run() {
    exportSection.hidden = false;
    exportHeading.focus();
    return "Export section open";
  },
});
```

### Scope and limits

- Register up to 16 actions per registry. Names start with a lowercase letter and contain only lowercase letters or digits, with at most 16 characters. Titles take up to 60 characters.
- Each command accepts up to four positional integers, with bounds within ±1,000,000,000. Show a unit where relevant. A zero-argument action uses `alias()`. Return a one-line receipt of up to 200 characters, synchronously or as a promise.
- Return `null` when no selection is available. In a real editor, include the window, selection, revision, and a monotonic generation in the target key. On every change, including A → B → A, advance the key, call `commands.invalidate()`, and then call `surface.refresh()`. In-flight handlers receive an abort signal. Check the signal and target before presenting async results.
- App code implements each effect. Use this surface for reads, previews, and navigation. Keep saves, publishing and other consequential changes behind the app’s human approval path. An alias or a keyboard event does not verify who approved an action.

### Where it runs

Use the SDK in a modern browser or an Electron renderer. Automated coverage includes the Electron keyboard flow, typed previews, stale and replayed commands, and opening a tab without writing a file. A separate macOS AppKit prototype produced typed previews and matching Skydive readbacks in hands-on trials. Those trials establish feasibility in that fixture. First-use discovery in fresh agent sessions and HeyClicky behavior are unverified.

## Work on the SDK

```sh
npm ci
npm test
npm run demo:commands
npm run test:commands
```

Run `npm run build` after changing the SDK to rebuild the browser bundle used by the quickstart.

[MIT license](./LICENSE) · [Changelog](./CHANGELOG.md)
