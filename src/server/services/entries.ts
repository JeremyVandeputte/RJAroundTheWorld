import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { isValidDateString } from "@/lib/dates";
import type { Db } from "@/server/db/client";
import { entries, entryPeople, trips, users, type EntryStatus } from "@/server/db/schema";
import { canCreateEntry, canEditEntry, canEditTrip, canViewEntry, canViewTrip, canWriteEntries, type Actor } from "@/server/permissions";
import { notifyEntryPublished, notifyNewlyTagged } from "./notifications";
import { matchesFilters, type TripFilters } from "@/lib/trip-filters";
import { ensureTags, isValidTagName, setEntryTags, tagsExist, tagsOfEntries, type Tag } from "./tags";
import { tripTravelerIds } from "./travelers";
import type { Trip } from "./trips";

export type Entry = typeof entries.$inferSelect;

const NO_FILTERS: TripFilters = { dates: [], tagSlugs: [] };
export type Person = { id: number; displayName: string };

export const ENTRY_TITLE_MAX_LENGTH = 150;
export const ENTRY_BODY_MAX_LENGTH = 20_000;
export const POINT_NAME_MAX_LENGTH = 100;

export type PointInput = { lat: number; lng: number; name: string };

export type EntryInput = {
  date: string;
  title: string;
  body: string;
  /** Users identified in the entry. */
  peopleIds: number[];
  /** Existing tags chosen. Leave both tag fields out to keep the current tags. */
  tagIds?: number[];
  /** New tags typed by the author, created on save. */
  newTags?: string[];
  /** Fixed place, or start of a one-way route. */
  pointA: PointInput | null;
  /** End of a one-way route. */
  pointB: PointInput | null;
};

/**
 * - save: keep the current status (a new entry starts as a draft)
 * - publish: make the entry visible (if its trip is)
 * - unpublish: turn a published entry back into a draft
 */
export type EntryIntent = "save" | "publish" | "unpublish";

export type EntryIssue =
  | "invalid_date"
  | "invalid_title"
  | "body_too_long"
  | "invalid_point"
  | "point_b_requires_a"
  | "location_required"
  | "people_required"
  | "invalid_people"
  | "not_a_traveler"
  | "invalid_tags"
  | "invalid_tag_name";

export type EntryListItem = Pick<Entry, "id" | "date" | "title" | "status" | "authorId" | "pointAName" | "pointBName"> & {
  authorName: string;
  hasPointA: boolean;
  hasPointB: boolean;
  tags: Tag[];
};
export type EntryDetail = { entry: Entry; author: Person; people: Person[]; tags: Tag[] };

/** Journal order: most recent day first, and within a day the latest position first. */
const journalOrder = [desc(entries.date), desc(entries.dayPosition), desc(entries.id)] as const;
/** Story order (map, archive): the oldest first. */
const storyOrder = [asc(entries.date), asc(entries.dayPosition), asc(entries.id)] as const;

/** Entries of a trip the actor may see, in the order of the journal. */
export function listEntries(db: Db, actor: Actor, trip: Trip, filters: TripFilters = NO_FILTERS): EntryListItem[] {
  if (!canViewTrip(actor, trip)) return [];
  const visible = db
    .select({
      id: entries.id,
      date: entries.date,
      title: entries.title,
      status: entries.status,
      authorId: entries.authorId,
      authorName: users.displayName,
      pointAName: entries.pointAName,
      pointBName: entries.pointBName,
      hasPointA: sql<boolean>`${entries.pointALat} is not null`.mapWith(Boolean),
      hasPointB: sql<boolean>`${entries.pointBLat} is not null`.mapWith(Boolean),
    })
    .from(entries)
    .innerJoin(users, eq(users.id, entries.authorId))
    .where(eq(entries.tripId, trip.id))
    .orderBy(...journalOrder)
    .all()
    .filter((entry) => canViewEntry(actor, trip, entry));
  const tagsByEntry = tagsOfEntries(db, visible.map((entry) => entry.id));
  return visible
    .map((entry) => ({ ...entry, tags: tagsByEntry.get(entry.id) ?? [] }))
    .filter((entry) => matchesFilters(filters, { date: entry.date, tagSlugs: entry.tags.map((tag) => tag.slug) }));
}

