import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/client";
import { media } from "@/server/db/schema";
import { createEntry } from "@/server/services/entries";
import { listEntryPreviews } from "@/server/services/entry-previews";
import { entryInput, insertCast, makeTrip } from "./helpers/fixtures";
import { createTestDb } from "./helpers/test-db";

describe("previews of the trip's list", () => {
  let db: Db;
  beforeEach(() => {
    db = createTestDb();
  });

  it("count the photos and videos of each entry", () => {
    const cast = insertCast(db);
    const trip = makeTrip(db, cast.superuser);
    const make = (title: string) => {
      const result = createEntry(db, cast.publisher, trip.id, entryInput({ title, peopleIds: [cast.guest.id] }), "publish");
      if (!result.ok) throw new Error(result.reason);
      return result.entry.id;
    };
    const withMedia = make("Plage");
    const without = make("Marché");
    const row = (kind: "photo" | "video", n: number) => ({
      publicId: `${kind}-${n}-${withMedia}`,
      entryId: withMedia,
      uploaderId: cast.publisher.id,
      kind,
      filePath: `x/${kind}-${n}`,
      mimeType: kind === "photo" ? "image/jpeg" : "video/mp4",
      sizeBytes: 10,
      position: n,
      createdAt: new Date(),
    });
    db.insert(media).values([row("photo", 1), row("photo", 2), row("photo", 3), row("video", 4)]).run();

    const previews = listEntryPreviews(db, [withMedia, without]);
    expect(previews.get(withMedia)).toEqual({ photos: 3, videos: 1 });
    expect(previews.get(without)).toEqual({ photos: 0, videos: 0 });
    expect(listEntryPreviews(db, []).size).toBe(0);
  });
});
