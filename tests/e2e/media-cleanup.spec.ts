import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";

test("private Storage cleanup follows record detachment and uploader ownership", async ({
  page,
}) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const api = new URL(url);
  if (
    api.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(api.hostname) ||
    api.port !== "54321" ||
    !publishableKey ||
    !serviceKey
  )
    throw new Error("Private-media checks require disposable local Supabase.");

  await page.goto("about:blank");
  const jpegBase64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 2;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 2, 2);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  const jpeg = Buffer.from(jpegBase64, "base64");
  const admin = createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const suffix = randomUUID();
  const password = `Local-${suffix}-Test1!`;
  const uploaderEmail = `media-owner-${suffix}@example.test`;
  const editorEmail = `media-editor-${suffix}@example.test`;
  const organizationId = randomUUID();
  const northId = randomUUID();
  const southId = randomUUID();
  expect((await admin.from("organizations").insert({
    id: organizationId,
    name: `Media Test ${suffix}`,
  })).error).toBeNull();
  for (const inviteeEmail of [uploaderEmail, editorEmail]) {
    expect((await admin.from("employee_invitations").insert({
      organization_id: organizationId,
      invitee_email: inviteeEmail,
      expires_at: new Date(Date.now() + 86400000).toISOString(),
    })).error).toBeNull();
  }
  const uploaderUser = await admin.auth.admin.createUser({
    email: uploaderEmail,
    password,
    email_confirm: true,
    user_metadata: { full_name: "Media Owner", username: `owner_${suffix}`.slice(0, 40) },
  });
  const editorUser = await admin.auth.admin.createUser({
    email: editorEmail,
    password,
    email_confirm: true,
    user_metadata: { full_name: "Media Editor", username: `editor_${suffix}`.slice(0, 40) },
  });
  expect(uploaderUser.error).toBeNull();
  expect(editorUser.error).toBeNull();
  const ownerId = uploaderUser.data.user!.id;
  const editorId = editorUser.data.user!.id;

  expect(
    (await admin.from("organization_memberships").insert([
      {
        organization_id: organizationId,
        profile_id: ownerId,
        role: "super_admin",
        status: "approved",
        approved_at: new Date().toISOString(),
      },
      {
        organization_id: organizationId,
        profile_id: editorId,
        role: "employee",
        status: "approved",
        approved_at: new Date().toISOString(),
      },
    ])).error,
  ).toBeNull();
  expect(
    (await admin.from("projects").insert([
      {
        id: northId,
        organization_id: organizationId,
        name: "Media North",
        site_name: "Media North",
        location: "Local test",
        start_date: new Date().toISOString().slice(0, 10),
        requires_payment: false,
        created_by: ownerId,
      },
      {
        id: southId,
        organization_id: organizationId,
        name: "Media South",
        site_name: "Media South",
        location: "Local test",
        start_date: new Date().toISOString().slice(0, 10),
        requires_payment: false,
        created_by: ownerId,
      },
    ])).error,
  ).toBeNull();
  expect(
    (await admin.from("project_memberships").insert({
      organization_id: organizationId,
      project_id: northId,
      profile_id: editorId,
      status: "active",
    })).error,
  ).toBeNull();

  const owner = createClient<Database>(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const editor = createClient<Database>(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  expect((await owner.auth.signInWithPassword({ email: uploaderEmail, password })).error).toBeNull();
  expect((await editor.auth.signInWithPassword({ email: editorEmail, password })).error).toBeNull();
  expect((await owner.from("project_memberships").update({
    tracking_metric_ids: ["issues"], tracking_view_metric_ids: ["issues"],
  }).eq("project_id", northId).eq("profile_id", editorId)).error).toBeNull();

  const bucket = "constat-private-media";
  const issueId = randomUUID();
  const deleteIssueId = randomUUID();
  const forgedIssueId = randomUUID();
  const attached = `${organizationId}/${northId}/issues/${issueId}/attached.jpg`;
  const unattachedOther = `${organizationId}/${northId}/issues/${forgedIssueId}/other.jpg`;
  const unattachedCorrection = `${organizationId}/${northId}/issues/${issueId}/other-correction.jpg`;
  const unattachedOwn = `${organizationId}/${northId}/issues/${randomUUID()}/own.jpg`;
  const deletedRecordPhoto = `${organizationId}/${northId}/issues/${deleteIssueId}/delete.jpg`;
  const southPhoto = `${organizationId}/${southId}/issues/${randomUUID()}/south.jpg`;
  const upload = async (client: typeof owner, objectPath: string) => {
    const result = await client.storage.from(bucket).upload(objectPath, jpeg, {
      contentType: "image/jpeg",
      upsert: false,
    });
    if (result.error) throw new Error(`Local private-media upload failed: ${result.error.message}`);
  };
  const exists = async (objectPath: string) => {
    const result = await admin.storage.from(bucket).download(objectPath);
    return !result.error;
  };

  await upload(owner, attached);
  await upload(owner, unattachedOther);
  await upload(owner, unattachedCorrection);
  await upload(editor, unattachedOwn);
  await upload(owner, deletedRecordPhoto);
  await upload(owner, southPhoto);
  expect(
    (await owner.from("site_issues").insert([
      {
        id: issueId,
        organization_id: organizationId,
        project_id: northId,
        record_date: new Date().toISOString().slice(0, 10),
        type: "safety",
        title: "Attached media",
        description: "Local Storage policy test",
        severity: "high",
        status: "open",
        photo: attached,
      },
      {
        id: deleteIssueId,
        organization_id: organizationId,
        project_id: northId,
        record_date: new Date().toISOString().slice(0, 10),
        type: "safety",
        title: "Delete media",
        description: "Local Storage policy test",
        severity: "high",
        status: "open",
        photo: deletedRecordPhoto,
      },
    ])).error,
  ).toBeNull();

  const denied = await editor.storage
    .from(bucket)
    .remove([attached, unattachedOther, southPhoto]);
  // Storage can return HTTP success with no deleted rows when RLS denies them.
  expect(denied.error).toBeNull();
  expect(denied.data).toHaveLength(0);
  expect(await exists(attached)).toBe(true);
  expect(await exists(unattachedOther)).toBe(true);
  expect(await exists(southPhoto)).toBe(true);
  const ownerAttachedRemoval = await owner.storage.from(bucket).remove([attached]);
  expect(ownerAttachedRemoval.error).toBeNull();
  expect(ownerAttachedRemoval.data).toHaveLength(0);
  expect(await exists(attached)).toBe(true);

  const forgedInsert = await editor.from("site_issues").insert({
    id: forgedIssueId,
    organization_id: organizationId,
    project_id: northId,
    record_date: new Date().toISOString().slice(0, 10),
    type: "safety",
    title: "Forged attachment",
    description: "Must not create cleanup access",
    severity: "high",
    status: "open",
    photo: unattachedOther,
  });
  expect(forgedInsert.error).not.toBeNull();
  const forgedRow = await editor.from("site_issues")
    .select("id").eq("id", forgedIssueId);
  expect(forgedRow.error).toBeNull();
  expect(forgedRow.data).toHaveLength(0);
  const forgedCleanup = await editor.storage.from(bucket).remove([unattachedOther]);
  expect(forgedCleanup.error).toBeNull();
  expect(forgedCleanup.data).toHaveLength(0);
  expect(await exists(unattachedOther)).toBe(true);

  const forgedCorrection = await editor.from("site_issues")
    .update({ photo: unattachedCorrection }).eq("id", issueId)
    .select("id").single();
  expect(forgedCorrection.error).not.toBeNull();
  const issueAfterRejection = await editor.from("site_issues")
    .select("photo").eq("id", issueId).single();
  expect(issueAfterRejection.error).toBeNull();
  expect(issueAfterRejection.data?.photo).toBe(attached);
  const forgedCorrectionCleanup = await editor.storage.from(bucket)
    .remove([unattachedCorrection]);
  expect(forgedCorrectionCleanup.error).toBeNull();
  expect(forgedCorrectionCleanup.data).toHaveLength(0);
  expect(await exists(unattachedCorrection)).toBe(true);

  expect(
    (await editor.from("site_issues").update({ photo: null })
      .eq("id", issueId).select("id").single()).error,
  ).toBeNull();
  const detachedRemoval = await editor.storage.from(bucket).remove([attached]);
  expect(detachedRemoval.error).toBeNull();
  expect(detachedRemoval.data?.map((file) => file.name)).toEqual([attached]);
  expect(await exists(attached)).toBe(false);
  await upload(owner, attached);
  const staleGrant = await editor.storage.from(bucket).remove([attached]);
  expect(staleGrant.error).toBeNull();
  expect(staleGrant.data).toHaveLength(0);
  expect(await exists(attached)).toBe(true);
  expect((await owner.storage.from(bucket).remove([attached])).error).toBeNull();
  expect(await exists(attached)).toBe(false);

  expect(
    (await editor.from("site_issues").delete().eq("id", deleteIssueId)
      .select("id").single()).error,
  ).toBeNull();
  expect((await editor.storage.from(bucket).remove([deletedRecordPhoto])).error).toBeNull();
  expect(await exists(deletedRecordPhoto)).toBe(false);

  expect((await editor.storage.from(bucket).remove([unattachedOwn])).error).toBeNull();
  expect(await exists(unattachedOwn)).toBe(false);
});
