import { createHmac, timingSafeEqual } from "node:crypto";

export const TEST_INTENT_COOKIE = "constat_razorpay_test_intent";

export type TestIntent = {
  subscriptionId: string;
  organizationId: string;
  userId: string;
  planId: string;
  projectIds: string[];
  siteCount: number;
  amountPaise: number;
  expiresAt: number;
};

export function sealTestIntent(intent: TestIntent, secret: string) {
  if (!secret) throw new Error("Razorpay Test Mode secret is missing.");
  const payload = Buffer.from(JSON.stringify(intent)).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(`constat-test-intent-v1:${payload}`).digest("hex");
  return `${payload}.${signature}`;
}

export function readTestIntent(value: string | undefined, secret: string): TestIntent | null {
  if (!value || !secret) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !/^[a-f0-9]{64}$/.test(signature ?? "") || extra) return null;
  const expected = createHmac("sha256", secret)
    .update(`constat-test-intent-v1:${payload}`).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return null;
  try {
    const intent = JSON.parse(Buffer.from(payload, "base64url").toString()) as TestIntent;
    if (!/^sub_[A-Za-z0-9]+$/.test(intent.subscriptionId) ||
        !/^plan_[A-Za-z0-9]+$/.test(intent.planId) ||
        !Array.isArray(intent.projectIds) ||
        intent.projectIds.length !== intent.siteCount ||
        !intent.projectIds.every((id) => typeof id === "string" &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) ||
        new Set(intent.projectIds).size !== intent.projectIds.length ||
        !Number.isSafeInteger(intent.siteCount) || intent.siteCount < 1 ||
        !Number.isSafeInteger(intent.amountPaise) || intent.amountPaise < 1 ||
        !Number.isSafeInteger(intent.expiresAt) || intent.expiresAt <= Date.now() ||
        typeof intent.organizationId !== "string" || typeof intent.userId !== "string") {
      return null;
    }
    return intent;
  } catch {
    return null;
  }
}
