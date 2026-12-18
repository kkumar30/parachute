import { app, BrowserWindow, session } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Electron main for the commands demo. The renderer is sandboxed, has no Node, no preload
// and no IPC, and may load only the files the launcher built. Nothing here is a global
// shortcut: the chord is the page's own keydown listener.

const directory = process.argv[2];
const testing = process.env.PARACHUTE_COMMANDS_TEST === "1";
const label = process.env.PARACHUTE_COMMANDS_LABEL || "";

if (!directory) {
  console.error("Run examples/commands/launch.mjs instead of this file.");
  app.exit(2);
}

app.setPath("userData", join(directory, "profile"));
if (testing) {
  // The test never shows a window, takes the Dock or becomes the active app.
  app.dock?.hide();
  try {
    app.setActivationPolicy?.("prohibited");
  } catch {
    // Not macOS.
  }
}

app.on("window-all-closed", () => app.quit());

app.whenReady().then(async () => {
  const allowed = pathToFileURL(directory).href.replace(/\/?$/, "/");
  const blocked = [];
  const partition = session.fromPartition("parachute-commands-demo");
  partition.setPermissionRequestHandler((_contents, _permission, answer) =>
    answer(false),
  );
  partition.webRequest.onBeforeRequest((details, answer) => {
    const ok =
      details.url.startsWith(allowed) || details.url.startsWith("devtools://");
    if (!ok) blocked.push(details.url);
    answer({ cancel: !ok });
  });

  const window = new BrowserWindow({
    width: 900,
    height: 600,
    minWidth: 340,
    minHeight: 420,
    show: false,
    title: "Parachute · Commands demo",
    webPreferences: {
      session: partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());

  const query = {
    ...(label ? { label } : {}),
    ...(testing ? { test: "1" } : {}),
  };
  try {
    await window.loadFile(join(directory, "index.html"), { query });
    if (!testing) {
      window.show();
      return;
    }
    const { run } = await import("./test.mjs");
    const failures = await run(window, { blocked });
    app.exit(failures === 0 ? 0 : 1);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
