export default defineSlackCommand({
  command: '/remind-crew',
  description: 'Registered by a module',
  async handler({ context, args }) {
    await context.respond({ text: `Reminder: ${args.raw}` })
  },
})
