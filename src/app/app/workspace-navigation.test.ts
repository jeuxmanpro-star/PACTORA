import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const navigation = readFileSync(new URL("./workspace-navigation.tsx", import.meta.url), "utf8");

describe("workspace navigation keyboard access", () => {
  it("does not add a redundant tab stop to the navigation landmark", () => {
    expect(navigation).toContain('aria-label="Navigation principale"');
    expect(navigation).not.toContain("tabIndex={0}");
  });

  it("keeps keyboard-focused sidebar items inside the scroll viewport", () => {
    const styles = readFileSync(new URL("../workspace-experience.css", import.meta.url), "utf8");
    expect(styles).toContain(".workspace-navigation {");
    expect(styles).toContain("scroll-padding-block: 14px;");
  });

  it("does not steal slash while an IME composition is active", () => {
    expect(navigation).toContain("event.isComposing");
  });

  it("does not steal slash from editable controls, dialogs or SVG descendants", () => {
    expect(navigation).toContain("target instanceof Element");
    expect(navigation).toContain('input, textarea, select, [role="dialog"], [contenteditable="true"]');
    expect(navigation).toContain("target instanceof HTMLElement && target.isContentEditable");
  });

  it("keeps the search shortcut discoverable and the field programmatically labelled", () => {
    expect(navigation).toContain('aria-keyshortcuts="/"');
    expect(navigation).toContain('htmlFor={searchInputId}');
    expect(navigation).toContain('aria-controls="workspace-navigation-results"');
  });

  it("keeps Escape available for clearing search and closing an open group", () => {
    expect(navigation).toContain('event.key !== "Escape"');
    expect(navigation).toContain("setQuery(\"\")");
    expect(navigation).toContain('closest<HTMLDetailsElement>("details.workspace-nav-group")');
  });


  it("styles navigation counts and disclosure states for dark mode and reduced motion", () => {
    const styles = readFileSync(new URL("../workspace-visual-refresh.css", import.meta.url), "utf8");
    expect(styles).toContain(".workspace-nav-group-count");
    expect(styles).toContain(".workspace-nav-group[open]");
    expect(styles).toContain('html[data-theme="dark"] .workspace-nav-group-count');
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(styles).toContain("@media (forced-colors: active)");
  });

  it("keeps the desktop module list scrollable inside the fixed-height sidebar", () => {
    const styles = readFileSync(new URL("../workspace-visual-refresh.css", import.meta.url), "utf8");
    expect(styles).toContain("@media (min-width: 681px)");
    expect(styles).toContain("overflow-y: auto");
    expect(styles).toContain("max-height: min(760px, calc(100svh - 265px))");
    expect(styles).toContain("overscroll-behavior-y: contain");
    expect(styles).toContain("scrollbar-gutter: stable");
    expect(styles).toContain("@media (max-height: 620px) and (min-width: 681px)");
  });

  it("shows pending feedback inside each Next.js link without disabling prefetch", () => {
    expect(navigation).toContain('import Link, { useLinkStatus } from "next/link"');
    expect(navigation).toContain("function NavigationPendingIndicator()");
    expect(navigation).toContain("const { pending } = useLinkStatus()");
    expect(navigation).toContain('<NavigationPendingIndicator />');
    expect(navigation).not.toContain('prefetch={false}');
  });

  it("keeps the pending indicator layout-stable and motion-aware", () => {
    const styles = readFileSync(new URL("../workspace-visual-refresh.css", import.meta.url), "utf8");
    expect(styles).toContain(".workspace-nav-pending {");
    expect(styles).toContain("flex: 0 0 13px;");
    expect(styles).toContain("110ms forwards");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(styles).toContain("@media (forced-colors: active)");
  });

  it("shows the number of visible modules in each navigation group", () => {
    expect(navigation).toContain('className="workspace-nav-group-count"');
    expect(navigation).toContain("group.items.length + \" modules\"");
    expect(navigation).toContain('className="workspace-nav-group-meta"');
    expect(navigation).toContain('aria-hidden="true">⌄</span>');
  });
});
