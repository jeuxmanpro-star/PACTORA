import { describe, expect, it } from "vitest";
import {
  allowedPaymentAttemptTransitions,
  allowedSubscriptionTransitions,
  assertPaymentAttemptTransition,
  assertSubscriptionTransition,
  canTransitionPaymentAttempt,
  canTransitionSubscription,
  InvalidBillingTransitionError,
  paymentAttemptStatuses,
  subscriptionStatuses,
} from "./state-machine";

describe("platform billing subscription transitions", () => {
  it("exposes a transition list for every declared subscription state", () => {
    for (const status of subscriptionStatuses) {
      expect(Array.isArray(allowedSubscriptionTransitions(status))).toBe(true);
    }
  });

  it.each([
    ["incomplete", "trialing"],
    ["incomplete", "active"],
    ["trialing", "active"],
    ["trialing", "past_due"],
    ["active", "past_due"],
    ["active", "cancel_at_period_end"],
    ["past_due", "active"],
    ["past_due", "expired"],
    ["paused", "active"],
    ["cancel_at_period_end", "active"],
    ["cancel_at_period_end", "canceled"],
  ] as const)("allows %s -> %s", (current, next) => {
    expect(canTransitionSubscription(current, next)).toBe(true);
    expect(() => assertSubscriptionTransition(current, next)).not.toThrow();
  });

  it.each([
    ["active", "incomplete"],
    ["canceled", "active"],
    ["canceled", "trialing"],
    ["expired", "active"],
    ["expired", "canceled"],
    ["cancel_at_period_end", "past_due"],
    ["incomplete", "past_due"],
  ] as const)("rejects %s -> %s", (current, next) => {
    expect(canTransitionSubscription(current, next)).toBe(false);
    expect(() => assertSubscriptionTransition(current, next)).toThrow(InvalidBillingTransitionError);
  });

  it("keeps canceled and expired subscriptions terminal", () => {
    expect(allowedSubscriptionTransitions("canceled")).toEqual([]);
    expect(allowedSubscriptionTransitions("expired")).toEqual([]);
  });
});

describe("platform billing payment-attempt transitions", () => {
  it("exposes a transition list for every declared payment state", () => {
    for (const status of paymentAttemptStatuses) {
      expect(Array.isArray(allowedPaymentAttemptTransitions(status))).toBe(true);
    }
  });

  it.each([
    ["created", "requires_action"],
    ["created", "processing"],
    ["created", "succeeded"],
    ["requires_action", "processing"],
    ["requires_action", "succeeded"],
    ["processing", "succeeded"],
    ["succeeded", "partially_refunded"],
    ["succeeded", "refunded"],
    ["partially_refunded", "refunded"],
  ] as const)("allows %s -> %s", (current, next) => {
    expect(canTransitionPaymentAttempt(current, next)).toBe(true);
    expect(() => assertPaymentAttemptTransition(current, next)).not.toThrow();
  });

  it.each([
    ["failed", "processing"],
    ["canceled", "succeeded"],
    ["refunded", "succeeded"],
    ["partially_refunded", "processing"],
    ["succeeded", "failed"],
    ["created", "refunded"],
  ] as const)("rejects %s -> %s", (current, next) => {
    expect(canTransitionPaymentAttempt(current, next)).toBe(false);
    expect(() => assertPaymentAttemptTransition(current, next)).toThrow(InvalidBillingTransitionError);
  });

  it("keeps failed, canceled and refunded attempts terminal", () => {
    expect(allowedPaymentAttemptTransitions("failed")).toEqual([]);
    expect(allowedPaymentAttemptTransitions("canceled")).toEqual([]);
    expect(allowedPaymentAttemptTransitions("refunded")).toEqual([]);
  });

  it("reports the rejected entity and states", () => {
    try {
      assertPaymentAttemptTransition("failed", "succeeded");
      throw new Error("Expected transition assertion to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidBillingTransitionError);
      expect(error).toMatchObject({
        entity: "payment_attempt",
        current: "failed",
        next: "succeeded",
      });
    }
  });
});
