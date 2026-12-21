# React starter

Install the SDK in a React + TypeScript project.

```sh
npm install https://github.com/kkumar30/parachute/releases/download/v0.3.0/parachute-sdk-0.3.0.tgz
```

Copy [CommandExample.tsx](./CommandExample.tsx) into your app and render `<CommandExample />`. Press the shortcut shown beside the dot in the component, type `view()`, and press Return. This changes the displayed tab.

A command is the action's `name` and its values in parentheses: `view()` here, or `skip(750)` for an action named `skip` with one integer input. The name is the same every time.

The effect mounts one command surface into a DOM node owned by React. The cleanup disposes both the surface and its registry so React Strict Mode can run setup again. Mount once per document. If the app’s selectable target changes, use a fresh target key and invalidate before refreshing the mounted surface.
