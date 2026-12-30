export const PACTOR_AI_CONSENT_VERSION = "2026-12-29-v1";

/** Enter submits the composer; Shift+Enter keeps the user's multiline draft. */
export function shouldSubmitPactorAIOnEnter(input: { key: string; shiftKey: boolean; isComposing: boolean }): boolean {
  return input.key === "Enter" && !input.shiftKey && !input.isComposing;
}
