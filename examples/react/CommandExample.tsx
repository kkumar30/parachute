import { useEffect, useRef, useState } from "react";
import { createCommands, mountCommands } from "@parachute/sdk";

export default function CommandExample() {
  const root = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<"editor" | "export">("editor");

  useEffect(() => {
    if (!root.current) return;

    const commands = createCommands({ target: () => "interview:1" });
    commands.registerAction({
      name: "exporttab",
      title: "Open Export tab",
      kind: "navigate",
      run() {
        setTab("export");
        return "Export tab open · No file written";
      },
    });

    const surface = mountCommands({ root: root.current, commands });
    return () => {
      surface.dispose();
      commands.dispose();
    };
  }, []);

  return (
    <section>
      <h1>Interview</h1>
      <h2>{tab === "editor" ? "Editor" : "Export"}</h2>
      {tab === "export" && <p>No file has been written.</p>}
      <div ref={root} />
    </section>
  );
}