export type EntryNeighbour = Pick<EntryListItem, "id" | "title" | "date">;

/**
 * The entries around this one in the trip's journal, as the actor sees it
 * (with the same filters when given): `previous` happened before it,
 * `next` after it. The journal lists the most recent first, so `next` is the
 * one above it in the list.
 */
export function findEntryNeighbours(
  db: Db,
  actor: Actor,
  trip: Trip,
  entryId: number,
  filters: TripFilters = NO_FILTERS,
): { previous: EntryNeighbour | null; next: EntryNeighbour | null } {
  let list = listEntries(db, actor, trip, filters);
  // Opened outside the filters (a link sent by someone): browse the whole journal.
  if (!list.some((entry) => entry.id === entryId)) list = listEntries(db, actor, trip);
  const index = list.findIndex((entry) => entry.id === entryId);
  if (index === -1) return { previous: null, next: null };
  const pick = (entry: EntryListItem | undefined): EntryNeighbour | null =>
    entry ? { id: entry.id, title: entry.title, date: entry.date } : null;
  return { previous: pick(list[index + 1]), next: pick(list[index - 1]) };
}

export type TripFilterOptions = {
  /** Days that have at least one entry the actor can see, most recent first. */
  days: string[];
  /** Tags used by those entries, alphabetically. */
  tags: Tag[];
  /** Number of entries the actor can see, before filtering. */
  total: number;
};

/** What the filters of a trip can offer: only days and tags actually used. */
export function listTripFilterOptions(db: Db, actor: Actor, trip: Trip): TripFilterOptions {
  const visible = listEntries(db, actor, trip);
  const days = [...new Set(visible.map((entry) => entry.date))];
  const tagsBySlug = new Map<string, Tag>();
  for (const entry of visible) for (const tag of entry.tags) tagsBySlug.set(tag.slug, tag);
  const tags = [...tagsBySlug.values()].sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
  return { days, tags, total: visible.length };
}

/** An entry the actor cannot see is reported exactly like one that does not exist. */
export function getEntry(db: Db, actor: Actor, trip: Trip, entryId: number): EntryDetail | null {
  const row = db
    .select({ entry: entries, authorName: users.displayName })
    .from(entries)
    .innerJoin(users, eq(users.id, entries.authorId))
    .where(and(eq(entries.id, entryId), eq(entries.tripId, trip.id)))
    .get();
  if (!row || !canViewEntry(actor, trip, row.entry)) return null;

  const people = db
    .select({ id: users.id, displayName: users.displayName })
    .from(entryPeople)
    .innerJoin(users, eq(users.id, entryPeople.userId))
    .where(eq(entryPeople.entryId, entryId))
    .orderBy(asc(sql`lower(${users.displayName})`))
    .all();
  const tags = tagsOfEntries(db, [entryId]).get(entryId) ?? [];
  return { entry: row.entry, author: { id: row.entry.authorId, displayName: row.authorName }, people, tags };
}

/**
 * Accounts that can be identified in an entry of this trip, for people allowed
 * to write one: its travellers, or every active account when the trip has no
 * list of travellers.
 */
export function listTaggableUsers(db: Db, actor: Actor, trip: Pick<Trip, "id">): Person[] {
  if (!canWriteEntries(actor)) return [];
  const travelers = tripTravelerIds(db, trip.id);
  return db
    .select({ id: users.id, displayName: users.displayName })
    .from(users)
    .where(travelers.length > 0 ? and(eq(users.isActive, true), inArray(users.id, travelers)) : eq(users.isActive, true))
    .orderBy(asc(sql`lower(${users.displayName})`))
    .all();
}

/**
 * With a list of travellers, only they can be identified; people identified
 * before (removed from the list since) can stay.
 */
