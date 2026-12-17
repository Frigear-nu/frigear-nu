export default defineSlackCommand({
  command: '/ping',
  description: 'Check the bot',
  subcommands: {
    echo: {
      description: 'Say it back',
      async handler({ context, args }) {
        await context.respond({ text: args.args.join(' ') })
      },
    },
    who: {
      description: 'Who am I in the app',
      async handler({ context }) {
        const actor = await resolveSlackActor(context)
        await context.respond({ text: `user:${actor.userId ?? 'none'} via:${actor.via ?? 'none'}` })
      },
    },
  },
  async handler({ context }) {
    await context.respond({ text: 'pong' })
  },
})
