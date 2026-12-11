import { defineSlackAssistant } from '../../../../src/runtime/utils'

export default defineSlackAssistant({
  description: 'Answers questions about the fixture.',
  async threadStarted({ context }) {
    await context.setSuggestedPrompts({ prompts: [{ title: 'Status', message: 'What is the status?' }] })
  },
  async userMessage({ context, payload }) {
    await context.setStatus({ status: 'is thinking...' })
    await context.say({ text: `You said: ${'text' in payload ? payload.text : ''}` })
  },
})
