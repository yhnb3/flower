import React from "react";
import { createRoot } from "react-dom/client";
import { workspacePaths } from "../components/WorkspaceSwitch/WorkspaceSwitch.jsx";
import useThemePreference from "../components/ThemeMenu/useThemePreference.js";
import Weekly from "./Weekly.jsx";

function StandaloneWeekly() {
  const [theme, changeTheme] = useThemePreference();
  return (
    <Weekly
      theme={theme}
      onThemeChange={changeTheme}
      onNavigate={(id) => window.location.assign(workspacePaths[id])}
    />
  );
}

if (import.meta.env.VITE_USE_LOCAL_PLANNER === "true") {
  createRoot(document.getElementById("root")).render(<StandaloneWeekly />);
} else {
  // Direct visits use the same Clerk gate and account as in-app navigation.
  import("../main.jsx");
}
