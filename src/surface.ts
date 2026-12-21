/**
 * The screen surface for typed commands: one visible cue, a small bright dot and
 * `Actions · ⇧⌘K` (`Actions · Ctrl+Shift+K` off Apple platforms), and behind the app-local
 * chord, the current signatures and a single plain text field. A command is typed as its
 * signature shows it, e.g. `skip(750)`. Return dispatches, Escape puts focus back, and the
 * app's last receipt stays on screen.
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

export type SurfaceCommands = { open(): SurfaceSession };

export type SurfaceOptions = {
  /** The app's element that the surface is added to. Its other children are left alone. */
  root: HTMLElement;
  commands: SurfaceCommands;
  /** The words before the chord: "Actions" by default, or e.g. "Actions for Skydive". */
  label?: string;
};

export type Surface = {
  /** Remove the surface, its listeners and its session. Safe to call twice. */
  dispose(): void;
  /**
   * Call after the target changed or actions were registered: shows the current signatures
   * and empties the field, so text typed for one target is never sent to another.
   */
  refresh(): void;
};

const DEFAULT_LABEL = "Actions";
const MAX_LABEL = 48;
const MAX_LINE = 240;
// Four maximum-length fields and their bounds can make a 460-character signature.
const MAX_SIGNATURE = 512;
const MAX_COMMAND = 128;
// C0/C1 controls, line and paragraph separators, bidi overrides and isolates.
const UNSAFE =
  /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;

const CSS = `
.pc-commands{display:grid;gap:6px;min-width:0;max-width:100%;font:inherit;color:inherit;line-height:1.35;text-align:start}
.pc-bar{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 14px;min-width:0}
.pc-cue{flex:0 1 auto;min-width:0;max-width:100%;font-size:.85em;overflow-wrap:anywhere;cursor:default;user-select:none;-webkit-user-select:none}
.pc-dot{display:inline-block;box-sizing:border-box;width:.55em;height:.55em;margin-inline-end:.55em;border-radius:50%;vertical-align:.06em;background:var(--pc-accent,#ff5a36);box-shadow:0 0 0 .2em color-mix(in srgb,var(--pc-accent,#ff5a36) 28%,transparent)}
.pc-label{font-weight:600}
.pc-chord{font:inherit;font-variant-numeric:tabular-nums;white-space:nowrap;padding:.05em .4em;border:1px solid color-mix(in srgb,currentColor 30%,transparent);border-radius:.4em}
@media (forced-colors:active){.pc-dot{background:Highlight;box-shadow:none;forced-color-adjust:none}}
.pc-receipt{flex:1 1 16ch;min-width:0;font-size:.85em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.pc-receipt:empty,.pc-error:empty{display:none}
.pc-panel{display:grid;gap:6px;min-width:0;padding:8px 10px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:8px;background:color-mix(in srgb,currentColor 4%,transparent)}
.pc-panel[hidden]{display:none}
.pc-signatures{display:grid;gap:2px;min-width:0;max-height:min(28vh,12rem);overflow:auto;overscroll-behavior:contain;margin:0;padding:0;list-style:none;font-size:.85em;font-variant-numeric:tabular-nums}
.pc-signatures li{min-width:0;overflow-wrap:anywhere}
.pc-call,.pc-input{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.pc-call{display:inline-block;max-width:100%;font-size:.95em;font-weight:600}
.pc-range,.pc-empty{opacity:.75}
.pc-empty{margin:0;font-size:.85em}
.pc-input{box-sizing:border-box;width:100%;min-width:0;margin:0;padding:4px 8px;font-size:.95em;line-height:1.4;color:inherit;background:color-mix(in srgb,currentColor 3%,transparent);border:1px solid color-mix(in srgb,currentColor 32%,transparent);border-radius:6px}
.pc-input::placeholder{color:inherit;opacity:.55}
.pc-input:focus-visible{outline:2px solid Highlight;outline:2px solid AccentColor;outline-offset:1px}
.pc-input[aria-busy="true"]{opacity:.7}
.pc-error{margin:0;font-size:.85em;color:color-mix(in srgb,#d92d20 78%,currentColor);overflow-wrap:anywhere}
`;

// Refusals of `createCommands()` that mean the target or the session went away.
const STALE = new Set([
  "Target changed",
  "Session closed",
  "Command cancelled",
  "No target",
  "Commands closed",
]);

type StyleHome = Document | ShadowRoot;
const styles = new WeakMap<StyleHome, { count: number; remove(): void }>();

