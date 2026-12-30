import { createElement } from "react";
import { ImageResponse } from "next/og";
import { PactoraIconArtwork } from "../pactora-icon-artwork";

export const runtime = "edge";
export const dynamic = "force-static";

export function GET() {
  return new ImageResponse(
    createElement(
      "div",
      { style: { width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#FBFBFA" } },
      createElement(PactoraIconArtwork, { maskable: false }),
    ),
    { width: 192, height: 192 },
  );
}
