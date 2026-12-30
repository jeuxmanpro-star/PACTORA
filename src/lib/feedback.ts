export const feedbackCategories = ["bug", "idea", "usability", "other"] as const;
export type FeedbackCategory = (typeof feedbackCategories)[number];
export const feedbackStatuses = ["new", "reviewing", "resolved", "closed"] as const;
export type FeedbackStatus = (typeof feedbackStatuses)[number];
export type FeedbackSubmission = { category: FeedbackCategory; rating: number; message: string; pagePath: string | null };

export function parseFeedbackSubmission(value: unknown): FeedbackSubmission | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.category !== "string" || !feedbackCategories.includes(input.category as FeedbackCategory)) return null;
  if (typeof input.rating !== "number" || !Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) return null;
  if (typeof input.message !== "string") return null;
  const message = input.message.trim();
  if (message.length < 10 || message.length > 3_000) return null;
  const rawPath = typeof input.pagePath === "string" ? input.pagePath.trim() : "";
  const pagePath = rawPath.startsWith("/") && !rawPath.startsWith("//") ? rawPath.slice(0, 300) : null;
  return { category: input.category as FeedbackCategory, rating: input.rating, message, pagePath };
}

export function parseFeedbackStatusChange(value: unknown): FeedbackStatus | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const status = (value as Record<string, unknown>).status;
  return typeof status === "string" && feedbackStatuses.includes(status as FeedbackStatus)
    ? status as FeedbackStatus
    : null;
}
