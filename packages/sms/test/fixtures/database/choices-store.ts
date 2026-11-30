import type { NotificationChoices, NotifyChoicesStore } from '@frigear-nu/notify/types'

// Test-only: notify's choices store, standing in for `@frigear-nu/preferences`, in memory.
const choicesByUser = ((globalThis as { __smsTestChoices?: Map<number, NotificationChoices> }).__smsTestChoices ??= new Map())

const store: NotifyChoicesStore = {
  async readChoices(userId) {
    return choicesByUser.get(Number(userId)) ?? {}
  },
  async writeChoices(userId, choices) {
    const current = choicesByUser.get(Number(userId)) ?? {}
    const merged: NotificationChoices = { ...current }
    for (const [topic, channels] of Object.entries(choices)) merged[topic] = { ...current[topic], ...channels }
    choicesByUser.set(Number(userId), merged)
  },
}

export default store