function outsideTravelers(db: Db, tripId: number, peopleIds: number[], alreadyIdentified: number[] = []): boolean {
  const travelers = tripTravelerIds(db, tripId);
  if (travelers.length === 0) return false;
  return peopleIds.some((id) => !travelers.includes(id) && !alreadyIdentified.includes(id));
}

function isValidPoint(point: PointInput): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180 &&
    point.name.trim().length <= POINT_NAME_MAX_LENGTH
  );
}

function validate(db: Db, input: EntryInput, resultingStatus: EntryStatus): EntryIssue | null {
  if (!isValidDateString(input.date)) return "invalid_date";
  const title = input.title.trim();
  if (title.length === 0 || title.length > ENTRY_TITLE_MAX_LENGTH) return "invalid_title";
  if (input.body.length > ENTRY_BODY_MAX_LENGTH) return "body_too_long";

  if ((input.pointA && !isValidPoint(input.pointA)) || (input.pointB && !isValidPoint(input.pointB))) {
    return "invalid_point";
  }
  if (input.pointB && !input.pointA) return "point_b_requires_a";
  // A draft can be saved without a place; a published entry needs one.
  if (resultingStatus === "published" && !input.pointA) return "location_required";

  const peopleIds = [...new Set(input.peopleIds)];
  // Same rule as the place: optional for a draft, required once published.
  if (resultingStatus === "published" && peopleIds.length === 0) return "people_required";
  if (peopleIds.length > 0) {
    const known = db.select({ id: users.id }).from(users).where(inArray(users.id, peopleIds)).all();
    if (known.length !== peopleIds.length) return "invalid_people";
  }
  if (input.tagIds && !tagsExist(db, input.tagIds)) return "invalid_tags";
  if (input.newTags && !input.newTags.every(isValidTagName)) return "invalid_tag_name";
  return null;
}

/** Applies the chosen and newly typed tags, unless the input leaves tags out. */
function applyTags(db: Db, entryId: number, input: EntryInput, now: Date): void {
  if (input.tagIds === undefined && input.newTags === undefined) return;
  setEntryTags(db, entryId, [...(input.tagIds ?? []), ...ensureTags(db, input.newTags ?? [], now)]);
}

function entryValues(input: EntryInput) {
  return {
    date: input.date,
    title: input.title.trim(),
    body: input.body.replace(/\r\n?/g, "\n").trim(),
    pointALat: input.pointA?.lat ?? null,
    pointALng: input.pointA?.lng ?? null,
    pointAName: input.pointA?.name.trim() || null,
    pointBLat: input.pointB?.lat ?? null,
    pointBLng: input.pointB?.lng ?? null,
    pointBName: input.pointB?.name.trim() || null,
  };
}

/** Position that puts an entry last in its day, so first in the journal. */
function nextDayPosition(db: Db, tripId: number, date: string): number {
  const row = db
    .select({ highest: sql<number | null>`max(${entries.dayPosition})` })
    .from(entries)
    .where(and(eq(entries.tripId, tripId), eq(entries.date, date)))
    .get();
  return (row?.highest ?? 0) + 1;
}

function replacePeople(db: Db, entryId: number, peopleIds: number[]): void {
  db.delete(entryPeople).where(eq(entryPeople.entryId, entryId)).run();
  const unique = [...new Set(peopleIds)];
  if (unique.length > 0) {
    db.insert(entryPeople).values(unique.map((userId) => ({ entryId, userId }))).run();
  }
}

export type SaveEntryResult =
  | { ok: true; entry: Entry; trip: Trip }
  | { ok: false; reason: "forbidden" | "not_found" | EntryIssue };

