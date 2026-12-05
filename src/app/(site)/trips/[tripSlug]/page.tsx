import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TagList } from "@/components/tags/tag-list";
import { TripFiltersForm } from "@/components/trips/trip-filters";
import { Badge } from "@/components/ui/badge";
import { UnreadDot } from "@/components/ui/unread-dot";
import { DownloadIcon, MapIcon, MapPinIcon, PencilIcon, PlusIcon, RouteIcon, SortIcon } from "@/components/ui/icons";
import { LinkButton } from "@/components/ui/link-button";
import { formatDate, formatDateRange } from "@/lib/dates";
import { describePlace, type EntryPlace } from "@/lib/entry-place";
import { mediaUrl, thumbnailUrl } from "@/lib/media-url";
import { filtersToQuery, hasActiveFilters, parseTripFilters } from "@/lib/trip-filters";
import { getDb } from "@/server/db/client";
import { loadTrip } from "@/server/page-data";
import { canCreateEntry, canEditTrip, canExportTrip } from "@/server/permissions";
import { listEntries, listTripFilterOptions } from "@/server/services/entries";
import { listCoverPhotos, listTripCovers } from "@/server/services/media";
import { unreadEntryIds } from "@/server/services/reads";

const manageLink = "inline-flex min-h-11 items-center gap-1.5 text-accent underline-offset-4 hover:underline";

