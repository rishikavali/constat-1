"use client";
import { useState } from "react";
import { useStore } from "./store";
import { Button, Field, PageHeading } from "./ui";
import { companyNameSchema, updateCompanyName } from "@/lib/account-settings";
import { PasswordControls } from "./password-controls";

export function ProfilePage() {
  const { user, mode, workspace, selection } = useStore();
  const company = workspace.organizations.find(row => row.id === selection.companyId);
  const canEdit = workspace.organizationMemberships.some(row => row.organization_id === company?.id && row.profile_id === workspace.authUser?.id && row.status === "approved" && row.role === "super_admin");
  return <>
    <PageHeading title="Profile" description="Manage your company details and account security." hideIcon />
    <div className="profile-sections">
      <section className="content-section"><h2>Your account</h2><p><strong>{user?.fullName}</strong></p><p className="muted">{user?.email}</p></section>
      <section className="content-section">
        {company ? <CompanyNameEditor key={company.id} id={company.id} name={company.name} canEdit={mode === "supabase" && canEdit} /> : <><h2>Company</h2><p className="muted">{mode === "demo" ? "Company settings and password controls are available for registered accounts." : "No company assigned."}</p></>}
      </section>
      <section className="content-section"><div className="profile-section-row"><div><h2>Password</h2><p className="muted">{mode === "supabase" && workspace.authUser?.email ? "Manage your account password." : "Shared demo credentials cannot be changed. Sign in to a registered account to manage your password."}</p></div>{mode === "supabase" && workspace.authUser?.email && <PasswordControls />}</div></section>
    </div>
  </>;
}
export function CompanyNameEditor({ id, name, canEdit }: { id: string; name: string; canEdit: boolean }) {
  const { supabase, refreshWorkspace } = useStore();
  const [editing, setEditing] = useState(false), [value, setValue] = useState(name);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  return <>{editing && canEdit ? <><h2>Company</h2><form className="form-fields" noValidate onSubmit={async event => {
    event.preventDefault(); if (busy) return;
    setError(""); setNotice("");
    const parsed = companyNameSchema.safeParse({ name: value });
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setBusy(true);
    try { await updateCompanyName(supabase, id, parsed.data); await refreshWorkspace(); setEditing(false); setNotice("Company name saved."); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Company name could not be saved."); }
    finally { setBusy(false); }
  }}>
    <Field label="Company name" required error={error}><input value={value} maxLength={200} disabled={busy} onChange={event => setValue(event.target.value)} /></Field>
    <div className="form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={() => { setEditing(false); setError(""); setValue(name); }}>Cancel</Button><Button disabled={busy} type="submit">{busy ? "Saving…" : "Save"}</Button></div>
  </form></> : <div className="profile-section-row"><div><h2>Company</h2><strong>{name}</strong></div>{canEdit && <Button variant="secondary" onClick={() => { setValue(name); setNotice(""); setEditing(true); }}>Edit company name</Button>}</div>}
    {notice && <p role="status" className="notice-message">{notice}</p>}
  </>;
}
