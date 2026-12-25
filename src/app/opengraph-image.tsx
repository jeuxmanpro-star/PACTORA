import { ImageResponse } from "next/og";
import { PactoraSocialCard } from "./social-card";

export const alt = "PACTORA — One platform. Every operation.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(<PactoraSocialCard />, { ...size });
}
