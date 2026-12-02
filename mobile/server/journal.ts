import { isCalendarDay, kolkataDay } from "@/lib/dashboard-date-range";
import { z } from "zod";
import type { JournalEntry, JournalPage } from "../shared/contracts";
import { ApiError, dataOrThrow } from "./errors";
import { recordingScope } from "./recording-data";
import type { Client, SiteContext } from "./workspace";

const fields = z.object({ works: z.string().optional(), remarks: z.string().optional() });
const photos = z.array(z.object({ id: z.string(), caption: z.string().default("") }));
const pageSize = 12;

export function diaryPreview(entry: { id: string; works?: string; remarks?: string; photos: { id: string; caption: string }[] }): Omit<JournalEntry, "date"> {
  const first = entry.photos[0];
  return {
    id: entry.id, works: entry.works ?? "", remarks: entry.remarks ?? "", photoCount: entry.photos.length,
    photo: first ? { id: first.id, caption: first.caption, mime: "image/jpeg" } : undefined,
  };
}

export async function siteJournal(client: Client, context: SiteContext, before: string | null): Promise<JournalPage> {
  await recordingScope(client, context, "daily-work-notes");
  const today = kolkataDay();
  if (before && (!isCalendarDay(before) || before > today)) throw new ApiError(400, "Choose a valid journal date.");
  // Work Diary has at most one saved record for each site and day.
  let query = client.from("default_tracking_entries").select("id,record_date,field_values,diary_photos")
    .eq("project_id", context.site.id).eq("organization_id", context.companyId).eq("metric_id", "daily-work-notes")
    .lte("record_date", today);
  if (context.site.earliestDay) query = query.gte("record_date", context.site.earliestDay);
  if (before) query = query.lt("record_date", before);
  const rows = dataOrThrow(await query.order("record_date", { ascending: false }).limit(pageSize + 1)) ?? [];
  const entries = rows.slice(0, pageSize).map(row => {
    const content = fields.safeParse(row.field_values);
    const attachments = photos.safeParse(row.diary_photos);
    return { date: row.record_date, ...diaryPreview({
      id: row.id, ...content.data, photos: attachments.data ?? [],
    }) };
  });
  return { entries, before: rows.length > pageSize ? entries.at(-1)?.date : undefined };
}
