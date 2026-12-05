import Link from "next/link";
import { TagList } from "@/components/tags/tag-list";
import { Badge } from "@/components/ui/badge";
import { CameraIcon, ChevronRightIcon, MapPinIcon, PlayIcon, RouteIcon } from "@/components/ui/icons";
import { UnreadDot } from "@/components/ui/unread-dot";
import { formatDayHeading, tripDayNumber } from "@/lib/dates";
import { describePlace } from "@/lib/entry-place";
import { thumbnailUrl } from "@/lib/media-url";
import type { EntryPreview } from "@/server/services/entry-previews";
import type { EntryListItem } from "@/server/services/entries";

type JournalListProps = {
  trip: { slug: string; startDate: string; endDate: string };
  /** In the order of the journal: most recent day first. */
  entries: EntryListItem[];
  /** Filters of the list, carried to the entries (their previous/next links stay within them). */
  query: string;
  unread: Set<number>;
  covers: Map<number, { publicId: string }>;
  previews: Map<number, EntryPreview>;
};

/**
 * The journal of a trip as a travel diary: a thread down the left with one
 * stop per day ("Jour 12 · jeudi 12 novembre"), and under it a card per entry
 * with its photo, title, place and tags.
 */
export function JournalList({ trip, entries, query, unread, covers, previews }: JournalListProps) {
  const days: { date: string; entries: EntryListItem[] }[] = [];
  for (const entry of entries) {
    const last = days.at(-1);
    if (last?.date === entry.date) last.entries.push(entry);
    else days.push({ date: entry.date, entries: [entry] });
  }

  return (
    <div className="mt-4">
      {days.map((day, index) => {
        const number = tripDayNumber(trip.startDate, trip.endDate, day.date);
        const isLast = index === days.length - 1;
        return (
          <section key={day.date} aria-labelledby={`journal-day-${day.date}`} className={`relative pl-6 ${isLast ? "" : "pb-7"}`}>
            {/* The thread joining the days, and this day's stop on it. */}
            {isLast ? null : <span aria-hidden="true" className="absolute top-3 bottom-0 left-[5px] w-0.5 rounded-full bg-accent/20" />}
            <span aria-hidden="true" className="absolute top-1.5 left-0 size-3 rounded-full border-2 border-accent bg-paper" />
            <h3 id={`journal-day-${day.date}`} className="flex flex-wrap items-baseline gap-x-2 leading-6">
              {number ? <span className="text-xs font-bold tracking-widest text-accent uppercase">Jour {number}</span> : null}
              <span className="text-sm font-medium text-muted first-letter:uppercase">{formatDayHeading(day.date)}</span>
            </h3>
            <ul className="mt-3 space-y-3">
              {day.entries.map((entry) => (
                <li key={entry.id}>
                  <EntryCard
                    href={`/trips/${trip.slug}/entries/${entry.id}${query}`}
                    entry={entry}
                    isUnread={unread.has(entry.id)}
                    cover={covers.get(entry.id) ?? null}
                    preview={previews.get(entry.id) ?? null}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function EntryCard({
  href,
  entry,
  isUnread,
  cover,
  preview,
}: {
  href: string;
  entry: EntryListItem;
  isUnread: boolean;
  cover: { publicId: string } | null;
  preview: EntryPreview | null;
}) {
  const place = describePlace(entry);
  const isDraft = entry.status === "draft";
  const photos = preview?.photos ?? 0;
  const videos = preview?.videos ?? 0;

  return (
    <Link
      href={href}
      className={`group flex gap-3 rounded-xl border bg-white p-2.5 shadow-sm shadow-black/[0.03] transition duration-200 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-lg hover:shadow-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.99] sm:p-3 ${
        isDraft ? "border-dashed border-amber-300" : "border-line"
      }`}
    >
      {/* The photo: what makes people want to open the entry. */}
      <span className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-line sm:size-28">
        {cover ? (
          <img
            src={thumbnailUrl(cover.publicId)}
            alt=""
            width={112}
            height={112}
            loading="lazy"
            decoding="async"
            className="size-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
          />
        ) : (
          <span aria-hidden="true" className="grid size-full place-items-center bg-gradient-to-br from-accent/25 via-accent/10 to-paper">
            {place?.kind === "route" ? <RouteIcon className="size-8 text-accent/70" /> : <MapPinIcon className="size-8 text-accent/70" />}
          </span>
        )}
        {photos > 1 || videos > 0 ? (
          <span className="absolute bottom-1 left-1 inline-flex items-center gap-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[11px] leading-none font-medium text-white">
            {photos > 0 ? (
              <>
                <CameraIcon className="size-3" />
                <span className="sr-only">Photos : </span>
                {photos}
              </>
            ) : null}
            {videos > 0 ? (
              <>
                <PlayIcon className={`size-3 ${photos > 0 ? "ml-0.5" : ""}`} />
                <span className="sr-only">Vidéos : </span>
                {videos}
              </>
            ) : null}
          </span>
        ) : null}
      </span>

      <span className="flex min-w-0 flex-1 flex-col py-0.5">
        {/* The dot stays at the start of the title: a long title wraps under itself, not away from it. */}
        <span className="flex items-start gap-2">
          {isUnread ? (
            <span className="flex h-[1.375rem] shrink-0 items-center">
              <UnreadDot />
            </span>
          ) : null}
          <span className="min-w-0 break-words">
            <span className="leading-snug font-semibold text-ink transition-colors group-hover:text-accent">{entry.title}</span>
            {isDraft ? (
              <span className="ml-2 inline-block align-middle">
                <Badge tone="warning">Brouillon</Badge>
              </span>
            ) : null}
          </span>
        </span>

        {place ? (
          <span className="mt-1 flex items-start gap-1 text-xs text-muted sm:text-sm">
            {place.kind === "route" ? <RouteIcon className="size-3.5 text-accent sm:mt-0.5" /> : <MapPinIcon className="size-3.5 text-accent sm:mt-0.5" />}
            <span className="min-w-0 break-words">
              <span className="sr-only">{place.kind === "route" ? "Trajet : " : "Lieu : "}</span>
              {place.text}
            </span>
          </span>
        ) : null}

        {entry.tags.length > 0 ? (
          <span className="mt-auto block pt-2">
            <TagList tags={entry.tags} small />
          </span>
        ) : null}
      </span>

      <ChevronRightIcon className="hidden size-5 self-center text-line transition group-hover:translate-x-0.5 group-hover:text-accent sm:block" />
    </Link>
  );
}
