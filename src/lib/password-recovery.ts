import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// A short-lived, session-bound receipt for a provider-verified recovery link.
// This is not a session: Supabase must still verify the user on every request.
export const RECOVERY_COOKIE = "constat-password-recovery";
type Identity = { id: string; updated_at?: string };
const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(`constat-password-recovery-v1:${payload}`).digest("hex");
export function sealRecovery(user: Identity, sessionId: string, secret: string, now = Date.now()) {
  if (!secret || !sessionId || !user.updated_at) throw new Error("Recovery verification unavailable.");
  const payload = Buffer.from(JSON.stringify([user.id, sessionId, user.updated_at, now + 15 * 60_000])).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}
export function validRecovery(value: string | undefined, user: Identity, sessionId: unknown, secret: string, now = Date.now()) {
  if (!value || !secret || !sessionId || !user.updated_at) return false;
  const [payload, signature, extra] = value.split(".");
  if (extra || !/^[a-f0-9]{64}$/.test(signature ?? "")) return false;
  if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(sign(payload, secret), "hex"))) return false;
  try {
    const [id, session, updated, expiry] = JSON.parse(Buffer.from(payload, "base64url").toString());
    return id === user.id && session === sessionId && updated === user.updated_at && Number.isSafeInteger(expiry) && expiry > now;
  } catch { return false; }
}
