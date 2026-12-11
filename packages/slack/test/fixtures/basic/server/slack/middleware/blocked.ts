// Stops every request from one Slack user before any handler runs.
export default defineSlackMiddleware({
  handler({ context }) {
    if (context.userId === 'UBLOCKED') return { status: 200, body: { response_type: 'ephemeral', text: 'Blocked.' } }
  },
})
