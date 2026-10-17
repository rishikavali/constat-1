/** Supabase caps a SELECT response. Never feed a partial history to totals.
 * Callers retain their scope filters and append a unique ID to their ordering.
 * A changed count/duplicate page is retried by the screen, never shown as zero.
 */
export async function readAllRows<T extends { id: string }>(
  page: (from: number, to: number) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
    count: number | null;
  }>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let total: number | null = null;
  for (;;) {
    const result = await page(rows.length, rows.length + 499);
    if (result.error) throw new Error(result.error.message);
    if (result.count === null || result.data === null)
      throw new Error("The complete site history could not be checked. Retry loading this page.");
    if (total !== null && total !== result.count)
      throw new Error("Site records changed while loading. Retry to load the latest history.");
    total = result.count;
    for (const row of result.data) {
      if (seen.has(row.id))
        throw new Error("Site records changed while loading. Retry to load the latest history.");
      seen.add(row.id);
      rows.push(row);
    }
    if (rows.length === total) return { data: rows, error: null };
    if (!result.data.length || rows.length > total)
      throw new Error("The complete site history could not be loaded. Retry loading this page.");
  }
}
