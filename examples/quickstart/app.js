(() => {
  const root = document.querySelector("#commands");
  const commands = Parachute.createCommands({ target: () => "interview:1" });

  commands.registerAction({
    // The name is the command: this one is typed as skip(750).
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

  const surface = Parachute.mountCommands({ root, commands });
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    surface.dispose();
    commands.dispose();
  });
})();