type TripPageProps = {
  params: Promise<{ tripSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: TripPageProps): Promise<Metadata> {
  const { trip } = await loadTrip((await params).tripSlug);
  return trip ? { title: trip.title } : {};
}

export default async function TripPage({ params, searchParams }: TripPageProps) {
  const { viewer, trip } = await loadTrip((await params).tripSlug);
  if (!trip) notFound();
  const filters = parseTripFilters(await searchParams);
  const options = listTripFilterOptions(getDb(), viewer, trip);
  const entries = listEntries(getDb(), viewer, trip, filters);
  const isFiltered = hasActiveFilters(filters);
  // Published entries this viewer has not opened yet.
  const unread = unreadEntryIds(getDb(), viewer, entries);
  const canWrite = canCreateEntry(viewer, trip);
  const canManage = canEditTrip(viewer, trip);
  const canExport = canExportTrip(viewer, trip);
  const cover = listTripCovers(getDb(), [trip]).get(trip.id) ?? null;
  // Covers are looked up only for the entries this viewer is allowed to see.
  const covers = listCoverPhotos(
    getDb(),
    entries.map((entry) => entry.id),
  );

  return (
    <div className="space-y-6">
      <div>
        <Link href="/" className="text-sm text-accent underline-offset-4 hover:underline">
          ← Voyages
        </Link>
        {cover ? (
          <img
            src={mediaUrl(cover.publicId)}
            alt=""
            decoding="async"
            className="mt-3 aspect-[5/2] w-full rounded-md object-cover"
          />
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{trip.title}</h1>
          {!trip.isVisible ? <Badge tone="warning">Non visible</Badge> : null}
        </div>
        <p className="mt-1 text-sm text-muted">{formatDateRange(trip.startDate, trip.endDate)}</p>
        {trip.description ? <p className="mt-3 whitespace-pre-line">{trip.description}</p> : null}
      </div>

      {/* Everyday actions first, as large buttons; managing the trip apart, below. */}
      <div className="space-y-3">
        <div className={`grid gap-3 ${canWrite ? "grid-cols-2" : "grid-cols-1 sm:max-w-xs"}`}>
          {canWrite ? (
            <LinkButton href={`/trips/${trip.slug}/entries/new`} variant="primary">
              <PlusIcon className="mr-2 size-5" />
              Nouvelle entrée
            </LinkButton>
          ) : null}
          <LinkButton href={`/trips/${trip.slug}/map${filtersToQuery(filters)}`}>
            <MapIcon className="mr-2 size-5 text-accent" />
            Carte
          </LinkButton>
        </div>

        {canManage || canExport ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-md border border-line bg-white/60 px-3 py-1 text-sm">
            <span className="w-full pt-1.5 text-xs font-medium tracking-wide text-muted uppercase sm:w-auto sm:pt-0">Gestion du voyage</span>
            {canManage ? (
              <Link href={`/trips/${trip.slug}/edit`} className={manageLink}>
                <PencilIcon className="size-4" />
                Modifier le voyage
              </Link>
            ) : null}
            {canManage && options.total > 1 ? (
              <Link href={`/trips/${trip.slug}/order`} className={manageLink}>
                <SortIcon className="size-4" />
                Ordre des entrées
              </Link>
            ) : null}
            {canExport ? (
              // A plain link: the archive is downloaded, not opened as a page.
              <a
                href={`/api/trips/${trip.id}/export`}
                download
                title="Page lisible hors ligne, photos et vidéos"
                className={manageLink}
              >
                <DownloadIcon className="size-4" />
                Télécharger (ZIP)
              </a>
            ) : null}
          </div>
        ) : null}
      </div>

      <TripFiltersForm basePath={`/trips/${trip.slug}`} days={options.days} tags={options.tags} filters={filters} />

      <section aria-labelledby="entries-title">
        <h2 id="entries-title" className="text-lg font-semibold">
          Journal
          {isFiltered ? (
            <span className="ml-2 text-sm font-normal text-muted">
              {entries.length} entrée{entries.length > 1 ? "s" : ""} sur {options.total}
            </span>
          ) : null}
        </h2>
        {entries.length === 0 && isFiltered ? (
          <p className="mt-2 text-muted">Aucune entrée ne correspond à ces filtres.</p>
        ) : entries.length === 0 ? (
          <p className="mt-2 text-muted">Aucune entrée pour le moment.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {entries.map((entry) => (
              <li key={entry.id}>
                <Link
                  // The filters go along, so the entry's previous/next links stay within them.
                  href={`/trips/${trip.slug}/entries/${entry.id}${filtersToQuery(filters)}`}
                  className="flex items-center gap-3 rounded-md border border-line bg-white px-4 py-3 hover:border-accent/50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-muted">{formatDate(entry.date)}</span>
                    {/* The dot stays at the start of the title: a long title wraps under itself, not away from it. */}
                    <span className="mt-0.5 flex items-start gap-2">
                      {unread.has(entry.id) ? (
                        <span className="flex h-6 shrink-0 items-center">
                          <UnreadDot />
                        </span>
                      ) : null}
                      <span className="min-w-0 break-words">
                        <span className="font-semibold">{entry.title}</span>
                        {entry.status === "draft" ? (
                          <span className="ml-2 inline-block align-middle">
                            <Badge tone="warning">Brouillon</Badge>
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <EntryPlaceLine entry={entry} />
                    {entry.tags.length > 0 ? (
                      <span className="mt-1.5 block">
                        <TagList tags={entry.tags} small />
                      </span>
                    ) : null}
                  </span>
                  {covers.has(entry.id) ? (
                    <img
                      src={thumbnailUrl(covers.get(entry.id)!.publicId)}
                      alt=""
                      width={64}
                      height={64}
                      loading="lazy"
                      decoding="async"
                      className="size-16 shrink-0 rounded-md object-cover"
                    />
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Where the entry happened, in the list: place, or route "A → B". Nothing for a draft without a place. */
function EntryPlaceLine({ entry }: { entry: EntryPlace }) {
  const place = describePlace(entry);
  if (!place) return null;
  return (
    <span className="mt-0.5 flex items-start gap-1.5 text-sm text-muted">
      {place.kind === "route" ? <RouteIcon className="mt-px size-4 text-accent" /> : <MapPinIcon className="mt-px size-4 text-accent" />}
      <span className="min-w-0 break-words">
        <span className="sr-only">{place.kind === "route" ? "Trajet : " : "Lieu : "}</span>
        {place.text}
      </span>
    </span>
  );
}
