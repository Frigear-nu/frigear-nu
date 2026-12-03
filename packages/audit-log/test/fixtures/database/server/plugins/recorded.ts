// Test-only: remembers the action of every entry the `audit:recorded` hook announces.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('audit:recorded', ({ entry }) => {
    const heard = ((globalThis as { __auditRecorded?: string[] }).__auditRecorded ??= [])
    heard.push(entry.action)
  })
})
