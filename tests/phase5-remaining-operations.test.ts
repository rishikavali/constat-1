import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MediaReadError } from "@/components/cloud-media";
import {
  accountFromRow,
  attendanceFromRow,
  cloudLoadFailure,
  customDefinitionFromRow,
  customEntryFromRow,
  dieselFromRow,
  employeeFromRow,
  issueFromRow,
  materialFromRow,
  operationalErrorMessage,
  storeUsageFromRow,
} from "@/lib/supabase/operations";
import {
  isEmbeddedPhoto,
  isPrivateMediaPath,
  downloadPrivateMedia,
  mediaPathBelongsToRecord,
  mediaPaths,
  queueMediaCleanup,
  removePrivateMedia,
  retryPendingMediaCleanup,
  uploadRecordMedia,
} from "@/lib/supabase/media";

afterEach(() => vi.unstubAllGlobals());

const stamp = "2026-09-25T10:00:00.000Z";
const organizationId = "10000000-0000-0000-0000-000000000001";
const projectId = "20000000-0000-0000-0000-000000000001";
const id = "30000000-0000-0000-0000-000000000001";
const validPhoto = `data:image/jpeg;base64,${readFileSync(new URL("./fixtures/attachment-valid.jpg", import.meta.url)).toString("base64")}`;
const audit = {
  entry_created_at: null,
  created_at: stamp,
  updated_at: stamp,
  created_by: null,
  updated_by: null,
};

