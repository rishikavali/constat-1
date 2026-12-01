import { randomUUID } from "node:crypto";

type Stage = "auth" | "refresh" | "membership";
type UpstreamError = { code?: string; message?: string; name?: string };

const authCodes = new Set([
  "bad_jwt", "no_authorization", "session_not_found", "session_expired", "user_not_found",
  "user_banned", "refresh_token_not_found", "refresh_token_already_used", "over_request_rate_limit",
  "request_timeout", "unexpected_failure",
]);

function knownCode(code: string | null | undefined) {
  return typeof code === "string" &&
    (code === "42501" || /^PGRST(?:[0-9]{3}|X00)$/.test(code) || authCodes.has(code)) ? code : undefined;
}

function validationReason(status: number | null, code?: string, message?: string) {
  if (code === "PGRST303") {
    switch (message) {
      case "JWT expired": return "jwt_expired";
      case "JWT not yet valid": return "jwt_not_yet_valid";
      case "JWT issued at future": return "jwt_issued_in_future";
      case "JWT not in audience": return "jwt_audience_mismatch";
      case "Parsing claims failed": return "jwt_claims_parse_failed";
      case "The JWT 'exp' claim must be a number":
      case "The JWT 'nbf' claim must be a number":
      case "The JWT 'iat' claim must be a number":
      case "The JWT 'aud' claim must be a string or an array of strings": return "jwt_invalid_claim_type";
      default: return "jwt_claims_rejected";
    }
  }
  if (code === "PGRST301" || code === "bad_jwt") return "jwt_invalid";
  if (code === "session_expired") return "session_expired";
  if (code === "session_not_found" || code === "user_not_found" ||
    code === "refresh_token_not_found" || code === "refresh_token_already_used") return "session_invalid";
  if (status === null) return "upstream_unavailable";
  if (status === 401) return "authentication_rejected";
  if (status === 403 || code === "42501") return "access_denied";
  return "upstream_error";
}

function tokenTiming(bearer: string | null, issuer: string) {
  if (!bearer?.startsWith("Bearer ") || bearer.length > 16_384) return;
  const parts = bearer.split(".");
  if (parts.length !== 3 || !parts[1]) return;
  // Estimates at the Edge Function, used only for diagnostics.
  const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
    iat?: unknown; nbf?: unknown; exp?: unknown; iss?: unknown;
  } | null;
  if (!claims || typeof claims !== "object") return;
  const now = Math.floor(Date.now() / 1000);
  function interval(value: unknown) {
    if (typeof value !== "number" || !Number.isSafeInteger(value)) return;
    const delta = value - now;
    return Math.abs(delta) <= 365 * 86_400 ? delta : undefined;
  }
  const issued = interval(claims.iat);
  return {
    ageSeconds: issued === undefined ? undefined : -issued,
    notBeforeInSeconds: interval(claims.nbf),
    expiresInSeconds: interval(claims.exp),
    issuerMatches: typeof claims.iss === "string" ? claims.iss === issuer : undefined,
  };
}

type StageOutcome = {
  status: number | null;
  durationMs: number;
  attempts: number;
  requestId?: string;
  token?: ReturnType<typeof tokenTiming>;
  matchesAuthToken?: boolean;
  code?: string;
  reason?: string;
};

export class StartupAuthDiagnostics {
  readonly #started = performance.now();
  readonly #stages: Partial<Record<Stage, StageOutcome>> = {};
  #authBearer: string | null = null;

  constructor(private readonly origin: string) {}

  observe(upstream: typeof fetch): typeof fetch {
    return async (input, init) => {
      let stage: Stage | undefined;
      let token: ReturnType<typeof tokenTiming>;
      let matchesAuthToken: boolean | undefined;
      const started = performance.now();
      try {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.origin === this.origin) {
          if (url.pathname === "/auth/v1/user") stage = "auth";
          if (url.pathname === "/auth/v1/token") stage = "refresh";
          if (url.pathname === "/rest/v1/organization_memberships") stage = "membership";
        }
        if (stage === "auth" || stage === "membership") {
          const bearer = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("authorization");
          if (stage === "auth") this.#authBearer = bearer;
          else if (bearer && this.#authBearer) matchesAuthToken = bearer === this.#authBearer;
          token = tokenTiming(bearer, this.origin + "/auth/v1");
        }
      } catch {
        // A malformed token or diagnostic input must leave the upstream request intact.
      }

      let response: Response | undefined;
      try {
        response = await upstream(input, init);
        return response;
      } finally {
        if (stage) this.recordResponse(stage, started, response, token, matchesAuthToken);
      }
    };
  }

  private recordResponse(stage: Stage, started: number, response: Response | undefined,
    token: ReturnType<typeof tokenTiming>, matchesAuthToken: boolean | undefined) {
    try {
      const requestId = ["sb-request-id", "x-request-id"].map(name => response?.headers.get(name)).find(
        id => id && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id),
      );
      const status = response?.status ?? null;
      const proxyCode = /(?:^|;)\s*error=(PGRST(?:[0-9]{3}|X00)|42501)(?:;|$)/.exec(response?.headers.get("proxy-status") ?? "")?.[1];
      const code = knownCode(response?.headers.get("x-sb-error-code")) ?? knownCode(proxyCode);
      this.#stages[stage] = {
        status, durationMs: Math.round(performance.now() - started), attempts: (this.#stages[stage]?.attempts ?? 0) + 1,
        requestId: requestId ?? undefined, token, matchesAuthToken, code,
        reason: response?.ok ? undefined : validationReason(status, code),
      };
    } catch {
      // Unavailable response metadata must not change the request outcome.
    }
  }

  recordError(stage: Stage, error: UpstreamError | null) {
    try {
      const outcome = this.#stages[stage];
      if (outcome && error) {
        outcome.code = knownCode(error.code) ?? outcome.code;
        // Auth JS maps this response to a session error and can drop its code.
        outcome.reason = error.name === "AuthSessionMissingError" ? "session_invalid"
          : validationReason(outcome.status, outcome.code, error.message);
      }
    } catch {
      // The SDK can supply incomplete error metadata.
    }
  }

  report(response: Response) {
    try {
      if (!Object.values(this.#stages).some(stage => stage.reason)) return false;
      const correlationId = randomUUID();
      console.warn(JSON.stringify({
        event: "mobile.startup_auth_failure", correlationId, status: response.status,
        durationMs: Math.round(performance.now() - this.#started), stages: this.#stages,
      }));
      response.headers.set("X-Constat-Request-Id", correlationId);
      return true;
    } catch {
      return false;
    }
  }
}
