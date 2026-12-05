import { inArray, sql } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { media } from "@/server/db/schema";

/** What a card of the trip's list shows besides the title: how many photos and videos. */
export type EntryPreview = { photos: number; videos: number };

/** Previews of entries the caller already listed for this viewer. */
export function listEntryPreviews(db: Db, entryIds: number[]): Map<number, EntryPreview> {
  const previews = new Map<number, EntryPreview>(entryIds.map((id) => [id, { photos: 0, videos: 0 }]));
  if (entryIds.length === 0) return previews;
  const counts = db
    .select({ entryId: media.entryId, kind: media.kind, count: sql<number>`count(*)` })
    .from(media)
    .where(inArray(media.entryId, entryIds))
    .groupBy(media.entryId, media.kind)
    .all();
  for (const { entryId, kind, count } of counts) {
    const preview = entryId === null ? undefined : previews.get(entryId);
    if (!preview) continue;
    if (kind === "photo") preview.photos = count;
    else preview.videos = count;
  }
  return previews;
}
