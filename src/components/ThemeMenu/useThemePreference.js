import { useEffect, useState } from "react";
import {
  readStoredTheme,
  themeStorageKey,
  writeStoredTheme,
} from "../../theme-preference.js";

export default function useThemePreference() {
  const [theme, setTheme] = useState(() => readStoredTheme());

  useEffect(() => {
    function refresh(event) {
      if (
        event.type === "pageshow" ||
        !event.key ||
        event.key === themeStorageKey
      ) {
        setTheme(readStoredTheme());
      }
    }
    window.addEventListener("storage", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);

  function changeTheme(nextTheme) {
    setTheme(nextTheme);
    writeStoredTheme(nextTheme);
  }
  return [theme, changeTheme];
}