function addStyles(root: HTMLElement): () => void {
  const node = root.getRootNode();
  const doc = root.ownerDocument;
  const home: StyleHome =
    node !== doc && "host" in node ? (node as ShadowRoot) : doc;
  let entry = styles.get(home);
  if (!entry) {
    let remove: () => void;
    const Sheet = doc.defaultView?.CSSStyleSheet;
    try {
      // A constructed sheet is CSSOM, so it works under a style-src that forbids inline styles.
      if (!Sheet || !("adoptedStyleSheets" in home))
        throw new Error("unsupported");
      const sheet = new Sheet();
      sheet.replaceSync(CSS);
      home.adoptedStyleSheets = [...home.adoptedStyleSheets, sheet];
      remove = () => {
        home.adoptedStyleSheets = home.adoptedStyleSheets.filter(
          (item) => item !== sheet,
        );
      };
    } catch {
      const style = doc.createElement("style");
      style.textContent = CSS;
      (home === doc ? (doc.head ?? doc.documentElement) : home).append(style);
      remove = () => style.remove();
    }
    entry = { count: 0, remove };
    styles.set(home, entry);
  }
  entry.count += 1;
  const held = entry;
  return () => {
    held.count -= 1;
    if (held.count === 0) {
      held.remove();
      styles.delete(home);
    }
  };
}

