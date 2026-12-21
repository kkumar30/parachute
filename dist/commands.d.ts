/**
 * Typed screen commands: an app registers preview, read and navigation actions once, and a
 * stock screen agent reads their signatures in an app-local field, types one command and
 * reads the receipt the app prints.
 *
 * Browser-safe. No imports, no networking, no dynamic code, no Node or Electron APIs. Nothing here
 * can commit: an action is a preview, a read or a navigation, and anything that saves stays
 * behind the host's own controls.
 *
 * Command names are plain and stable: `skip(750)` is typed the same way in every session,
 * window and release. A name is not a credential and a keyboard event authenticates nobody.
 * What ties a typed command to what is on screen is the session: it is opened for one target,
 * takes one attempt, and is refused once the target, the catalog or the session has changed.
 */
export type ActionKind = "preview" | "read" | "navigate";
export type IntegerInput = {
    readonly type: "integer";
    readonly minimum: number;
    readonly maximum: number;
    readonly unit?: string;
};
export type ActionContext = {
    readonly target: string;
    readonly signal: AbortSignal;
};
export type Action<I extends Record<string, IntegerInput> = Record<string, IntegerInput>> = {
    /** 1–16 characters, a–z then a–z or 0–9. Typed exactly as registered, e.g. `skip` → `skip(750)`. */
    name: string;
    /** What a reader sees first, e.g. "Preview silence removal". 1–60 printable characters. */
    title: string;
    kind: ActionKind;
    /** At most 4 integer values, in the order they are typed. */
    input?: I;
    /** Trusted host code. Returns the receipt: 1–200 characters on one line. */
    run: (input: Readonly<{
        [K in keyof I]: number;
    }>, context: ActionContext) => string | Promise<string>;
};
export type CommandSession = {
    /** One line per action, e.g. `Preview silence removal · skip(minimum_ms) · integer 100–5000 ms`. */
    readonly signatures: readonly string[];
    /** Resolves the receipt, or rejects with a short safe message. Single use: open a new session after any attempt. */
    submit(text: string): Promise<string>;
    close(): void;
};
export type Commands = {
    registerAction<I extends Record<string, IntegerInput>>(action: Action<I>, options?: {
        signal?: AbortSignal;
    }): () => void;
    open(): CommandSession;
    /** Call at every focus, selection, revision or window change. Ends the session and aborts any command in flight. */
    invalidate(): void;
    dispose(): void;
};
export type CommandsHost = {
    /**
     * Opaque, non-repeating key for the current window, clip, revision and selection
     * generation. It must change on A→B→A. Null when nothing can be acted on.
     */
    target: () => string | null;
};
export declare const COMMAND_LIMITS: Readonly<{
    actions: 16;
    inputs: 4;
    titleLength: 60;
    receiptLength: 200;
    commandLength: 128;
    targetLength: 512;
    magnitude: 1000000000;
}>;
export declare function createCommands(host: CommandsHost): Commands;
