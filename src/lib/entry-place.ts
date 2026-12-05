// How the place of an entry is written: on its page and in the trip's list.

export type EntryPlace = {
  hasPointA: boolean;
  hasPointB: boolean;
  pointAName: string | null;
  pointBName: string | null;
};

function nameOr(name: string | null, fallback: string): string {
  return name?.trim() || fallback;
}

/**
 * "Fort-de-France", or "Le Prêcheur → Anse Couleuvre" for a route. Null when
 * the entry has no place yet (a draft).
 */
export function describePlace(place: EntryPlace): { kind: "place" | "route"; text: string } | null {
  if (!place.hasPointA) return null;
  if (place.hasPointB) return { kind: "route", text: `${nameOr(place.pointAName, "point A")} → ${nameOr(place.pointBName, "point B")}` };
  return { kind: "place", text: nameOr(place.pointAName, "indiqué sur la carte") };
}
