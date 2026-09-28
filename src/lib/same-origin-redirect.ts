import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const VALIDATION_ORIGIN = "https://same-origin.invalid";
const VALID_PROTOCOLS = new Set(["http", "https"]);

function normalizeSameOriginPath(value: string | null | undefined) {
  if (!value?.startsWith("/") || value.includes("\\")) return null;

  try {
    const parsed = new URL(value, VALIDATION_ORIGIN);
    if (parsed.origin !== VALIDATION_ORIGIN) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function safeSameOriginPath(
  value: string | null | undefined,
  fallback = "/",
) {
  return (
    normalizeSameOriginPath(value) ?? normalizeSameOriginPath(fallback) ?? "/"
  );
}

function validatedHost(value: string | null) {
  if (!value || value !== value.trim() || /[\\/@?#\s,]/.test(value)) return null;

  try {
    const parsed = new URL(`http://${value}`);
    return parsed.host === value ? parsed.host : null;
  } catch {
    return null;
  }
}

export function browserFacingOrigin(request: NextRequest) {
  const internalUrl = new URL(request.url);
  const host = validatedHost(request.headers.get("host")) ?? internalUrl.host;
  const forwardedHost = validatedHost(request.headers.get("x-forwarded-host"));
  const publicHost = forwardedHost === host ? forwardedHost : host;
  const forwardedProtocol = request.headers
    .get("x-forwarded-proto")
    ?.toLowerCase();
  const internalProtocol = internalUrl.protocol.slice(0, -1);
  const protocol =
    forwardedProtocol && VALID_PROTOCOLS.has(forwardedProtocol)
      ? forwardedProtocol
      : VALID_PROTOCOLS.has(internalProtocol)
        ? internalProtocol
        : "https";

  return `${protocol}://${publicHost}`;
}

export function sameOriginRedirect(
  request: NextRequest,
  destination: string,
  fallback = "/",
) {
  const path = safeSameOriginPath(destination, fallback);
  return NextResponse.redirect(new URL(path, browserFacingOrigin(request)));
}
