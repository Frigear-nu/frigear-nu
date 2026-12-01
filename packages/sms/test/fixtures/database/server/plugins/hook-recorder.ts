// Test-only: records the `sms:*` hooks and the emails sent (`GET /api/test/hooks`).
export type RecordedHook = { hook: string, ctx: Record<string, unknown> }

const recorded = ((globalThis as { __smsHooks?: RecordedHook[] }).__smsHooks ??= [])

export default defineNitroPlugin((nitroApp) => {
  for (const hook of ['sms:received', 'sms:sent', 'sms:delivered', 'sms:failed', 'sms:device:status'] as const) {
    nitroApp.hooks.hook(hook, (ctx: object) => {
      const { event: _event, ...rest } = ctx as Record<string, unknown>
      recorded.push({ hook, ctx: rest })
    })
  }
  // Emails (the iPhones' wake-up email): recorded before notify's driver sends them.
  nitroApp.hooks.hook('notify:email', ({ notification }: { notification: { to: string | string[], subject: string } }) => {
    recorded.push({ hook: 'notify:email', ctx: { to: notification.to, subject: notification.subject } })
  })
})
