import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const component = readFileSync(new URL("./accord-graph.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./accord-graph.module.css", import.meta.url), "utf8");

describe("PACTORA Accord Graph view", () => {
  it("stays a server-rendered, keyboard-navigable relationship map", () => {
    expect(component).not.toContain('"use client"');
    expect(component).toContain('role="region"');
    expect(component).toContain('tabIndex={0}');
    expect(component).toContain('aria-labelledby="accord-graph-title"');
    expect(component).toContain('aria-label={`${kindLabels[node.kind]}');
    expect(component).toContain('<svg');
  });

  it("makes every graph node a direct link to its source record", () => {
    expect(component).toContain('<a');
    expect(component).toContain('href={node.href}');
    expect(component).toContain("graph.edges.map");
  });

  it("announces omitted records and supports mobile, reduced-motion and forced-colors modes", () => {
    expect(component).toContain("graph.omittedContracts");
    expect(styles).toContain("@media (max-width: 760px)");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(styles).toContain("@media (forced-colors: active)");
  });
});
