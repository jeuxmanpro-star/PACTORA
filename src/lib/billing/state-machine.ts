/**
 * Provider-neutral lifecycle rules for PACTORA platform billing.
 *
 * These pure transition guards are domain primitives only. They do not activate
 * access, validate provider events, or replace database authorization/locking.
 */

export const subscriptionStatuses = [
  "incomplete",
  "trialing",
  "active",
  "past_due",
  "paused",
  "cancel_at_period_end",
  "canceled",
  "expired",
] as const;

export type SubscriptionStatus = (typeof subscriptionStatuses)[number];

const subscriptionTransitions: Record<SubscriptionStatus, readonly SubscriptionStatus[]> = {
  incomplete: ["trialing", "active", "canceled", "expired"],
  trialing: ["active", "past_due", "paused", "cancel_at_period_end", "canceled", "expired"],
  active: ["past_due", "paused", "cancel_at_period_end", "canceled"],
  past_due: ["active", "paused", "cancel_at_period_end", "canceled", "expired"],
  paused: ["active", "past_due", "cancel_at_period_end", "canceled", "expired"],
  cancel_at_period_end: ["active", "canceled", "expired"],
  canceled: [],
  expired: [],
};

export const paymentAttemptStatuses = [
  "created",
  "requires_action",
  "processing",
  "succeeded",
  "failed",
  "canceled",
  "partially_refunded",
  "refunded",
] as const;

export type PaymentAttemptStatus = (typeof paymentAttemptStatuses)[number];

const paymentAttemptTransitions: Record<PaymentAttemptStatus, readonly PaymentAttemptStatus[]> = {
  created: ["requires_action", "processing", "succeeded", "failed", "canceled"],
  requires_action: ["processing", "succeeded", "failed", "canceled"],
  processing: ["succeeded", "failed", "canceled"],
  succeeded: ["partially_refunded", "refunded"],
  failed: [],
  canceled: [],
  partially_refunded: ["refunded"],
  refunded: [],
};

export function canTransitionSubscription(
  current: SubscriptionStatus,
  next: SubscriptionStatus,
): boolean {
  return subscriptionTransitions[current].includes(next);
}

export function allowedSubscriptionTransitions(
  current: SubscriptionStatus,
): readonly SubscriptionStatus[] {
  return subscriptionTransitions[current];
}

export function canTransitionPaymentAttempt(
  current: PaymentAttemptStatus,
  next: PaymentAttemptStatus,
): boolean {
  return paymentAttemptTransitions[current].includes(next);
}

export function allowedPaymentAttemptTransitions(
  current: PaymentAttemptStatus,
): readonly PaymentAttemptStatus[] {
  return paymentAttemptTransitions[current];
}

export class InvalidBillingTransitionError extends Error {
  constructor(
    readonly entity: "subscription" | "payment_attempt",
    readonly current: string,
    readonly next: string,
  ) {
    super(`Invalid ${entity} transition: ${current} -> ${next}`);
    this.name = "InvalidBillingTransitionError";
  }
}

export function assertSubscriptionTransition(
  current: SubscriptionStatus,
  next: SubscriptionStatus,
): void {
  if (!canTransitionSubscription(current, next)) {
    throw new InvalidBillingTransitionError("subscription", current, next);
  }
}

export function assertPaymentAttemptTransition(
  current: PaymentAttemptStatus,
  next: PaymentAttemptStatus,
): void {
  if (!canTransitionPaymentAttempt(current, next)) {
    throw new InvalidBillingTransitionError("payment_attempt", current, next);
  }
}
