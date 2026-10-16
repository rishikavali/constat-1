"use client";
import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { passwordChangeSchema, recoveryEmailSchema, requestPasswordReset } from "@/lib/account-settings";
import { Button, Field, Modal } from "./ui";

export function ResetEmailForm({ email }: { email?: string }) {
  const [value, setValue] = useState(email ?? "");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  return <form className="form-fields" noValidate onSubmit={async event => {
    event.preventDefault(); if (busy) return;
    setError(""); setNotice("");
    const parsed = recoveryEmailSchema.safeParse(email ?? value);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setBusy(true);
    try {
      setNotice(await requestPasswordReset(createClient(), parsed.data, window.location.origin, !!email));
    } catch { setError(email ? "The reset email could not be sent. Please try again." : "The request could not be sent. Check your connection and try again."); }
    finally { setBusy(false); }
  }}>
    {email ? <p className="muted">Send a recovery link to {email}.</p> : <Field label="Email address" required><input type="email" autoComplete="email" value={value} disabled={busy} onChange={event => setValue(event.target.value)} /></Field>}
    {error && <p role="alert" className="error-message">{error}</p>}
    {notice && <p role="status" className="notice-message">{notice}</p>}
    <Button type="submit" variant="secondary" disabled={busy}>{busy ? "Sending…" : "Send password-reset email"}</Button>
  </form>;
}

export function PasswordForm({ reset = false, onCancel, onBusyChange }: { reset?: boolean; onCancel?: () => void; onBusyChange?: (busy: boolean) => void }) {
  const [form, setForm] = useState({ currentPassword: "", password: "", confirmPassword: "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (done) return <div role="status"><p>Password updated. Sign-out could not finish; retry it before signing in with your new password.</p>{error && <p role="alert" className="error-message">{error}</p>}<Button disabled={busy} onClick={async () => {
    setBusy(true); setError("");
    try { const result = await createClient().auth.signOut({ scope: "global" }); if (result.error) throw result.error; window.location.replace("/login?message=password-updated"); }
    catch { setError("Sign-out could not finish. Check your connection and try again."); }
    finally { setBusy(false); }
  }}>{busy ? "Signing out…" : "Retry sign-out"}</Button></div>;
  return <form className="form-fields" noValidate onSubmit={async event => {
    event.preventDefault(); if (busy) return;
    setError("");
    const parsed = passwordChangeSchema.safeParse(form);
    const validation: Record<string, string> = {};
    if (!parsed.success) for (const issue of parsed.error.issues) validation[String(issue.path[0])] ??= issue.message;
    if (!reset && !form.currentPassword) validation.currentPassword = "Enter your current password.";
    setErrors(validation); if (Object.keys(validation).length) return;
    setBusy(true); onBusyChange?.(true);
    try {
      const response = await fetch("/api/account/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, mode: reset ? "reset" : "change" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Password could not be updated.");
      setForm({ currentPassword: "", password: "", confirmPassword: "" }); setDone(true);
      if (result.signOutComplete) window.location.replace("/login?message=password-updated");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Password could not be updated. Please try again."); }
    finally { setBusy(false); onBusyChange?.(false); }
  }}>
    {!reset && <Field label="Current password" required error={errors.currentPassword}><input type="password" autoComplete="current-password" value={form.currentPassword} disabled={busy} onChange={event => setForm({ ...form, currentPassword: event.target.value })} /></Field>}
    <Field label="New password" required error={errors.password}><input type="password" autoComplete="new-password" maxLength={128} value={form.password} disabled={busy} onChange={event => setForm({ ...form, password: event.target.value })} /><small>At least 8 characters, with uppercase, lowercase and a number.</small></Field>
    <Field label="Confirm new password" required error={errors.confirmPassword}><input type="password" autoComplete="new-password" maxLength={128} value={form.confirmPassword} disabled={busy} onChange={event => setForm({ ...form, confirmPassword: event.target.value })} /></Field>
    {error && <p role="alert" className="error-message">{error}</p>}
    {reset && <Link href="/forgot-password">Request another reset link</Link>}
    <p className="hint">After saving, sign in again with your new password.</p>
    <div className="form-actions">{onCancel && <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>}<Button type="submit" disabled={busy}>{busy ? "Updating…" : reset ? "Reset password" : "Change password"}</Button></div>
  </form>;
}

export function PasswordControls({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return <><Button variant="secondary" onClick={() => setOpen(true)}>Change password</Button>
    {open && <Modal open title="Change password" description="Verify your current password, then choose a new one." onClose={() => { if (!busy) setOpen(false); }}><PasswordForm onCancel={() => setOpen(false)} onBusyChange={setBusy} /></Modal>}
    <ResetEmailForm email={email} />
  </>;
}
