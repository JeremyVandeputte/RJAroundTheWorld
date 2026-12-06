import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteEntryForm } from "@/components/entry/delete-entry-form";
import { EntryEditor } from "@/components/entry/entry-editor";
import { PhotoPositionsProvider } from "@/components/entry/photo-positions";
import { draftKey } from "@/lib/entry-draft";
import { MediaManager } from "@/components/entry/media-manager";
import { Badge } from "@/components/ui/badge";
import { getEnv } from "@/lib/env";
import { getDb } from "@/server/db/client";
import { loadEntry } from "@/server/page-data";
import { canEditEntry } from "@/server/permissions";
import { listTaggableUsers, listTripMapEntries } from "@/server/services/entries";
import { getEntryCoverId, listEntryMedia, listEntryPhotoPositions } from "@/server/services/media";
import { listTags } from "@/server/services/tags";
import { tripTravelerIds } from "@/server/services/travelers";

export const metadata: Metadata = { title: "Modifier l'entrée" };

export default async function EditEntryPage({ params }: { params: Promise<{ tripSlug: string; entryId: string }> }) {
  const { tripSlug, entryId } = await params;
  const { viewer, trip, detail } = await loadEntry(tripSlug, entryId);
  if (!trip || !detail || !canEditEntry(viewer, trip, detail.entry)) notFound();
  const { entry, people } = detail;
  const env = getEnv();

  // Keep already identified people selectable even if their account was deactivated,
  // or they were removed from the trip's travellers, since.
  const taggable = listTaggableUsers(getDb(), viewer, trip);
  const options = [...taggable, ...people.filter((person) => !taggable.some((user) => user.id === person.id))];

  return (
    <div className="mx-auto max-w-xl">
      <Link
        href={`/trips/${trip.slug}/entries/${entry.id}`}
        className="text-sm text-accent underline-offset-4 hover:underline"
      >
        ← {entry.title}
      </Link>
      <div className="mt-2 mb-6 flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Modifier l&apos;entrée</h1>
        <Badge tone={entry.status === "draft" ? "warning" : "accent"}>
          {entry.status === "draft" ? "Brouillon" : "Publiée"}
        </Badge>
      </div>

      <PhotoPositionsProvider initial={listEntryPhotoPositions(getDb(), viewer, trip, entry)}>
        <EntryEditor
          tripId={trip.id}
          people={options}
          peopleAreTravelers={tripTravelerIds(getDb(), trip.id).length > 0}
          tripPoints={listTripMapEntries(getDb(), viewer, trip).map((item) => item.pointA)}
          tags={listTags(getDb(), viewer)}
          entry={{ id: entry.id, status: entry.status }}
          draftKey={draftKey(viewer.id, trip.id, entry.id)}
          defaults={{
            date: entry.date,
            title: entry.title,
            body: entry.body,
            peopleIds: people.map((person) => person.id),
            tagIds: detail.tags.map((tag) => tag.id),
            newTags: [],
            pointA:
              entry.pointALat !== null && entry.pointALng !== null
                ? { lat: entry.pointALat, lng: entry.pointALng, name: entry.pointAName ?? "" }
                : null,
            pointB:
              entry.pointBLat !== null && entry.pointBLng !== null
                ? { lat: entry.pointBLat, lng: entry.pointBLng, name: entry.pointBName ?? "" }
                : null,
          }}
        />

        <section id="media" aria-labelledby="media-title" className="mt-10 scroll-mt-4 border-t border-line pt-6">
          <h2 id="media-title" className="mb-4 text-lg font-semibold">
            Photos et vidéos
          </h2>
          <MediaManager
            entryId={entry.id}
            initialItems={listEntryMedia(getDb(), viewer, trip, entry)}
            coverPublicId={getEntryCoverId(getDb(), entry)}
            maxPhotoBytes={env.maxPhotoBytes}
            maxVideoBytes={env.maxVideoBytes}
          />
        </section>
      </PhotoPositionsProvider>

      <div className="mt-10 border-t border-line pt-4">
        <DeleteEntryForm entryId={entry.id} />
      </div>
    </div>
  );
}