export function createEntry(
  db: Db,
  actor: Actor,
  tripId: number,
  input: EntryInput,
  intent: Exclude<EntryIntent, "unpublish">,
  now = new Date(),
): SaveEntryResult {
  const trip = db.select().from(trips).where(eq(trips.id, tripId)).get();
  if (!trip || !canViewTrip(actor, trip)) return { ok: false, reason: "not_found" };
  if (!actor || !canCreateEntry(actor, trip)) return { ok: false, reason: "forbidden" };

  const status: EntryStatus = intent === "publish" ? "published" : "draft";
  const issue = validate(db, input, status);
  if (issue) return { ok: false, reason: issue };
  if (outsideTravelers(db, trip.id, input.peopleIds)) return { ok: false, reason: "not_a_traveler" };

  const entry = db.transaction((tx) => {
    const created = tx
      .insert(entries)
      .values({
        ...entryValues(input),
        tripId: trip.id,
        authorId: actor.id,
        dayPosition: nextDayPosition(tx as unknown as Db, trip.id, input.date),
        status,
        publishedAt: status === "published" ? now : null,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    replacePeople(tx as unknown as Db, created.id, input.peopleIds);
    applyTags(tx as unknown as Db, created.id, input, now);
    if (status === "published") notifyEntryPublished(tx as unknown as Db, actor.id, trip, created, now);
    return created;
  });
  return { ok: true, entry, trip };
}

/** Loads an entry with its trip for a change; hides what the actor cannot see. */
function findEditable(db: Db, actor: Actor, entryId: number): { ok: true; entry: Entry; trip: Trip } | { ok: false; reason: "forbidden" | "not_found" } {
  const row = db
    .select({ entry: entries, trip: trips })
    .from(entries)
    .innerJoin(trips, eq(trips.id, entries.tripId))
    .where(eq(entries.id, entryId))
    .get();
  if (!row || !canViewEntry(actor, row.trip, row.entry)) return { ok: false, reason: "not_found" };
  if (!canEditEntry(actor, row.trip, row.entry)) return { ok: false, reason: "forbidden" };
  return { ok: true, entry: row.entry, trip: row.trip };
}

export function updateEntry(
  db: Db,
  actor: Actor,
  entryId: number,
  input: EntryInput,
  intent: EntryIntent,
  now = new Date(),
): SaveEntryResult {
  const found = findEditable(db, actor, entryId);
  if (!found.ok) return found;

  const status: EntryStatus =
    intent === "publish" ? "published" : intent === "unpublish" ? "draft" : found.entry.status;
  const issue = validate(db, input, status);
  if (issue) return { ok: false, reason: issue };
  const identified = db.select({ id: entryPeople.userId }).from(entryPeople).where(eq(entryPeople.entryId, entryId)).all().map((row) => row.id);
  if (outsideTravelers(db, found.trip.id, input.peopleIds, identified)) return { ok: false, reason: "not_a_traveler" };

  const entry = db.transaction((tx) => {
    const updated = tx
      .update(entries)
      .set({
        ...entryValues(input),
        // Moved to another day: it goes first in that day of the journal.
        ...(input.date !== found.entry.date ? { dayPosition: nextDayPosition(tx as unknown as Db, found.trip.id, input.date) } : {}),
        status,
        // Date of the first publication: kept when an entry is unpublished.
        publishedAt: found.entry.publishedAt ?? (status === "published" ? now : null),
        updatedAt: now,
      })
      .where(eq(entries.id, entryId))
      .returning()
      .get();
    replacePeople(tx as unknown as Db, entryId, input.peopleIds);
    applyTags(tx as unknown as Db, entryId, input, now);
    // Only the first publication notifies: unpublishing and publishing again does not.
    const isFirstPublication = found.entry.publishedAt === null && status === "published";
    if (updated && actor && isFirstPublication) notifyEntryPublished(tx as unknown as Db, actor.id, found.trip, updated, now);
    // People identified after the first publication are told separately.
    else if (updated && actor) notifyNewlyTagged(tx as unknown as Db, actor.id, found.trip, updated, now);
    return updated;
  });
  return entry ? { ok: true, entry, trip: found.trip } : { ok: false, reason: "not_found" };
}

/**
 * Deletes an entry with its media rows and notifications.
 * The caller must then remove the entry's media files from disk.
 */
export function deleteEntry(db: Db, actor: Actor, entryId: number): { ok: true; trip: Trip } | { ok: false; reason: "forbidden" | "not_found" } {
  const found = findEditable(db, actor, entryId);
  if (!found.ok) return found;
  db.delete(entries).where(eq(entries.id, entryId)).run();
  return { ok: true, trip: found.trip };
}

export type MoveDirection = "up" | "down";

/**
 * Moves an entry up or down among the entries of its day, as the journal shows
 * them to the actor ("up" is higher in the journal, so later in the day). Only
 * the people who can modify the trip may do it. Entries the actor cannot see
 * (other people's drafts) keep their place.
 */
export function moveEntry(
  db: Db,
  actor: Actor,
  entryId: number,
  direction: MoveDirection,
): { ok: true; trip: Trip; moved: boolean } | { ok: false; reason: "forbidden" | "not_found" } {
  const row = db
    .select({ entry: entries, trip: trips })
    .from(entries)
    .innerJoin(trips, eq(trips.id, entries.tripId))
    .where(eq(entries.id, entryId))
    .get();
  if (!row || !canViewEntry(actor, row.trip, row.entry)) return { ok: false, reason: "not_found" };
  if (!canEditTrip(actor, row.trip)) return { ok: false, reason: "forbidden" };

  // Every entry of the day, in journal order; the actor only sees some of them.
  const day = db
    .select({ id: entries.id, status: entries.status, authorId: entries.authorId })
    .from(entries)
    .where(and(eq(entries.tripId, row.trip.id), eq(entries.date, row.entry.date)))
    .orderBy(...journalOrder)
    .all();
  const visible = day.filter((entry) => canViewEntry(actor, row.trip, entry));
  const index = visible.findIndex((entry) => entry.id === entryId);
  const other = visible[direction === "up" ? index - 1 : index + 1];
  if (index === -1 || !other) return { ok: true, trip: row.trip, moved: false };

  // The two entries swap places; the ones the actor cannot see stay where they are.
  const order = day.map((entry) => entry.id);
  const [a, b] = [order.indexOf(entryId), order.indexOf(other.id)];
  [order[a], order[b]] = [order[b]!, order[a]!];
  db.transaction((tx) => {
    // Numbered again from the bottom of the journal: the first one gets the highest position.
    order.forEach((id, position) => {
      tx.update(entries).set({ dayPosition: order.length - position }).where(eq(entries.id, id)).run();
    });
  });
  return { ok: true, trip: row.trip, moved: true };
}

export type MapPoint = { lat: number; lng: number; name: string | null };
export type MapEntry = Pick<Entry, "id" | "title" | "date"> & { pointA: MapPoint; pointB: MapPoint | null };

/**
 * Places shown on a trip's map: one or two points per published entry the
 * actor may see. Drafts never appear on the map, even for their author.
 */
export function listTripMapEntries(db: Db, actor: Actor, trip: Trip, filters: TripFilters = NO_FILTERS): MapEntry[] {
  if (!canViewTrip(actor, trip)) return [];
  const published = db
    .select()
    .from(entries)
    .where(and(eq(entries.tripId, trip.id), eq(entries.status, "published")))
    .orderBy(...storyOrder)
    .all()
    .filter((entry) => canViewEntry(actor, trip, entry));
  const tagsByEntry = tagsOfEntries(db, published.map((entry) => entry.id));
  return published
    .filter((entry) =>
      matchesFilters(filters, { date: entry.date, tagSlugs: (tagsByEntry.get(entry.id) ?? []).map((tag) => tag.slug) }),
    )
    .flatMap((entry) => {
      if (entry.pointALat === null || entry.pointALng === null) return [];
      const pointB =
        entry.pointBLat !== null && entry.pointBLng !== null
          ? { lat: entry.pointBLat, lng: entry.pointBLng, name: entry.pointBName }
          : null;
      return [
        {
          id: entry.id,
          title: entry.title,
          date: entry.date,
          pointA: { lat: entry.pointALat, lng: entry.pointALng, name: entry.pointAName },
          pointB,
        },
      ];
    });
}
