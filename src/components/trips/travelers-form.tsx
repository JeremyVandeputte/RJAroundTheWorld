"use client";

import { FormMessage } from "@/components/ui/form-message";
import { SubmitButton } from "@/components/ui/submit-button";
import { usePersistentForm } from "@/components/ui/use-persistent-form";
import { saveTravelersAction } from "@/server/actions/trips";
import type { TravelerChoice } from "@/server/services/travelers";

/** "Voyageurs" on the trip's edit page: tick the people who take part in the trip. */
export function TravelersForm({ tripId, choices }: { tripId: number; choices: TravelerChoice[] }) {
  const { state, pending, formProps } = usePersistentForm(saveTravelersAction);
  return (
    <form {...formProps} className="space-y-4">
      <input type="hidden" name="tripId" value={tripId} />
      <fieldset>
        <legend className="sr-only">Voyageurs</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2">
          {choices.map((person) => (
            <label key={person.id} className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                name="travelers"
                value={person.id}
                defaultChecked={person.isTraveler}
                className="size-5 shrink-0 accent-accent"
              />
              <span>
                {person.displayName}
                {person.isActive ? null : <span className="ml-1 text-sm text-muted">(compte désactivé)</span>}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <FormMessage state={state} />
      <SubmitButton pending={pending} pendingLabel="Enregistrement…">
        Enregistrer les voyageurs
      </SubmitButton>
    </form>
  );
}
