import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { trips, tripTravelers, users } from "@/server/db/schema";
import { canEditTrip, canViewTrip, type Actor } from "@/server/permissions";

// Travellers of a trip: the people who can be identified in its entries.
// A trip with no traveller listed offers every active account, as before.

export type TravelerChoice = { id: number; displayName: string; isActive: boolean; isTraveler: boolean };

/** Ids of the trip's travellers (empty: no list, everyone is offered). */
export function tripTravelerIds(db: Db, tripId: number): number[] {
  return db.select({ id: tripTravelers.userId }).from(tripTravelers).where(eq(tripTravelers.tripId, tripId)).all().map((row) => row.id);
}

/**
 * For the trip's edit page: every active account, ticked when it travels, and
 * former travellers whose account was deactivated since (so that saving the
 * list does not drop them without anyone noticing).
 */
export function listTravelerChoices(db: Db, actor: Actor, trip: { id: number; isVisible: boolean; authorId: number | null }): TravelerChoice[] {
  if (!canEditTrip(actor, trip)) return [];
  const travelers = new Set(tripTravelerIds(db, trip.id));
  return db
    .select({ id: users.id, displayName: users.displayName, isActive: users.isActive })
    .from(users)
    .orderBy(asc(sql`lower(${users.displayName})`))
    .all()
    .filter((user) => user.isActive || travelers.has(user.id))
    .map((user) => ({ ...user, isTraveler: travelers.has(user.id) }));
}

export type SetTravelersResult = { ok: true; count: number } | { ok: false; reason: "trip_not_found" | "forbidden" | "invalid_people" };

/** Replaces the trip's travellers; only the people who can modify the trip may. */
export function setTripTravelers(db: Db, actor: Actor, tripId: number, userIds: number[], now = new Date()): SetTravelersResult {
  const trip = db.select().from(trips).where(eq(trips.id, tripId)).get();
  if (!trip || !canViewTrip(actor, trip)) return { ok: false, reason: "trip_not_found" };
  if (!canEditTrip(actor, trip)) return { ok: false, reason: "forbidden" };
  const wanted = [...new Set(userIds)];
  if (wanted.length > 0) {
    const known = db.select({ id: users.id, isActive: users.isActive }).from(users).where(inArray(users.id, wanted)).all();
    const current = new Set(tripTravelerIds(db, tripId));
    // An account can be added only while active; a deactivated traveller can be kept.
    if (known.length !== wanted.length || known.some((user) => !user.isActive && !current.has(user.id))) {
      return { ok: false, reason: "invalid_people" };
    }
  }
  db.transaction((tx) => {
    const current = new Set(tx.select({ id: tripTravelers.userId }).from(tripTravelers).where(eq(tripTravelers.tripId, tripId)).all().map((row) => row.id));
    const removed = [...current].filter((id) => !wanted.includes(id));
    if (removed.length > 0) {
      tx.delete(tripTravelers).where(and(eq(tripTravelers.tripId, tripId), inArray(tripTravelers.userId, removed))).run();
    }
    const added = wanted.filter((id) => !current.has(id));
    if (added.length > 0) tx.insert(tripTravelers).values(added.map((userId) => ({ tripId, userId, addedAt: now }))).run();
  });
  return { ok: true, count: wanted.length };
}
