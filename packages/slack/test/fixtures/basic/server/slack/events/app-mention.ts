export default defineSlackEvent({
  event: 'app_mention',
  async handler({ payload, context }) {
    await sendSlackMessage({ channel: payload.channel, threadTs: payload.ts, text: 'Hi there', teamId: context.teamId })
  },
})
