import {
  isAuthError,
  isAuthSessionMissingError,
  type AuthChangeEvent,
} from "@supabase/supabase-js";

export function authUserFromResult<T>(result: {
  data: { user: T | null };
  error: unknown;
}): T | null {
  if (result.error && !isAuthSessionMissingError(result.error))
    throw result.error;
  return result.data.user;
}

export function shouldReloadWorkspaceForAuthEvent(
  event: AuthChangeEvent,
  eventUserId: string | null,
  currentUserId: string | null,
) {
  // Initial loading already verifies the user. A token refresh does not change
  // workspace membership, so neither event needs another workspace read.
  if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") return false;
  // A sign-out must also cancel an initial or account-switch read that has not
  // produced a workspace yet.
  if (event === "SIGNED_OUT") return true;
  if (event === "SIGNED_IN")
    return eventUserId !== null && eventUserId !== currentUserId;
  return event === "USER_UPDATED" && eventUserId !== null;
}

export class WorkspaceReadGate {
  private requestId = 0;
  private userId: string | null | undefined;

  get currentUserId() {
    return this.userId ?? null;
  }

  get hasStarted() {
    return this.requestId > 0;
  }

  transition(userId: string | null) {
    this.userId = userId;
    this.requestId += 1;
  }

  begin() {
    this.requestId += 1;
    return this.requestId;
  }

  isLatest(requestId: number) {
    return requestId === this.requestId;
  }

  adopt(requestId: number, userId: string | null) {
    if (!this.isLatest(requestId)) return { current: false, changed: false };
    const changed = this.userId !== userId;
    this.userId = userId;
    return { current: true, changed };
  }

  isCurrent(requestId: number, userId: string | null) {
    return this.isLatest(requestId) && this.userId === userId;
  }
}

export function workspaceReadFailureMessage(error: unknown) {
  return isAuthError(error)
    ? "Your session could not be verified. Check your connection and try again."
    : "Your workspace could not be loaded. Check your connection and try again.";
}
