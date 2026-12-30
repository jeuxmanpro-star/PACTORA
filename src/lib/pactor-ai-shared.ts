export const PACTOR_AI_CONSENT_VERSION = "2026-12-29-v1";

/** Enter submits the composer; Shift+Enter keeps the user's multiline draft. */
export function shouldSubmitPactorAIOnEnter(input: { key: string; shiftKey: boolean; isComposing: boolean }): boolean {
  return input.key === "Enter" && !input.shiftKey && !input.isComposing;
}

/** Keep cancellation and timeout feedback distinct so a user knows their draft is safe. */
export function getPactorAIRequestFailureMessage(input: { userCancelled: boolean; timedOut: boolean; message?: string }): string {
  if (input.userCancelled) return "Analyse interrompue. Votre message est conservé : vous pouvez le modifier ou réessayer.";
  if (input.timedOut) return "Le moteur met trop de temps à répondre. Votre message est conservé : vous pouvez réessayer.";
  return input.message || "Impossible de joindre PACTOR-AI. Votre message est conservé : vous pouvez réessayer.";
}


/** Abort upstream inference when the browser disconnects or the server timeout expires. */
export function createPactorAIUpstreamSignal(clientSignal: AbortSignal, timeoutMs = 25_000): AbortSignal {
  return AbortSignal.any([clientSignal, AbortSignal.timeout(timeoutMs)]);
}
