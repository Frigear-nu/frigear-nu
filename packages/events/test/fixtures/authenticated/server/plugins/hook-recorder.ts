import { eventsTestHookCalls } from '../utils/hook-calls'

// Test-only: records the events hooks another module (campaigns) follows an event by, so the suite can check what they
// carry. The context is copied as JSON: what a listener sees.
export default defineNitroPlugin((nitro) => {
  const record = (name: string) => (ctx: unknown) => {
    eventsTestHookCalls.push({ name, ctx: JSON.parse(JSON.stringify(ctx)) })
  }
  nitro.hooks.hook('events:updated', record('events:updated'))
  nitro.hooks.hook('events:status-changed', record('events:status-changed'))
  nitro.hooks.hook('events:deleted', record('events:deleted'))
  nitro.hooks.hook('events:ticket:paid', record('events:ticket:paid'))
  nitro.hooks.hook('events:ticket:refunded', record('events:ticket:refunded'))
  nitro.hooks.hook('events:ticket:checked-in', record('events:ticket:checked-in'))
})
