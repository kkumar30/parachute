# Changelog

## 0.3.0

- Commands now use the registered name directly. Type `skip(750)` to preview and `view()` to navigate. Regenerate integrations that parsed the old signatures.
- Added a visible Actions cue with a colored dot and platform-specific shortcut.
- Each open session is still bound to one selection and allows one submission. Refresh clears partial input. Entering the same command in a new session applies it to the current selection.
- Added a side-by-side walkthrough and a two-step developer guide.

## 0.2.0

- Added the typed command registry for read, preview, and navigation actions with bounded integer arguments, selection-scoped sessions, cancellation, and receipts.
- Added an app-local keyboard surface with a configurable cue, accessible signatures, one command field, and persistent result text.
- Added a standalone browser quickstart, React example, and Electron timeline demo.
- Added command validation, lifecycle, target invalidation, and Electron demo checks.
