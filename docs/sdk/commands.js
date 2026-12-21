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
export const COMMAND_LIMITS = Object.freeze({
    actions: 16,
    inputs: 4,
    titleLength: 60,
    receiptLength: 200,
    commandLength: 128,
    targetLength: 512,
    magnitude: 1_000_000_000,
});
const NAME = /^[a-z][a-z0-9]{0,15}$/;
const INPUT_NAME = /^[a-z][a-z0-9_]{0,23}$/;
const UNIT = /^[A-Za-z%]{1,8}$/;
const COMMAND = /^([a-z][a-z0-9]{0,15})\(([^()]*)\)$/;
const INTEGER = /^-?(?:0|[1-9][0-9]{0,9})$/;
// Printable, single line: no C0/C1 controls, no line or paragraph separators, no bidi overrides.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
function isPlainObject(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}
function onlyKeys(value, allowed) {
    return Reflect.ownKeys(value).every((key) => typeof key === "string" && allowed.includes(key));
}
function ownData(value, key) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && !("value" in descriptor))
        invalid("accessor");
    return descriptor?.value;
}
function isSignalAborted(signal) {
    // The platform getter checks the native brand, including signals from another window.
    try {
        return Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted").get.call(signal);
    }
    catch {
        return invalid("signal");
    }
}
function safeLine(value, max) {
    return (typeof value === "string" &&
        value.length > 0 &&
        value.length <= max &&
        value.trim() === value &&
        !UNSAFE.test(value));
}
function invalid(what) {
    throw new TypeError(`Invalid action: ${what}`);
}
function validate(action) {
    if (!isPlainObject(action))
        invalid("not an object");
    if (!onlyKeys(action, ["name", "title", "kind", "input", "run"]))
        invalid("unknown key");
    const name = ownData(action, "name");
    const title = ownData(action, "title");
    const kind = ownData(action, "kind");
    const input = ownData(action, "input");
    const run = ownData(action, "run");
    if (typeof name !== "string" || !NAME.test(name))
        invalid("name");
    if (!safeLine(title, COMMAND_LIMITS.titleLength) || title.includes("·"))
        invalid("title");
    if (kind !== "preview" && kind !== "read" && kind !== "navigate")
        invalid("kind");
    if (typeof run !== "function")
        invalid("run");
    const fields = [];
    if (input !== undefined) {
        if (!isPlainObject(input))
            invalid("input");
        const keys = Reflect.ownKeys(input);
        if (keys.length > COMMAND_LIMITS.inputs)
            invalid("too many inputs");
        for (const key of keys) {
            if (typeof key !== "string" || !INPUT_NAME.test(key))
                invalid("input name");
            const spec = ownData(input, key);
            if (!isPlainObject(spec) || !onlyKeys(spec, ["type", "minimum", "maximum", "unit"]))
                invalid("input schema");
            const type = ownData(spec, "type");
            const minimum = ownData(spec, "minimum");
            const maximum = ownData(spec, "maximum");
            const unit = ownData(spec, "unit");
            if (type !== "integer")
                invalid("input type");
            for (const bound of [minimum, maximum]) {
                if (!Number.isSafeInteger(bound) || Math.abs(bound) > COMMAND_LIMITS.magnitude)
                    invalid("input bound");
            }
            if (minimum > maximum)
                invalid("input range");
            if (unit !== undefined && (typeof unit !== "string" || !UNIT.test(unit)))
                invalid("input unit");
            fields.push(Object.freeze({ name: key, minimum: minimum, maximum: maximum, ...(unit === undefined ? {} : { unit: unit }) }));
        }
    }
    return Object.freeze({ name, title, kind, fields: Object.freeze(fields), run: run });
}
function range({ minimum, maximum, unit }) {
    const span = minimum < 0 || maximum < 0 ? `${minimum} to ${maximum}` : `${minimum}–${maximum}`;
    return `integer ${span}${unit ? ` ${unit}` : ""}`;
}
function signature(entry) {
    const head = `${entry.title} · ${entry.name}(${entry.fields.map((f) => f.name).join(", ")})`;
    if (entry.fields.length === 0)
        return head;
    if (entry.fields.length === 1)
        return `${head} · ${range(entry.fields[0])}`;
    return `${head} · ${entry.fields.map((f) => `${f.name} ${range(f)}`).join(", ")}`;
}
function readTarget(target) {
    let value;
    try {
        value = target();
    }
    catch {
        return null;
    }
    return typeof value === "string" && value.length > 0 && value.length <= COMMAND_LIMITS.targetLength ? value : null;
}
const fail = (message) => Promise.reject(new Error(message));
const closedSession = (message) => Object.freeze({ signatures: Object.freeze([]), submit: () => fail(message), close() { } });
export function createCommands(host) {
    if (!isPlainObject(host))
        throw new TypeError("Invalid host: target");
    const target = ownData(host, "target");
    if (typeof target !== "function")
        throw new TypeError("Invalid host: target");
    const getTarget = target.bind(host);
    const entries = new Map();
    const registrationListeners = new Map();
    let epoch = 0;
    let disposed = false;
    let live;
    let inflight;
    function invalidate() {
        epoch += 1;
        const session = live;
        live = undefined;
        session?.close();
        inflight?.abort();
    }
    function registerAction(action, options) {
        if (disposed)
            throw new Error("Commands disposed");
        if (options !== undefined && (!isPlainObject(options) || !onlyKeys(options, ["signal"])))
            invalid("options");
        const signal = options === undefined ? undefined : ownData(options, "signal");
        const alreadyAborted = signal !== undefined && isSignalAborted(signal);
        const entry = validate(action);
        if (entries.has(entry.name))
            throw new Error("Duplicate action");
        if (entries.size >= COMMAND_LIMITS.actions)
            throw new Error("Too many actions");
        if (alreadyAborted)
            return () => { };
        const unregister = () => {
            registrationListeners.get(entry)?.();
            registrationListeners.delete(entry);
            if (entries.get(entry.name) !== entry)
                return;
            entries.delete(entry.name);
            invalidate();
        };
        if (signal !== undefined) {
            EventTarget.prototype.addEventListener.call(signal, "abort", unregister, { once: true });
            registrationListeners.set(entry, () => EventTarget.prototype.removeEventListener.call(signal, "abort", unregister));
        }
        entries.set(entry.name, entry);
        invalidate();
        return unregister;
    }
    function open() {
        if (disposed)
            return closedSession("Commands closed");
        invalidate();
        const target = readTarget(getTarget);
        if (target === null)
            return closedSession("No target");
        const mine = epoch;
        // The catalog as it was shown: a name means what its signature said when the session opened.
        const catalog = new Map(entries);
        const signatures = Object.freeze([...catalog.values()].map(signature));
        let used = false;
        let pending = false;
        let controller;
        const current = () => !disposed && epoch === mine && readTarget(getTarget) === target;
        const session = Object.freeze({
            signatures,
            close() {
                used = true;
                catalog.clear();
                controller?.abort();
                if (live === handle)
                    live = undefined;
            },
            async submit(text) {
                if (used)
                    throw new Error(pending ? "Busy" : "Session closed");
                used = true;
                if (inflight && !inflight.signal.aborted)
                    throw new Error("Busy");
                if (!current())
                    throw new Error("Target changed");
                if (typeof text !== "string" || text.length > COMMAND_LIMITS.commandLength)
                    throw new Error("Malformed command");
                const match = COMMAND.exec(text.trim());
                if (!match)
                    throw new Error("Malformed command");
                const entry = catalog.get(match[1]);
                catalog.clear();
                if (!entry)
                    throw new Error("Unknown command");
                const raw = match[2].trim() === "" ? [] : match[2].split(",").map((part) => part.trim());
                if (raw.length !== entry.fields.length)
                    throw new Error("Wrong number of values");
                const input = Object.create(null);
                entry.fields.forEach((field, index) => {
                    const value = raw[index];
                    const number = INTEGER.test(value) ? Number(value) : NaN;
                    if (!Number.isSafeInteger(number) || number < field.minimum || number > field.maximum) {
                        throw new Error(`${field.name} must be ${range(field)}`);
                    }
                    input[field.name] = number;
                });
                Object.freeze(input);
                controller = new AbortController();
                inflight = controller;
                pending = true;
                const signal = controller.signal;
                // The abort wins even when a handler ignores its signal and never settles.
                let rejectAbort;
                const aborted = new Promise((_, reject) => { rejectAbort = reject; });
                const onAbort = () => rejectAbort(new Error("aborted"));
                signal.addEventListener("abort", onAbort, { once: true });
                try {
                    let receipt;
                    try {
                        receipt = await Promise.race([
                            (async () => entry.run(input, Object.freeze({ target, signal })))(),
                            aborted,
                        ]);
                    }
                    catch {
                        if (signal.aborted)
                            throw new Error("Command cancelled");
                        throw new Error("Command failed");
                    }
                    if (signal.aborted)
                        throw new Error("Command cancelled");
                    if (!current())
                        throw new Error("Target changed");
                    if (!safeLine(receipt, COMMAND_LIMITS.receiptLength))
                        throw new Error("Invalid receipt");
                    return receipt;
                }
                finally {
                    signal.removeEventListener("abort", onAbort);
                    pending = false;
                    if (inflight === controller)
                        inflight = undefined;
                    if (live === handle)
                        live = undefined;
                }
            },
        });
        const handle = { close: session.close };
        live = handle;
        return session;
    }
    return Object.freeze({
        registerAction,
        open,
        invalidate,
        dispose() {
            if (disposed)
                return;
            disposed = true;
            invalidate();
            entries.clear();
            for (const remove of registrationListeners.values())
                remove();
            registrationListeners.clear();
        },
    });
}
