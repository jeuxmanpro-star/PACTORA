"use client";

import { useEffect, useState } from "react";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";

type Theme = "light" | "dark";

function readTheme(): Theme {
  const current = document.documentElement.dataset.theme;
  return current === "dark" ? "dark" : "light";
}

export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    setTheme(readTheme());

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleSystemChange = (event: MediaQueryListEvent) => {
      try { if (window.localStorage.getItem("pactora-theme")) return; } catch { /* Storage can be unavailable in private browsing. */ }
      const next: Theme = event.matches ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      setTheme(next);
    };

    media.addEventListener("change", handleSystemChange);
    return () => media.removeEventListener("change", handleSystemChange);
  }, []);

  function toggleTheme() {
    const next: Theme = theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { window.localStorage.setItem("pactora-theme", next); } catch { /* Keep the current-page choice if persistence is unavailable. */ }
    setTheme(next);
  }

  return (
    <button className="workspace-theme-switch" data-glass-host type="button" onClick={toggleTheme} aria-label={theme === "light" ? "Activer le mode sombre" : "Activer le mode clair"} aria-pressed={theme === "dark"}>
      <GlassLayer material="clear" tint={0.18} blur={7} swell={true} pull={false} optics={{ borderColor: "rgba(255,255,255,.72)", borderAlpha: 0.28, refraction: 0.85 }} />
      <span aria-hidden="true">{theme === "light" ? "◐" : "☼"}</span>
      {theme === "light" ? "Mode sombre" : "Mode clair"}
    </button>
  );
}
