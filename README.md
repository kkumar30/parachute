# Parachute

**Give AI screen agents a shortcut.** Add Parachute to a web or Electron app. A dot next to **Actions** shows the keyboard shortcut. A screen agent can read it, press the keys and type a command using the same controls a person uses.

[![Without Parachute, the agent searches menus. With Parachute, it opens Actions and enters skip(750) to preview the recording without long pauses.](https://raw.githubusercontent.com/kkumar30/parachute/main/docs/social.png)](https://kkumar30.github.io/parachute/)

**Try it** in the [developer guide](https://kkumar30.github.io/parachute/#developers) or the standalone starter.

1. Press **Shift–Command–K** on macOS or **Ctrl–Shift–K** on Windows and Linux. The app lists each action and its inputs.
2. Type `skip(750)` and press Return. The app previews the interview without pauses of 750 ms or longer. Three cuts shorten it from 20 to 15.6 seconds. The original stays intact.

## Demo and install

[Live demo](https://kkumar30.github.io/parachute/) · [Download a single HTML file](https://github.com/kkumar30/parachute/releases/download/v0.3.0/parachute-quickstart.html) · [Watch the comparison](https://github.com/kkumar30/parachute/releases/download/v0.3.0/parachute-demo.mp4)

[Electron timeline demo](./examples/commands/) · [Browser starter](./examples/quickstart/) · [React starter](./examples/react/)

### Install for a bundled app

```sh
npm install https://github.com/kkumar30/parachute/releases/download/v0.3.0/parachute-sdk-0.3.0.tgz
```

This installs the release from GitHub. Import it as `@parachute/sdk`.

### Run without npm or a server

Download [the standalone HTML starter](https://github.com/kkumar30/parachute/releases/download/v0.3.0/parachute-quickstart.html) and open it in your browser. The one file works offline. To see the scripts separately, download the [source archive](https://github.com/kkumar30/parachute/archive/refs/tags/v0.3.0.zip), extract it, and double-click `examples/quickstart/index.html`. Keep the archive’s directory structure so the starter can load its local browser bundle.

For an app that uses classic scripts, download [the standalone browser bundle](https://github.com/kkumar30/parachute/releases/download/v0.3.0/parachute.global.js), keep a local copy with your app, and load it before your own script.

```html
<script defer src="./parachute.global.js"></script>
<script defer src="./app.js"></script>
```

In `app.js` use `Parachute.createCommands` and `Parachute.mountCommands`. The local files are sufficient at runtime.

## Register a command and show the shortcut

Paste this into a browser module in your app. The fixed target is suitable for this single-clip example.

```js
import { createCommands, mountCommands } from "@parachute/sdk";

const root = document.createElement("div");
document.body.append(root);
const commands = createCommands({ target: () => "interview:1" });

commands.registerAction({
  name: "skip",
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

// Show the Actions cue and listen for the shortcut.
const surface = mountCommands({ root, commands });
window.addEventListener("pagehide", (event) => {
  if (event.persisted) return;
  surface.dispose();
  commands.dispose();
  root.remove();
});
```

The root package exports both functions. You can also import the registry from `@parachute/sdk/commands` and the DOM surface from `@parachute/sdk/surface`. Mount one surface per document. Pass `label` to `mountCommands` to customize the cue text or set the CSS variable `--pc-accent` to change the dot color. In a component, dispose the surface and registry when the component unmounts.

### Add a navigation command

Insert this before `mountCommands` in the example above. Type `view()` and press Return. The handler reveals and focuses the Export heading. It writes no file.

```js
const exportSection = document.createElement("section");
exportSection.hidden = true;

const exportHeading = document.createElement("h2");
exportHeading.textContent = "Export";
exportHeading.tabIndex = -1;
exportSection.append(exportHeading);
root.before(exportSection);

commands.registerAction({
  name: "view",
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
- Each command accepts up to four positional integers, with bounds within ±1,000,000,000. Show a unit where relevant. A zero-argument action uses `view()` in the example above. Return a one-line receipt of up to 200 characters, synchronously or as a promise.
- Return `null` when no selection is available. In a real editor, include the window, selection, revision, and a monotonic generation in the target key. On every change, including A → B → A, advance the key, call `commands.invalidate()`, and then call `surface.refresh()`. In-flight handlers receive an abort signal. Check the signal and target before presenting async results.
- App code implements each effect. Use this surface for reads, previews, and navigation. Keep saves, publishing and other consequential changes behind the app’s human approval path. A keystroke alone cannot verify human approval.

### Selection and session behavior

Command names stay the same across sessions and windows. Each call to `commands.open()` binds a single submission to the current target. Opening another session closes the previous one. The mounted surface manages this automatically and clears partial input when refreshed.

Text alone carries no target identity. Entering `skip(750)` again in a new session acts on that session’s selection. For sensitive operations, keep a separate approval step in your app.

## Work on the SDK

```sh
npm ci
npm test
npm run demo:commands
npm run test:commands
```

Run `npm run build` after changing the SDK to rebuild the browser bundle used by the quickstart.

[MIT license](./LICENSE) · [Changelog](./CHANGELOG.md)
