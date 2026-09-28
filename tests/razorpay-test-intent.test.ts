import { describe, expect, it } from "vitest";
import { readTestIntent, sealTestIntent, type TestIntent } from "@/lib/razorpay/test-intent";

const intent: TestIntent = {
  subscriptionId: "sub_Test123456789", planId: "plan_Test123456789",
  organizationId: "00000000-0000-4000-8000-000000000001",
  userId: "00000000-0000-4000-8000-000000000002",
  projectIds: ["00000000-0000-4000-8000-000000000003"],
  siteCount: 1, amountPaise: 299900, expiresAt: Date.now() + 60_000,
};

describe("Test Mode checkout intent", () => {
  it("binds exact sites and amount to a signed, expiring server-side intent", () => {
    const signed = sealTestIntent(intent, "test-secret");
    expect(readTestIntent(signed, "test-secret")).toEqual(intent);
    expect(readTestIntent(signed, "wrong-secret")).toBeNull();

    const [payload, signature] = signed.split(".");
    const changed = Buffer.from(JSON.stringify({ ...intent, amountPaise: 100 }))
      .toString("base64url");
    expect(readTestIntent(`${changed}.${signature}`, "test-secret")).toBeNull();
    expect(readTestIntent(`${payload}.${signature}.extra`, "test-secret")).toBeNull();
    expect(readTestIntent(sealTestIntent({ ...intent, expiresAt: Date.now() - 1 }, "test-secret"),
      "test-secret")).toBeNull();
  });
});
