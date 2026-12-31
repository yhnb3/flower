import React, { useEffect } from "react";
import { CalendarDays, ListChecks, Shirt } from "lucide-react";
import "./WorkspaceSwitch.css";

export const workspacePaths = {
  planner: "/",
  studio: "/?view=studio",
  weekly: "/weekly.html",
};

const workspaces = [
  { id: "planner", label: "기존 플래너", Icon: ListChecks },
  { id: "studio", label: "Studio", Icon: Shirt },
  { id: "weekly", label: "주간 플래너", Icon: CalendarDays },
];

export default function WorkspaceSwitch({ active, onNavigate }) {
  useEffect(() => {
    const label = workspaces.find(({ id }) => id === active).label;
    document.title =
      active === "planner" ? "花 Planner" : label + " · 花 Planner";
  }, [active]);

  return (
    <nav className="workspace-switch" aria-label="작업 공간">
      {workspaces.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={active === id}
          onClick={() => {
            if (id !== active) onNavigate(id);
          }}
        >
          <Icon size={17} aria-hidden="true" />
          {label}
        </button>
      ))}
    </nav>
  );
}
