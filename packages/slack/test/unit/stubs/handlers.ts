import { defineSlackCommand } from '../../../src/runtime/utils/define'

// Stands in for the `#slack/handlers` virtual module in route tests.
export const handlers = [{
  source: 'server/slack/commands/ping.ts',
  kind: 'command' as const,
  handler: defineSlackCommand({ command: '/ping', handler: async ({ context }) => {
    await context.respond({ text: 'pong' })
  } }),
}]
