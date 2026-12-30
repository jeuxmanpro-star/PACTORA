"use client";

import { useEffect, useState } from "react";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";

/**
 * Keep the refractive canvas off touch-first devices: the CSS material remains visible,
 * while avoiding a costly full-page WebGL snapshot on phones and tablets.
 */
export function AuthGlassLayer() {
  const [touchFirst, setTouchFirst] = useState(true);

  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setTouchFirst(query.matches || navigator.maxTouchPoints > 0);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return (
    <GlassLayer
      material="clear"
      tint={0.12}
      blur={2}
      swell={false}
      pull={false}
      disabled={touchFirst}
      optics={{
        bendMode: "bezel",
        refraction: 1.15,
        dispersion: 0.24,
        rimShine: 0.34,
        light: 1.05,
        rim: 1.05,
        bevel: 1.05,
      }}
    />
  );
}
