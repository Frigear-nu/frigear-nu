import { eventsTestHookCalls } from '../../utils/hook-calls'

// Test-only: the recorded events hooks, filtered by `eventId` (the event's or the ticket's).
export default defineEventHandler((event) => {
  const { eventId } = getQuery(event) as { eventId?: string }
  return eventsTestHookCalls.filter(({ ctx }) => {
    const target = (ctx.event ?? ctx.ticket) as { id?: string, eventId?: string } | undefined
    return !eventId || target?.eventId === eventId || (ctx.event !== undefined && target?.id === eventId)
  })
})
