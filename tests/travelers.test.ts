import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { createEntry, listTaggableUsers, updateEntry } from "@/server/services/entries";
import { listTravelerChoices, setTripTravelers, tripTravelerIds } from "@/server/services/travelers";
import type { Trip } from "@/server/services/trips";
import { entryInput, insertCast, makeTrip } from "./helpers/fixtures";
import { createTestDb } from "./helpers/test-db";

let db: Db;
let cast: ReturnType<typeof insertCast>;
let trip: Trip;
const names = (people: { displayName: string }[]) => people.map((person) => person.displayName);

beforeEach(() => {
  db = createTestDb();
  cast = insertCast(db);
  // Lucie ("Gérer les voyages") created the trip.
  trip = makeTrip(db, cast.manager);
});

describe("travellers of a trip", () => {
  it("are chosen by the people who can modify the trip", () => {
    expect(setTripTravelers(db, cast.manager, trip.id, [cast.guest.id, cast.publisher.id])).toEqual({ ok: true, count: 2 });
    expect(setTripTravelers(db, cast.superuser, trip.id, [cast.guest.id])).toEqual({ ok: true, count: 1 });
    // Writing in the trip is not enough.
    expect(setTripTravelers(db, cast.publisher, trip.id, [cast.publisher.id])).toEqual({ ok: false, reason: "forbidden" });
    expect(setTripTravelers(db, cast.guest, trip.id, [])).toEqual({ ok: false, reason: "forbidden" });
    expect(setTripTravelers(db, cast.manager, 9999, [])).toEqual({ ok: false, reason: "trip_not_found" });
    expect(tripTravelerIds(db, trip.id)).toEqual([cast.guest.id]);
  });

  it("are active accounts; a deactivated traveller can be kept, not added", () => {
    expect(setTripTravelers(db, cast.manager, trip.id, [12345])).toEqual({ ok: false, reason: "invalid_people" });
    setTripTravelers(db, cast.manager, trip.id, [cast.guest.id]);
    db.update(users).set({ isActive: false }).where(eq(users.id, cast.guest.id)).run();
    db.update(users).set({ isActive: false }).where(eq(users.id, cast.otherPublisher.id)).run();
    expect(setTripTravelers(db, cast.manager, trip.id, [cast.guest.id, cast.publisher.id]).ok).toBe(true);
    expect(setTripTravelers(db, cast.manager, trip.id, [cast.otherPublisher.id])).toEqual({ ok: false, reason: "invalid_people" });
  });

  it("are offered ticked on the trip's page, with every other active account", () => {
    setTripTravelers(db, cast.manager, trip.id, [cast.guest.id]);
    const choices = listTravelerChoices(db, cast.manager, trip);
    expect(choices.filter((choice) => choice.isTraveler).map((choice) => choice.displayName)).toEqual(["marie"]);
    expect(choices.length).toBeGreaterThan(1);
    expect(listTravelerChoices(db, cast.publisher, trip)).toEqual([]);
  });
});

describe("identifying people in an entry", () => {
  it("offers everyone while the trip has no travellers, then only them", () => {
    expect(names(listTaggableUsers(db, cast.publisher, trip))).toEqual(["admin", "lucie", "marie", "paul", "romane"]);
    setTripTravelers(db, cast.manager, trip.id, [cast.guest.id, cast.publisher.id]);
    expect(names(listTaggableUsers(db, cast.publisher, trip))).toEqual(["marie", "romane"]);
    // An empty list offers everyone again.
    setTripTravelers(db, cast.manager, trip.id, []);
    expect(names(listTaggableUsers(db, cast.publisher, trip))).toHaveLength(5);
  });

  it("refuses someone who is not a traveller", () => {
    setTripTravelers(db, cast.manager, trip.id, [cast.guest.id, cast.publisher.id]);
    expect(createEntry(db, cast.publisher, trip.id, entryInput({ peopleIds: [cast.otherPublisher.id] }), "publish")).toEqual({
      ok: false,
      reason: "not_a_traveler",
    });
    expect(createEntry(db, cast.publisher, trip.id, entryInput({ peopleIds: [cast.guest.id] }), "publish").ok).toBe(true);
  });

  it("keeps people identified before they left the list", () => {
    const created = createEntry(db, cast.publisher, trip.id, entryInput({ peopleIds: [cast.guest.id, cast.otherPublisher.id] }), "publish");
    if (!created.ok) throw new Error(created.reason);
    setTripTravelers(db, cast.manager, trip.id, [cast.guest.id]);
    // Paul stays identified when the entry is saved again, but cannot be added elsewhere.
    expect(updateEntry(db, cast.publisher, created.entry.id, entryInput({ peopleIds: [cast.guest.id, cast.otherPublisher.id] }), "save").ok).toBe(true);
    expect(updateEntry(db, cast.publisher, created.entry.id, entryInput({ peopleIds: [cast.guest.id, cast.superuser.id] }), "save")).toEqual({
      ok: false,
      reason: "not_a_traveler",
    });
  });
});