describe("remaining Phase 5 Supabase mappings", () => {
  it("settles an unexpected cloud read exception as a retryable failure", () => {
    expect(cloudLoadFailure(new Error("network interrupted"))).toEqual({
      data: {},
      loading: false,
      error: "network interrupted",
    });
  });

  it("maps workforce rows into the established browser model", () => {
    expect(
      employeeFromRow({
        id,
        organization_id: organizationId,
        project_id: projectId,
        name: "Site Engineer",
        designation: "Engineer",
        employee_type: "technical",
        employee_code: null,
        status: "inactive",
        ...audit,
      }),
    ).toMatchObject({
      id,
      projectId,
      name: "Site Engineer",
      code: "",
      status: "Inactive",
    });
    expect(
      attendanceFromRow({
        id,
        organization_id: organizationId,
        project_id: projectId,
        employee_id: "40000000-0000-0000-0000-000000000001",
        record_date: "2026-09-25",
        status: "present",
        notes: null,
        ...audit,
      }),
    ).toMatchObject({ date: "2026-09-25", status: "Present", notes: "" });
  });

  it("maps material and store values without losing project scope", () => {
    expect(
      materialFromRow({
        id,
        organization_id: organizationId,
        project_id: projectId,
        material: "steel",
        transaction_type: "consumed",
        quantity: 4.25,
        record_date: "2026-09-25",
        supplier: null,
        reference: null,
        vehicle: null,
        consumption_area: "structural",
        legacy_area_missing: false,
        notes: null,
        ...audit,
      }),
    ).toMatchObject({
      projectId,
      material: "Steel",
      type: "Consumed",
      area: "Structural",
      quantity: 4.25,
    });
    expect(
      storeUsageFromRow({
        id,
        organization_id: organizationId,
        project_id: projectId,
        store_item_id: "40000000-0000-0000-0000-000000000002",
        record_date: "2026-09-25",
        used: false,
        quantity: null,
        team: null,
        work_area: null,
        notes: null,
        ...audit,
      }),
    ).toMatchObject({ projectId, used: "No", quantity: null });
  });

  it("maps numbered accounts, diesel and issue relationships", () => {
    expect(
      accountFromRow({
        id,
        organization_id: organizationId,
        project_id: projectId,
        entry_number: "SITE-0007",
        record_date: "2026-09-25",
        entry_type: "expense",
        category_id: "40000000-0000-0000-0000-000000000003",
        description: "Repair",
        amount: 1500,
        payment_mode: "bank_transfer",
        party: "Vendor",
        reference: null,
        photo: null,
        notes: null,
        ...audit,
      }),
    ).toMatchObject({
      entryNumber: "SITE-0007",
      type: "Expense",
      paymentMode: "Bank Transfer",
      photo: "",
    });
    expect(
      dieselFromRow({
        id,
        organization_id: organizationId,
        project_id: projectId,
        machine_id: "40000000-0000-0000-0000-000000000004",
        record_date: "2026-09-25",
        litres: 25,
        cost_per_litre: 92,
        total_amount: null,
        meter_reading: 1250,
        meter_unit: null,
        meter_photo: `${organizationId}/${projectId}/diesel/${id}/meter.jpg`,
        bill_photo: null,
        legacy_missing_bill: true,
        notes: null,
        ...audit,
      }),
    ).toMatchObject({ litres: 25, costPerLitre: 92, legacyMissingBill: true });
    expect(
      issueFromRow({
        id,
        organization_id: organizationId,
        project_id: projectId,
        record_date: "2026-09-25",
        recorded_time: "08:30:00",
        type: "store_equipment_breakdown",
        title: "Pump fault",
        description: "Inspection required",
        severity: "critical",
        status: "in_progress",
        machine_id: null,
        store_item_id: "40000000-0000-0000-0000-000000000002",
        location: null,
        reported_by_name: null,
        photo: null,
        resolution_notes: null,
        resolved_date: null,
        resolved_at: null,
        assigned_to: null,
        assigned_to_name: null,
        target_resolution_date: null,
        resolved_by: null,
        resolved_by_name: null,
        ...audit,
      }),
    ).toMatchObject({
      time: "08:30",
      type: "Store Equipment Breakdown",
      severity: "Critical",
      status: "In Progress",
    });
  });

  it("maps typed Custom Tracking values and dashboard configuration", () => {
    const definition = customDefinitionFromRow({
      id,
      organization_id: organizationId,
      project_id: projectId,
      name: "Water used",
      description: null,
      data_type: "number",
      unit: "L",
      show_on_dashboard: true,
      status: "active",
      has_recorded_history: true,
      configuration_version: 1,
      configuration_versions: [],
      parameters: [],
      ...audit,
    });
    expect(definition).toMatchObject({
      dataType: "number",
      unit: "L",
      showOnDashboard: true,
      status: "Active",
    });
    expect(
      customEntryFromRow({
        id: "30000000-0000-0000-0000-000000000002",
        organization_id: organizationId,
        project_id: projectId,
        definition_snapshot: null,
      definition_id: id,
        record_date: "2026-09-25",
        number_value: 225.5,
        parameter_values: null,
        text_value: null,
        boolean_value: null,
        date_value: null,
        ...audit,
      }),
    ).toMatchObject({ definitionId: id, value: "225.5" });
  });

  it("keeps media paths private and presents integrity failures clearly", () => {
    const path = `${organizationId}/${projectId}/issues/${id}/photo.jpg`;
    expect(isEmbeddedPhoto(validPhoto)).toBe(true);
    expect(
      mediaPaths({
        id,
        projectId,
        date: "2026-09-25",
        time: "",
        type: "Safety",
        title: "Barricade",
        description: "Replace barricade",
        severity: "High",
        status: "Open",
        machineId: "",
        storeItemId: "",
        location: "",
        reportedBy: "",
        photo: path,
        resolutionNotes: "",
        resolvedDate: "",
        createdAt: stamp,
        updatedAt: stamp,
      }),
    ).toEqual([path]);
    expect(operationalErrorMessage({ code: "23503" })).toContain("Deactivate");
    expect(operationalErrorMessage({ code: "42501" })).toContain("permission");
    expect(operationalErrorMessage({ code: "23505" })).toContain("already exists");
  });

  it("scopes generated media paths to one project and record", () => {
    const path = `${organizationId}/${projectId}/issues/${id}/photo-safe.jpg`;
    expect(isPrivateMediaPath(path)).toBe(true);
    expect(
      mediaPathBelongsToRecord(
        path,
        organizationId,
        projectId,
        "issues",
        id,
      ),
    ).toBe(true);
    expect(
      mediaPathBelongsToRecord(
        path,
        organizationId,
        "20000000-0000-0000-0000-000000000099",
        "issues",
        id,
      ),
    ).toBe(false);
    expect(isPrivateMediaPath("../../unscoped.jpg")).toBe(false);
  });

  it("removes an earlier upload when a later record photo fails", async () => {
    const uploaded: string[] = [];
    const removed: string[] = [];
    let uploadCount = 0;
    const client = {
      storage: {
        from: () => ({
          upload: async (path: string) => {
            uploadCount += 1;
            if (uploadCount === 2)
              return { data: null, error: new Error("upload failed") };
            uploaded.push(path);
            return { data: { path }, error: null };
          },
          remove: async (paths: string[]) => {
            removed.push(...paths);
            return { data: [], error: null };
          },
        }),
      },
    } as unknown as Parameters<typeof uploadRecordMedia>[0];
    const record = {
      id,
      projectId,
      machineId: "40000000-0000-0000-0000-000000000004",
      date: "2026-09-25",
      litres: 25,
      costPerLitre: 92,
      meterReading: 1250,
      photo: validPhoto,
      billPhoto: validPhoto,
      legacyMissingBill: false,
      notes: "",
      createdAt: stamp,
      updatedAt: stamp,
    };

    await expect(
      uploadRecordMedia(client, "diesel", record, organizationId),
    ).rejects.toThrow("upload failed");
    expect(uploaded).toHaveLength(1);
    expect(removed).toEqual(uploaded);
  });

  it("gives new private uploads no browser-cache lifetime", async () => {
    const upload = vi.fn(async () => ({ data: { path: "saved" }, error: null }));
    const client = {
      storage: { from: () => ({ upload }) },
    } as unknown as Parameters<typeof uploadRecordMedia>[0];
    const record = {
      id,
      projectId,
      date: "2026-09-25",
      time: "08:30",
      type: "Safety" as const,
      title: "Barrier",
      description: "Inspect barrier",
      severity: "High" as const,
      status: "Open" as const,
      machineId: "",
      storeItemId: "",
      location: "",
      reportedBy: "",
      photo: validPhoto,
      resolutionNotes: "",
      resolvedDate: "",
      createdAt: stamp,
      updatedAt: stamp,
    };
    await uploadRecordMedia(client, "issues", record, organizationId);
    expect(upload).toHaveBeenCalledWith(
      expect.stringContaining(`${organizationId}/${projectId}/issues/${id}/`),
      expect.any(Blob),
      { contentType: "image/jpeg", cacheControl: "0", upsert: false },
    );
  });

  it("bypasses the browser cache and varies each authenticated photo download", async () => {
    const download = vi.fn(
      async (
        path: string,
        options: { cacheNonce: string },
        fetchOptions: { cache: string },
      ) => {
        void path;
        void options;
        void fetchOptions;
        return {
          data: new Blob(["photo"], { type: "image/jpeg" }),
          error: null,
        };
      },
    );
    const client = {
      storage: { from: () => ({ download }) },
    } as unknown as Parameters<typeof downloadPrivateMedia>[0];
    const path = `${organizationId}/${projectId}/issues/${id}/photo.jpg`;
    await downloadPrivateMedia(client, path);
    await downloadPrivateMedia(client, path);
    expect(download).toHaveBeenCalledTimes(2);
    expect(download.mock.calls[0]?.[0]).toBe(path);
    expect(download.mock.calls[1]?.[0]).toBe(path);
    for (const call of download.mock.calls) {
      expect(call[1]).toEqual({ cacheNonce: expect.any(String) });
      expect(call[2]).toEqual({ cache: "no-store" });
    }
    expect(download.mock.calls[0]?.[1].cacheNonce).not.toBe(
      download.mock.calls[1]?.[1].cacheNonce,
    );
    await expect(downloadPrivateMedia(client, "../other-photo.jpg")).rejects.toThrow(
      "The private attachment path is invalid.",
    );
    const nonExpensePdf = `${organizationId}/${projectId}/issues/${id}/bill.pdf`;
    await expect(downloadPrivateMedia(client, nonExpensePdf)).rejects.toThrow(
      "The private attachment path is invalid.",
    );
    expect(download).toHaveBeenCalledTimes(2);
  });

  it("never sends unscoped cleanup paths to Storage", async () => {
    const removed: string[][] = [];
    const safe = `${organizationId}/${projectId}/issues/${id}/photo.jpg`;
    const client = {
      storage: {
        from: () => ({
          remove: async (paths: string[]) => {
            removed.push(paths);
            return { data: [{ name: safe }], error: null };
          },
        }),
      },
    } as unknown as Parameters<typeof removePrivateMedia>[0];

    await expect(
      removePrivateMedia(client, ["../../unscoped.jpg", safe]),
    ).resolves.toBe(true);
    expect(removed).toEqual([[safe]]);
  });

  it("keeps RLS-denied and partially removed photos queued until Storage confirms deletion", async () => {
    const items = new Map<string, string>();
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    });
    const first = `${organizationId}/${projectId}/issues/${id}/first.jpg`;
    const second = `${organizationId}/${projectId}/issues/${id}/second.jpg`;
    const responses = [
      { data: [{ name: first }], error: null },
      { data: [], error: null },
      { data: [{ name: second }], error: null },
    ];
    const attempted: string[][] = [];
    const client = {
      storage: {
        from: () => ({
          remove: async (paths: string[]) => {
            attempted.push(paths);
            return responses.shift();
          },
        }),
      },
    } as unknown as Parameters<typeof removePrivateMedia>[0];

    queueMediaCleanup([first]);
    await expect(removePrivateMedia(client, [first, second])).resolves.toBe(false);
    expect([...items.values()].map((value) => JSON.parse(value))).toEqual([[second]]);
    await retryPendingMediaCleanup(client, organizationId, projectId);
    expect([...items.values()].map((value) => JSON.parse(value))).toEqual([[second]]);
    await retryPendingMediaCleanup(client, organizationId, projectId);
    expect(items.size).toBe(0);
    expect(attempted).toEqual([[first, second], [second], [second]]);
  });

  it("renders a visible, retryable private-photo error", () => {
    const markup = renderToStaticMarkup(
      createElement(MediaReadError, { onRetry: () => undefined }),
    );
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("This private photo could not be loaded.");
    expect(markup).toContain("Retry photo");
  });
});
