import { describe, expect, it, vi } from "vitest";
import { accountSchema } from "@/lib/operations-models";
import type { createClient } from "@/lib/supabase/client";
import { saveNewCloudExpense, UnconfirmedExpenseSave } from "@/lib/supabase/operations";

const company = "10000000-0000-4000-8000-000000000001";
const site = "10000000-0000-4000-8000-000000000002";
const id = "10000000-0000-4000-8000-000000000003";
const expense = accountSchema.parse({
  id, projectId: site, date: "2026-12-03", type: "Expense", entryNumber: "AUTO",
  amount: 167.4212345, description: "  QA transport  ", photo: `${company}/${site}/accounts/${id}/bill.jpg`,
  createdAt: "2026-12-03T10:00:00Z", updatedAt: "2026-12-03T10:00:00Z",
});
const row = {
  id: expense.id, project_id: expense.projectId, organization_id: company, created_by: "employee-1",
  record_date: expense.date, entry_type: "expense", entry_number: "SITE-0001", description: "QA transport",
  amount: 167.421235, photo: expense.photo, category_id: null, payment_mode: null, party: null, reference: null,
  notes: null, created_at: expense.createdAt, updated_at: expense.updatedAt,
};

function fixture() {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), insert: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: row, error: null, status: 201 }),
    maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
  };
  const getUser = vi.fn().mockResolvedValue({ data: { user: { id: row.created_by } }, error: null });
  const from = vi.fn(() => query);
  return { query, getUser, from, client: { from, auth: { getUser } } as unknown as ReturnType<typeof createClient> };
}

describe("Website expense retry", () => {
  it("recovers a committed expense through a scoped read after losing the save response", async () => {
    const { client, query, from } = fixture();
    query.single.mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" }, status: 0 });
    await expect(saveNewCloudExpense(client, expense, company, false)).rejects.toBeInstanceOf(UnconfirmedExpenseSave);

    const saved = await saveNewCloudExpense(client, expense, company, true);
    expect(saved).toMatchObject({ id: expense.id, entryNumber: row.entry_number, amount: row.amount, photo: expense.photo });
    expect(from).toHaveBeenCalledWith("account_entries");
    expect(query.eq.mock.calls).toEqual([["id", expense.id], ["organization_id", company], ["project_id", expense.projectId]]);
    expect(query.insert).toHaveBeenCalledOnce();
  });

  it("inserts with the original draft ID when the initial save failed before commit", async () => {
    const { client, query } = fixture();
    query.single.mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" }, status: 0 });
    query.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(saveNewCloudExpense(client, expense, company, false)).rejects.toBeInstanceOf(UnconfirmedExpenseSave);

    await expect(saveNewCloudExpense(client, expense, company, true)).resolves.toMatchObject({ id: expense.id });
    expect(query.insert).toHaveBeenCalledTimes(2);
    expect(query.insert.mock.calls[0]).toEqual(query.insert.mock.calls[1]);
    expect(query.insert).toHaveBeenLastCalledWith(expect.objectContaining({ id: expense.id, photo: expense.photo }));
  });

  it.each([
    { id: "expense-2" }, { organization_id: "company-2" }, { project_id: "site-2" },
    { created_by: "employee-2" }, { photo: "other.jpg" }, { description: "Other expense" },
    { amount: 42 }, { record_date: "2026-12-02" }, { entry_type: "receipt" }, { party: "Edited payee" },
  ])("rejects a mismatched record (%j) without writing", async (changed) => {
    const { client, query } = fixture();
    query.maybeSingle.mockResolvedValueOnce({ data: { ...row, ...changed }, error: null });
    await expect(saveNewCloudExpense(client, expense, company, true)).rejects.toThrow("differs from this draft");
    expect(query.insert).not.toHaveBeenCalled();
  });

  it("keeps the save unconfirmed when reconciliation is unavailable", async () => {
    const { client, query } = fixture();
    query.maybeSingle.mockResolvedValueOnce({ data: null, error: { message: "Network unavailable" } });
    await expect(saveNewCloudExpense(client, expense, company, true)).rejects.toBeInstanceOf(UnconfirmedExpenseSave);
    expect(query.insert).not.toHaveBeenCalled();
  });

  it("requires the signed-in creator to confirm a matching row", async () => {
    const { client, query, getUser } = fixture();
    getUser.mockResolvedValueOnce({ data: { user: null }, error: { message: "Session unavailable" } });
    await expect(saveNewCloudExpense(client, expense, company, true)).rejects.toBeInstanceOf(UnconfirmedExpenseSave);
    expect(query.insert).not.toHaveBeenCalled();
  });

  it("does not turn rejected writes into success", async () => {
    const { client, query } = fixture();
    const denied = { code: "42501", message: "Site is read-only" };
    query.single.mockResolvedValueOnce({ data: null, error: denied, status: 403 });
    await expect(saveNewCloudExpense(client, expense, company, false)).rejects.toEqual(denied);
    expect(query.maybeSingle).not.toHaveBeenCalled();
  });
});
