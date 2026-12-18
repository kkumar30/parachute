# React starter

Install the SDK in a React + TypeScript project.

```sh
npm install https://github.com/kkumar30/parachute/releases/download/v0.2.0/parachute-sdk-0.2.0.tgz
```

Copy [CommandExample.tsx](./CommandExample.tsx) into your app and render `<CommandExample />`. Use the shortcut shown in the component, type the current Export alias with empty parentheses, and press Return. This changes the displayed tab.

The effect mounts one command surface into a DOM node owned by React. The cleanup disposes both the surface and its registry so React Strict Mode can run setup again. Mount once per document. If the app’s selectable target changes, use a fresh target key and invalidate before refreshing the mounted surface.
