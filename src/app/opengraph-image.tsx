import { createPactoraSocialImage, PACTORA_SOCIAL_IMAGE_ALT, PACTORA_SOCIAL_IMAGE_SIZE } from "./social-image";

export const alt = PACTORA_SOCIAL_IMAGE_ALT;
export const size = PACTORA_SOCIAL_IMAGE_SIZE;
export const contentType = "image/png";

export default function OpenGraphImage() {
  return createPactoraSocialImage();
}
