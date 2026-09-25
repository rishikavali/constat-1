import { AuthApiError, AuthSessionMissingError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  authUserFromResult,
  shouldReloadWorkspaceForAuthEvent,
  WorkspaceReadGate,
  workspaceReadFailureMessage,
} from "../src/lib/supabase/session-state";

describe("Supabase workspace session handling", () => {
  it("treats only a missing session as signed out", () => {
    expect(
      authUserFromResult({
        data: { user: null },
        error: new AuthSessionMissingError(),
      }),
    ).toBeNull();
    const failedRefresh = new AuthApiError("refresh failed", 503, undefined);
    expect(() =>
      authUserFromResult({ data: { user: null }, error: failedRefresh }),
    ).toThrow(failedRefresh);
  });

  it("does not reload the workspace when a token renews", () => {
    expect(
      shouldReloadWorkspaceForAuthEvent("TOKEN_REFRESHED", "user-1", "user-1"),
    ).toBe(false);
    expect(
      shouldReloadWorkspaceForAuthEvent("INITIAL_SESSION", "user-1", null),
    ).toBe(false);
    expect(
      shouldReloadWorkspaceForAuthEvent("SIGNED_IN", "user-1", "user-1"),
    ).toBe(false);
  });

  it("reloads only when account identity changes or signs out", () => {
    expect(
      shouldReloadWorkspaceForAuthEvent("SIGNED_IN", "user-2", "user-1"),
    ).toBe(true);
    expect(
      shouldReloadWorkspaceForAuthEvent("SIGNED_OUT", null, "user-1"),
    ).toBe(true);
    expect(
      shouldReloadWorkspaceForAuthEvent("SIGNED_OUT", null, null),
    ).toBe(true);
  });

  it("separates auth verification failures from workspace read failures", () => {
    expect(workspaceReadFailureMessage(new AuthApiError("failed", 503, undefined))).toMatch(
      /session could not be verified/,
    );
    expect(workspaceReadFailureMessage({ message: "query failed" })).toMatch(
      /workspace could not be loaded/,
    );
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe("provider workspace request ordering", () => {
  it("rejects a read that finishes after sign-out", async () => {
    const gate = new WorkspaceReadGate();
    const pending = deferred<string>();
    const requestId = gate.begin();
    gate.adopt(requestId, "account-a");
    let workspace = "";
    const completion = pending.promise.then((value) => {
      if (gate.isCurrent(requestId, "account-a")) workspace = value;
    });

    gate.transition(null);
    pending.resolve("account-a-workspace");
    await completion;

    expect(workspace).toBe("");
  });

  it("rejects the old account's late read after a new account starts", async () => {
    const gate = new WorkspaceReadGate();
    const oldRead = deferred<string>();
    const oldRequestId = gate.begin();
    gate.adopt(oldRequestId, "account-a");
    let workspace = "";
    const completion = oldRead.promise.then((value) => {
      if (gate.isCurrent(oldRequestId, "account-a")) workspace = value;
    });

    gate.transition("account-b");
    const newRequestId = gate.begin();
    gate.adopt(newRequestId, "account-b");
    workspace = "account-b-workspace";
    oldRead.resolve("account-a-workspace");
    await completion;

    expect(workspace).toBe("account-b-workspace");
  });

  it("keeps the latest retry error when an older retry succeeds", async () => {
    const gate = new WorkspaceReadGate();
    gate.transition("account-a");
    const older = deferred<string>();
    const newer = deferred<string>();
    let error = "";
    const oldRequestId = gate.begin();
    gate.adopt(oldRequestId, "account-a");
    const oldCompletion = older.promise.then(() => {
      if (gate.isCurrent(oldRequestId, "account-a")) error = "";
    });
    const newRequestId = gate.begin();
    gate.adopt(newRequestId, "account-a");
    const newCompletion = newer.promise.catch(() => {
      if (gate.isCurrent(newRequestId, "account-a")) error = "read failed";
    });

    newer.reject(new Error("read failed"));
    await newCompletion;
    older.resolve("older success");
    await oldCompletion;

    expect(error).toBe("read failed");
  });

  it("handles sign-out while the initial user read is pending", async () => {
    const gate = new WorkspaceReadGate();
    const initialRead = deferred<string>();
    const requestId = gate.begin();
    let workspace = "";
    const completion = initialRead.promise.then((value) => {
      if (!gate.isLatest(requestId)) return;
      gate.adopt(requestId, "account-a");
      workspace = value;
    });

    expect(shouldReloadWorkspaceForAuthEvent("SIGNED_OUT", null, null)).toBe(true);
    gate.transition(null);
    initialRead.resolve("account-a-workspace");
    await completion;

    expect(workspace).toBe("");
  });
});
