"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark";

export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    const stored = window.localStorage.getItem("pactora-theme");
    const preferred = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const initial: Theme = stored === "dark" || stored === "light" ? stored : preferred;
    setTheme(initial);
    document.documentElement.dataset.theme = initial;
  }, []);

  function toggleTheme() {
    const next: Theme = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("pactora-theme", next);
  }

  return (
    <button className="workspace-theme-switch" type="button" onClick={toggleTheme} aria-label={theme === "light" ? "Activer le mode sombre" : "Activer le mode clair"} aria-pressed={theme === "dark"}>
      <span aria-hidden="true">{theme === "light" ? "◐" : "☼"}</span>
      {theme === "light" ? "Mode sombre" : "Mode clair"}
    </button>
  );
}
