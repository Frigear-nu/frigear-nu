// Test-only: the events hooks the suite watches (`plugins/hook-recorder.ts`), read and reset by `/api/test/hooks`.
export type EventsTestHookCall = { name: string, ctx: Record<string, unknown> }

export const eventsTestHookCalls: EventsTestHookCall[] = []
