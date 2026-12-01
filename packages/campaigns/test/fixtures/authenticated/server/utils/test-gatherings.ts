// In-memory "gatherings" of the test fixture: the owner of managed campaigns the suite registers (`campaigns:owners` in
// `nuxt.config.ts`), standing in for a module such as events. Shared by the plugin, the grant kind and the test routes.

export type TestGathering = {
  id: string
  name: string
  /** ISO date, or `null` for none yet. */
  startsAt: string | null
  live: boolean
  /** The users of the `gathering` grant kind (its "guests"). */
  guests: number[]
}

export const campaignsTestGatherings = new Map<string, TestGathering>()

/** The guests of the gatherings, for the `gathering` grant kind. */
export function campaignsTestGatheringGuests(ids: string[]): number[] {
  return [...new Set(ids.flatMap(id => campaignsTestGatherings.get(id)?.guests ?? []))]
}
