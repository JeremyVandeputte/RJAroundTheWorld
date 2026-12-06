"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { messages } from "@/lib/messages";
import { getEnv } from "@/lib/env";
import { getCurrentUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/client";
import { schedulePushDispatch } from "@/server/push/dispatch";
import { removeEntryDirs, removeTripDir } from "@/server/media/storage";
import { createTrip, deleteTrip, updateTrip, type TripInput } from "@/server/services/trips";
import { setTripTravelers } from "@/server/services/travelers";
import { formBoolean, formId, formString, type FormState } from "./form-state";

function readTripInput(formData: FormData): TripInput {
  return {
    title: formString(formData, "title"),
    description: formString(formData, "description"),
    startDate: formString(formData, "startDate"),
    endDate: formString(formData, "endDate"),
    isVisible: formBoolean(formData, "isVisible"),
  };
}

/** Creates a trip, or updates it when the form carries a `tripId`. */
export async function saveTripAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const actor = await getCurrentUser();
  const input = readTripInput(formData);
  const hasId = formData.get("tripId") !== null;
  const tripId = formId(formData, "tripId");
  if (hasId && tripId === null) return { error: messages.trip.trip_not_found };

  const result = tripId === null ? createTrip(getDb(), actor, input) : updateTrip(getDb(), actor, tripId, input);
  if (!result.ok) return { error: messages.trip[result.reason] };
  // Publishing an entry or showing a trip notifies people: on their phones too.
  schedulePushDispatch();

  revalidatePath("/", "layout");
  // A new trip goes straight to its thumbnail, needed before it can be made visible.
  redirect(tripId === null ? `/trips/${result.trip.slug}/edit#cover` : `/trips/${result.trip.slug}`);
}

export async function deleteTripAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const tripId = formId(formData, "tripId");
  if (tripId === null) return { error: messages.trip.trip_not_found };
  const result = deleteTrip(getDb(), await getCurrentUser(), tripId);
  if (!result.ok) return { error: messages.trip[result.reason] };
  await removeEntryDirs(getEnv().mediaDir, result.entryIds);
  await removeTripDir(getEnv().mediaDir, tripId);

  revalidatePath("/", "layout");
  redirect("/");
}

/** "Voyageurs" on the trip's edit page: the people who can be identified in its entries. */
export async function saveTravelersAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const tripId = formId(formData, "tripId");
  if (tripId === null) return { error: messages.trip.trip_not_found };
  const userIds = formData
    .getAll("travelers")
    .filter((value): value is string => typeof value === "string" && /^[1-9]\d{0,14}$/.test(value))
    .map(Number);
  const result = setTripTravelers(getDb(), await getCurrentUser(), tripId, userIds);
  if (!result.ok) return { error: result.reason === "invalid_people" ? messages.trip.invalid_travelers : messages.trip[result.reason] };
  revalidatePath("/", "layout");
  return {
    success:
      result.count === 0
        ? "Liste vidée : toutes les personnes sont de nouveau proposées dans les entrées."
        : `${result.count} voyageur${result.count > 1 ? "s" : ""} enregistré${result.count > 1 ? "s" : ""}.`,
  };
}
