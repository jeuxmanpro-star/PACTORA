import OpenGraphImage, { alt, contentType, size } from "./opengraph-image";

export const runtime = "edge";

export { alt, contentType, size };

/** Keep Twitter/X previews identical to the Open Graph artwork. */
export default function TwitterImage() {
  return OpenGraphImage();
}
