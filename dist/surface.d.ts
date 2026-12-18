/**
 * The screen surface for typed commands: one quiet cue such as `Commands · ⇧⌘K`, and behind
 * the app-local chord, the current signatures and a single plain text field. Return
 * dispatches, Escape puts focus back, and the app's last receipt stays on screen.
 *
 * Browser-safe. No imports, no networking, no eval, no OS-level shortcut: the chord is a
 * keydown listener on the document that owns `root`, so it works only while this window has
 * the keyboard. Every string reaches the page through `textContent`.
 *
 * It is written against the structure of `createCommands()` from `@parachute/sdk/commands`
 * and imports nothing from it.
 */
export type SurfaceSession = {
    readonly signatures: readonly string[];
    submit(text: string): Promise<string>;
    close(): void;
};
export type SurfaceCommands = {
    open(): SurfaceSession;
};
export type SurfaceOptions = {
    /** The app's element that the surface is added to. Its other children are left alone. */
    root: HTMLElement;
    commands: SurfaceCommands;
    /** The words before the chord: "Commands" by default, or e.g. "Actions for Skydive". */
    label?: string;
};
export type Surface = {
    /** Remove the surface, its listeners and its session. Safe to call twice. */
    dispose(): void;
    /** Call after the target changed or actions were registered: shows fresh signatures. */
    refresh(): void;
};
export declare function mountCommands(options: SurfaceOptions): Surface;
