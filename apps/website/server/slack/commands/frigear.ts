// `/frigear`: the bot's command. Subcommands are added here; `/frigear help` lists them.
export default defineSlackCommand({
  command: '/frigear',
  description: 'Frigear from Slack',
  subcommands: {
    ping: {
      description: 'Check that the bot answers',
      async handler({ context }) {
        await context.respond({ text: 'pong', response_type: 'ephemeral' })
      },
    },
  },
})
