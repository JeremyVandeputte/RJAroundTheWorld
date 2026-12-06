import { beforeEach, describe, expect, it } from "vitest";
import { filtersToQuery, hasActiveFilters, matchesFilters, parseTripFilters, toggleDay } from "@/lib/trip-filters";
import type { Db } from "@/server/db/client";
import type { Actor } from "@/server/permissions";
import {
  createEntry,
  listEntries,
  listTripFilterOptions,
  listTripMapEntries,
  type EntryInput,
} from "@/server/services/entries";
import { listTags } from "@/server/services/tags";
import { createTrip, type Trip } from "@/server/services/trips";
import { entryInput, insertCast, tripInput, makeTrip } from "./helpers/fixtures";
import { createTestDb } from "./helpers/test-db";

describe("reading filters from the address", () => {
  it("reads days and tags, in both forms", () => {
    expect(parseTripFilters({ jour: "2026-11-14", tags: "plage,randonnee" })).toEqual({
      dates: ["2026-11-14"],
      tagSlugs: ["plage", "randonnee"],
    });
    // Several days: as written by the site, or as sent by the form without JavaScript; kept in order.
    expect(parseTripFilters({ jour: "2026-11-20,2026-11-14" }).dates).toEqual(["2026-11-14", "2026-11-20"]);
    expect(parseTripFilters({ jour: ["2026-11-20", "2026-11-14", "2026-11-14"] }).dates).toEqual(["2026-11-14", "2026-11-20"]);
    expect(parseTripFilters({ tags: ["plage", "ville"] })).toEqual({ dates: [], tagSlugs: ["plage", "ville"] });
    expect(parseTripFilters({})).toEqual({ dates: [], tagSlugs: [] });
  });

  it("ignores anything malformed", () => {
    expect(parseTripFilters({ jour: "2026-02-30", tags: "Plage,<script>, ,a--b,plage,plage" })).toEqual({
      dates: [],
      tagSlugs: ["plage"],
    });
    expect(parseTripFilters({ jour: "2026-11-14,hier,2026-13-01" }).dates).toEqual(["2026-11-14"]);
    expect(parseTripFilters({ tags: Array.from({ length: 50 }, (_, i) => `t${i}`).join(",") }).tagSlugs).toHaveLength(20);
  });

  it("writes them back into the address", () => {
    expect(filtersToQuery({ dates: ["2026-11-14"], tagSlugs: ["plage", "ville"] })).toBe("?jour=2026-11-14&tags=plage%2Cville");
    expect(filtersToQuery({ dates: ["2026-11-20", "2026-11-14"], tagSlugs: [] })).toBe("?jour=2026-11-14%2C2026-11-20");
    expect(filtersToQuery({ dates: [], tagSlugs: [] })).toBe("");
    expect(hasActiveFilters({ dates: [], tagSlugs: [] })).toBe(false);
    expect(hasActiveFilters({ dates: [], tagSlugs: ["plage"] })).toBe(true);
  });

  it("keeps an entry that has at least one of the tags, on one of the chosen days", () => {
    const entry = { date: "2026-11-14", tagSlugs: ["plage", "baignade"] };
    expect(matchesFilters({ dates: [], tagSlugs: [] }, entry)).toBe(true);
    expect(matchesFilters({ dates: [], tagSlugs: ["ville", "plage"] }, entry)).toBe(true);
    expect(matchesFilters({ dates: [], tagSlugs: ["ville"] }, entry)).toBe(false);
    expect(matchesFilters({ dates: ["2026-11-14"], tagSlugs: ["plage"] }, entry)).toBe(true);
    expect(matchesFilters({ dates: ["2026-11-15"], tagSlugs: ["plage"] }, entry)).toBe(false);
    expect(matchesFilters({ dates: ["2026-11-10", "2026-11-14"], tagSlugs: [] }, entry)).toBe(true);
  });

  it("adds a day, or removes it when it was already chosen", () => {
    const none = { dates: [], tagSlugs: ["plage"] };
    const two = toggleDay(toggleDay(none, "2026-11-20"), "2026-11-14");
    expect(two).toEqual({ dates: ["2026-11-14", "2026-11-20"], tagSlugs: ["plage"] });
    expect(toggleDay(two, "2026-11-20").dates).toEqual(["2026-11-14"]);
  });
});

