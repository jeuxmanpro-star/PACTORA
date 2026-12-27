export async function readPublicFormSubmissionResponse(response: Response): Promise<void> {
  const raw = await response.text();
  let payload: unknown;

  if (!raw.trim()) {
    if (!response.ok) {
      throw new Error(`Le serveur a refusé l’envoi (HTTP ${response.status}).`);
    }
    throw new Error("Le serveur n’a pas confirmé l’enregistrement. Votre réponse a peut-être été reçue ; vérifiez auprès de l’organisateur avant de renvoyer.");
  }

  try {
    payload = JSON.parse(raw) as unknown;
  } catch {
    if (!response.ok) {
      throw new Error(`Le serveur a répondu avec une erreur (HTTP ${response.status}).`);
    }
    throw new Error("Le serveur a renvoyé une réponse illisible. L’enregistrement n’a pas pu être confirmé ; vérifiez auprès de l’organisateur avant de renvoyer.");
  }

  const body = payload && typeof payload === "object" && !Array.isArray(payload)
    ? payload as { error?: unknown; submitted?: unknown }
    : null;

  if (!response.ok) {
    throw new Error(typeof body?.error === "string" ? body.error : `Envoi impossible (HTTP ${response.status}).`);
  }
  if (body?.submitted !== true) {
    throw new Error("Le serveur n’a pas confirmé l’enregistrement de votre réponse.");
  }
}
