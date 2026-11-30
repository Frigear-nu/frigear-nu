import SmsBroadcastSlideover from '../components/SmsBroadcastSlideover.vue'
import { SMS_KEYS } from './useSmsAdmin'
import { refreshNuxtData, useModuleT, useOverlay, useToast } from '#imports'

/** `send()`: the "Send SMS" slideover of the Messages tab; resolves with the started broadcast. */
export function useSmsBroadcastActions() {
  const t = useModuleT('sms')
  const overlay = useOverlay()
  const toast = useToast()

  async function send() {
    const saved = await overlay.create(SmsBroadcastSlideover, { destroyOnClose: true }).open()
    if (!saved) return saved
    toast.add({
      title: t('broadcast.started', 'SMS on its way'),
      description: saved.total === 1
        ? t('broadcast.startedDescriptionOne', '1 recipient')
        : t('broadcast.startedDescription', '{count} recipients', { count: saved.total }),
      color: 'success',
      icon: 'i-lucide-send',
    })
    await Promise.all([refreshNuxtData(SMS_KEYS.messages), refreshNuxtData(SMS_KEYS.broadcasts)])
    return saved
  }

  return { send }
}