describe("filtering a trip", () => {
  let db: Db;
  let cast: ReturnType<typeof insertCast>;
  let trip: Trip;
  const idOf = (slug: string) => listTags(db, cast.superuser).find((tag) => tag.slug === slug)!.id;

  function add(title: string, date: string, tagSlugs: string[], intent: "save" | "publish" = "publish", overrides: Partial<EntryInput> = {}) {
    const result = createEntry(
      db,
      cast.publisher,
      trip.id,
      entryInput({ title, date, peopleIds: [cast.guest.id], tagIds: tagSlugs.map(idOf), ...overrides }),
      intent,
    );
    if (!result.ok) throw new Error(result.reason);
  }
  const titles = (filters: Parameters<typeof listEntries>[3], actor: Actor = cast.guest) =>
    listEntries(db, actor, trip, filters).map((entry) => entry.title);

  beforeEach(() => {
    db = createTestDb();
    cast = insertCast(db);
    trip = makeTrip(db, cast.superuser);
    add("Salines", "2026-11-11", ["plage", "baignade"]);
    add("Pelée", "2026-11-14", ["randonnee", "paysage"]);
    add("Marché", "2026-11-14", ["nourriture", "ville"]);
    add("Sans tag", "2026-11-15", []);
    add("Brouillon plage", "2026-11-16", ["plage"], "save");
  });

  it("by day, or by several days", () => {
    expect(titles({ dates: ["2026-11-14"], tagSlugs: [] }).sort()).toEqual(["Marché", "Pelée"]);
    expect(titles({ dates: ["2026-11-12"], tagSlugs: [] })).toEqual([]);
    // Days far apart: the ones in between are left out.
    expect(titles({ dates: ["2026-11-11", "2026-11-15"], tagSlugs: [] })).toEqual(["Sans tag", "Salines"]);
    expect(titles({ dates: ["2026-11-11", "2026-11-14"], tagSlugs: ["plage", "ville"] }).sort()).toEqual(["Marché", "Salines"]);
  });

  it("by one or several tags: at least one of them", () => {
    expect(titles({ dates: [], tagSlugs: ["plage"] })).toEqual(["Salines"]);
    expect(titles({ dates: [], tagSlugs: ["plage", "randonnee"] })).toEqual(["Pelée", "Salines"]);
    expect(titles({ dates: [], tagSlugs: ["inconnu"] })).toEqual([]);
  });

  it("by day and tags together", () => {
    expect(titles({ dates: ["2026-11-14"], tagSlugs: ["ville", "plage"] })).toEqual(["Marché"]);
  });

  it("never brings back what the viewer cannot see", () => {
    // The draft is tagged "plage" but only its author sees it.
    expect(titles({ dates: [], tagSlugs: ["plage"] }, cast.publisher)).toEqual(["Brouillon plage", "Salines"]);
    expect(titles({ dates: [], tagSlugs: ["plage"] }, cast.guest)).toEqual(["Salines"]);
    expect(titles({ dates: [], tagSlugs: ["plage"] }, null)).toEqual([]);
  });

  it("offers only the days and tags actually used by visible entries", () => {
    const options = listTripFilterOptions(db, cast.guest, trip);
    expect(options.days).toEqual(["2026-11-15", "2026-11-14", "2026-11-11"]);
    expect(options.tags.map((tag) => tag.slug)).toEqual(["baignade", "nourriture", "paysage", "plage", "randonnee", "ville"]);
    expect(options.total).toBe(4);
    // The author also gets the day of their draft.
    expect(listTripFilterOptions(db, cast.publisher, trip).days[0]).toBe("2026-11-16");
  });

  it("applies to the trip map as well", () => {
    const onMap = (filters: Parameters<typeof listTripMapEntries>[3]) =>
      listTripMapEntries(db, cast.guest, trip, filters).map((entry) => entry.title).sort();
    expect(onMap({ dates: [], tagSlugs: [] })).toEqual(["Marché", "Pelée", "Salines", "Sans tag"]);
    expect(onMap({ dates: [], tagSlugs: ["plage", "ville"] })).toEqual(["Marché", "Salines"]);
    expect(onMap({ dates: ["2026-11-14"], tagSlugs: ["randonnee"] })).toEqual(["Pelée"]);
  });
});
