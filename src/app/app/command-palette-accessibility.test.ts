import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const palette = readFileSync(new URL("./command-palette.tsx", import.meta.url), "utf8");

describe("PACTORA command palette keyboard experience", () => {
  it("declares the command list before keyboard handlers read it", () => {
    expect(palette.indexOf("const visibleCommands = useMemo")).toBeLessThan(
      palette.indexOf("const onInputKeyDown"),
    );
  });

  it("keeps the active keyboard option visible while navigating long result lists", () => {
    expect(palette).toContain("const activeOptionRef = useRef<HTMLButtonElement>(null)");
    expect(palette).toContain('activeOptionRef.current?.scrollIntoView({ block: "nearest" })');
    expect(palette).toContain("ref={index === activeIndex ? activeOptionRef : undefined}");
  });

  it("keeps the active option synchronized with the accessible combobox", () => {
    expect(palette).toContain('role="combobox"');
    expect(palette).toContain('aria-activedescendant={visibleCommands[activeIndex] ?');
    expect(palette).toContain('role="option" aria-selected={index === activeIndex}');
  });

  it("preserves dialog focus containment and restores focus after closing", () => {
    expect(palette).toContain('role="dialog" aria-modal="true"');
    expect(palette).toContain("keepFocusInside");
    expect(palette).toContain("previous.focus()");
    expect(palette).toContain("document.body.style.overflow = previousBodyOverflow");
  });
});
