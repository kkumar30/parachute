# Add Parachute to an existing app

Give a screen agent one useful shortcut in this app. Work in the user's project and follow its conventions. Parachute runs inside a web page or an Electron renderer. If this project has no browser DOM, explain the limitation before making changes.

## Pick one task

Use the user's requested feature, or find one existing multi-step task you can safely turn into a read, preview or navigation command. Reuse the app's own logic and permission checks. Keep saves, sends, purchases, publishing and destructive changes behind the app's existing human approval flow. A command typed by an agent cannot prove human approval.

## Install the SDK

Check existing dependencies first. For a bundled app, use its package manager to install this [v0.3.0 release](https://github.com/kkumar30/parachute/releases/tag/v0.3.0). For npm, run

```sh
npm install https://github.com/kkumar30/parachute/releases/download/v0.3.0/parachute-sdk-0.3.0.tgz
```

Import from `@parachute/sdk`. For a classic script app, keep a local copy of the [browser bundle](https://github.com/kkumar30/parachute/releases/download/v0.3.0/parachute.global.js) and use the global `Parachute`. No agent plugin, MCP server or API key is required.

## Wire it into the app

1. Read the [SDK guide](https://github.com/kkumar30/parachute/tree/v0.3.0#register-a-command-and-show-the-shortcut) and the closest example for [React](https://github.com/kkumar30/parachute/blob/v0.3.0/examples/react/CommandExample.tsx), [Electron](https://github.com/kkumar30/parachute/blob/v0.3.0/examples/commands/renderer.mjs) or [plain JavaScript](https://github.com/kkumar30/parachute/blob/v0.3.0/examples/quickstart/app.js).
2. Use `createCommands({ target })`. Return an opaque string identifying the current window, relevant selection and revision, with a generation that increases on every target change. Return null when there is no valid target.
3. Call `commands.registerAction({ name, title, kind, input, run })`. Use a short lowercase name, a clear task title, and kind `read`, `preview` or `navigate`. Omit input for zero arguments. Otherwise define up to four bounded integer fields in call order with units where appropriate. In `run(input, { target, signal })`, invoke the real feature and return a one-line result under 200 characters. Check the signal and target before presenting async results.
4. Mount `const surface = mountCommands({ root, commands })` once per document in a visible toolbar or app shell. Keep the Actions label and keyboard hint legible. On target changes update the key, call `commands.invalidate()` then `surface.refresh()`. Dispose the surface and registry on unmount.

## Verify the feature

Run the app's checks. In the running app, press Shift+Command+K on Mac or Ctrl+Shift+K elsewhere, type the new command, and press Return. Check the actual result and receipt, invalid input, Escape and selection changes during entry. Confirm that a preview leaves the original untouched. Report exactly what changed, the working command, what you tested and anything you could not verify.
