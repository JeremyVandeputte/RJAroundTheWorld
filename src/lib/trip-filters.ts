import { isValidDateString } from "./dates";

// Filters of a trip's journal and map, kept in the page address
// (?jour=2026-11-12,2026-11-14&tags=plage,randonnee) so that the back button
// works and a filtered view can be shared.

export type TripFilters = {
  /** Calendar days (YYYY-MM-DD), oldest first; empty for every day. */
  dates: string[];
  /** Tag slugs: an entry matches when it has at least one of them. */
  tagSlugs: string[];
};

type SearchParams = Record<string, string | string[] | undefined>;

const MAX_TAGS = 20;
/** More days than any trip has: a guard against absurd addresses. */
const MAX_DAYS = 400;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Reads filters from the query string, ignoring anything malformed. */
export function parseTripFilters(params: SearchParams): TripFilters {
  // Both accept "a,b" (links) and "a&b" repeated (the filter form without JavaScript).
  const list = (value: string | string[] | undefined) => [value ?? []].flat().flatMap((item) => item.split(",")).map((item) => item.trim());
  const dates = [...new Set(list(params.jour).filter(isValidDateString))].sort().slice(0, MAX_DAYS);
  const tagSlugs = [...new Set(list(params.tags).filter((slug) => SLUG_PATTERN.test(slug)))].slice(0, MAX_TAGS);
  return { dates, tagSlugs };
}

export function hasActiveFilters(filters: TripFilters): boolean {
  return filters.dates.length > 0 || filters.tagSlugs.length > 0;
}

/** Query string for these filters, starting with "?" (empty when there is none). */
export function filtersToQuery(filters: TripFilters): string {
  const params = new URLSearchParams();
  if (filters.dates.length > 0) params.set("jour", [...filters.dates].sort().join(","));
  if (filters.tagSlugs.length > 0) params.set("tags", filters.tagSlugs.join(","));
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Whether an entry with this day and these tags is kept: on one of the days, with one of the tags. */
export function matchesFilters(filters: TripFilters, entry: { date: string; tagSlugs: string[] }): boolean {
  if (filters.dates.length > 0 && !filters.dates.includes(entry.date)) return false;
  if (filters.tagSlugs.length > 0 && !entry.tagSlugs.some((slug) => filters.tagSlugs.includes(slug))) return false;
  return true;
}

/** The same filters with this day added, or removed if it was chosen. */
export function toggleDay(filters: TripFilters, day: string): TripFilters {
  const dates = filters.dates.includes(day) ? filters.dates.filter((item) => item !== day) : [...filters.dates, day].sort();
  return { ...filters, dates };
}