function line(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const text = value.replace(UNSAFE, " ").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function isApple(doc: Document): boolean {
  const nav = doc.defaultView?.navigator as
    (Navigator & { userAgentData?: { platform?: string } }) | undefined;
  return /mac|iphone|ipad|ipod/i.test(
    nav?.userAgentData?.platform || nav?.platform || "",
  );
}

let serial = 0;
const mountedDocuments = new WeakSet<Document>();

export function mountCommands(options: SurfaceOptions): Surface {
  const { root, commands } = options ?? ({} as SurfaceOptions);
  const doc = root?.ownerDocument;
  if (!doc || root.nodeType !== 1 || typeof root.append !== "function")
    throw new TypeError("mountCommands: root must be an element");
  if (!commands || typeof commands.open !== "function")
    throw new TypeError("mountCommands: commands must have open()");
  if (options.label !== undefined && typeof options.label !== "string")
    throw new TypeError("mountCommands: label must be a string");
  if (mountedDocuments.has(doc))
    throw new Error("mountCommands: dispose the existing surface before mounting another in this document");

  const label = line(options.label, MAX_LABEL) || DEFAULT_LABEL;
  const apple = isApple(doc);
  const chord = apple ? "⇧⌘K" : "Ctrl+Shift+K";
  const spoken = apple ? "Shift+Command+K" : chord;
  const id = `pc-${(serial += 1)}`;

  const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    name: string,
    part: string,
  ) => {
    const element = doc.createElement(tag);
    element.className = name;
    element.dataset.parachute = part;
    return element;
  };

  const container = make("div", "pc-commands", "commands");
  const bar = make("div", "pc-bar", "bar");
  // Plain text, not a control: the dot is decoration, and the words say what to press.
  const cue = make("span", "pc-cue", "cue");
  cue.title = `Press ${spoken} to type an action in this window`;
  const dot = make("span", "pc-dot", "dot");
  dot.setAttribute("aria-hidden", "true");
  const name = make("span", "pc-label", "label");
  name.textContent = label;
  const keys = make("kbd", "pc-chord", "chord");
  keys.textContent = chord;
  cue.append(dot, name, " · ", keys);
  const receipt = make("span", "pc-receipt", "receipt");
  receipt.setAttribute("role", "status");
  const panel = make("div", "pc-panel", "panel");
  panel.hidden = true;
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", label);
  const list = make("ul", "pc-signatures", "signatures");
  list.id = `${id}-signatures`;
  const empty = make("p", "pc-empty", "empty");
  empty.hidden = true;
  const input = make("input", "pc-input", "input");
  input.type = "text";
  input.maxLength = MAX_COMMAND;
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("autocorrect", "off");
  input.setAttribute("enterkeyhint", "go");
  input.setAttribute("aria-label", "Command");
  input.setAttribute("aria-keyshortcuts", apple ? "Meta+Shift+K" : "Control+Shift+K");
  input.placeholder = "Type one command, then press Return";
  const error = make("p", "pc-error", "error");
  error.id = `${id}-error`;
  error.setAttribute("role", "alert");
  input.setAttribute("aria-describedby", `${list.id} ${error.id}`);

  bar.append(cue, receipt);
  panel.append(list, empty, input, error);
  container.append(bar, panel);

  let disposed = false;
  let shown = false;
  let busy = false;
  let generation = 0;
  let session: SurfaceSession | undefined;
  let returnTo: Element | null = null;

  function setError(message: string) {
    error.textContent = message;
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }

  function endSession() {
    generation += 1;
    busy = false;
    input.removeAttribute("aria-busy");
    const old = session;
    session = undefined;
    try {
      old?.close();
    } catch {
      // A session that cannot close is already gone.
    }
  }

  /** Replace the session: every attempt and every target gets a session of its own. */
  function renew() {
    endSession();
    let signatures: readonly string[] = [];
    try {
      session = commands.open();
      signatures = Array.isArray(session.signatures) ? session.signatures : [];
    } catch {
      session = undefined;
    }
    const rows = signatures.map((signature) => {
      const item = doc.createElement("li");
      // `Title · name(inputs) · range`: the same characters, with what is typed set apart.
      line(signature, MAX_SIGNATURE)
        .split(" · ")
        .forEach((part, index) => {
          if (index > 0) item.append(" · ");
          const span = doc.createElement("span");
          span.className =
            index === 0 ? "pc-title" : index === 1 ? "pc-call" : "pc-range";
          span.textContent = part;
          item.append(span);
        });
      return item;
    });
    list.replaceChildren(...rows);
    list.scrollTop = 0;
    list.hidden = rows.length === 0;
    empty.hidden = rows.length > 0;
    empty.textContent =
      rows.length > 0 ? "" : "No commands for the current selection.";
  }

  function reveal() {
    if (!shown) {
      shown = true;
      const active = doc.activeElement;
      returnTo =
        active && active !== doc.body && !container.contains(active)
          ? active
          : null;
      setError("");
      panel.hidden = false;
      renew();
    }
    input.focus();
    input.select();
  }

  function conceal() {
    if (!shown) return;
    shown = false;
    const held = panel.contains(doc.activeElement);
    panel.hidden = true;
    endSession();
    list.replaceChildren();
    input.value = "";
    setError("");
    const target = returnTo as (Element & { focus?: () => void }) | null;
    returnTo = null;
    if (!held) return;
    if (target?.isConnected && typeof target.focus === "function")
      target.focus();
    else input.blur();
  }

  async function submit() {
    const text = input.value.trim();
    if (busy || !text) return;
    const submittedGeneration = generation;
    busy = true;
    input.setAttribute("aria-busy", "true");
    setError("");
    let accepted: string | undefined;
    let refused = "";
    try {
      if (!session) throw new Error("No commands for the current selection");
      accepted = line(await session.submit(text), MAX_LINE);
      if (!accepted) throw new Error("Command not accepted");
    } catch (reason) {
      accepted = undefined;
      refused =
        line(reason instanceof Error ? reason.message : "", MAX_LINE) ||
        "Command not accepted";
    }
    if (disposed || generation !== submittedGeneration) return;
    if (accepted !== undefined) {
      // Only an accepted command replaces the receipt; a refused one leaves the last in place.
      receipt.textContent = accepted;
      input.value = "";
    } else if (shown) {
      setError(refused);
      // A command refused because its target or session is gone was typed for something
      // that is no longer there: it must not be one Return away from the next target.
      if (STALE.has(refused)) input.value = "";
      else input.select();
    }
    if (shown) renew();
  }

  function onPanelKey(event: KeyboardEvent) {
    // A Return or Escape that ends an IME composition belongs to the composition.
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      conceal();
    } else if (event.key === "Enter" && event.target === input) {
      event.preventDefault();
      if (
        event.repeat ||
        event.shiftKey ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      void submit();
    }
  }

  function onInput() {
    if (error.textContent) setError("");
  }

  function onDocumentKey(event: KeyboardEvent) {
    if (event.repeat || event.isComposing || event.altKey || !event.shiftKey)
      return;
    if (
      apple ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey
    )
      return;
    if (event.code !== "KeyK" && event.key?.toLowerCase() !== "k") return;
    event.preventDefault();
    reveal();
  }

  const removeStyles = addStyles(root);
  panel.addEventListener("keydown", onPanelKey);
  input.addEventListener("input", onInput);
  doc.addEventListener("keydown", onDocumentKey, true);
  root.append(container);
  mountedDocuments.add(doc);

  return {
    refresh() {
      if (disposed || !shown) return;
      // Whatever was half typed was typed for the target that just went away.
      input.value = "";
      setError("");
      renew();
    },
    dispose() {
      if (disposed) return;
      conceal();
      disposed = true;
      doc.removeEventListener("keydown", onDocumentKey, true);
      panel.removeEventListener("keydown", onPanelKey);
      input.removeEventListener("input", onInput);
      container.remove();
      removeStyles();
      mountedDocuments.delete(doc);
    },
  };
}
