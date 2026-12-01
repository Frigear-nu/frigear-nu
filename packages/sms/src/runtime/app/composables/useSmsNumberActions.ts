import type { DropdownMenuItem } from '@nuxt/ui'
import type { SmsNumberDto, SmsNumberInput } from '../../../types'
import SmsNumberSlideover from '../components/SmsNumberSlideover.vue'
import { SMS_KEYS, smsAdminApi } from './useSmsAdmin'
import { refreshNuxtData, useAction, useConfirmDialog, useModuleT, useOverlay, useToast } from '#imports'

/** Everything you can do to a number: `create` / `edit`, `toggle`, `remove` and `menu(number)`. Config numbers only open. */
export function useSmsNumberActions() {
  const t = useModuleT('sms')
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const toast = useToast()
  const { busy, run } = useAction()
  const refresh = () => refreshNuxtData(SMS_KEYS.numbers)
  const nameOf = (number: SmsNumberDto) => number.label || number.number || t('numbers.unknownNumber', 'Number not known yet')

  async function create() {
    const saved = await overlay.create(SmsNumberSlideover, {
      destroyOnClose: true,
      props: {
        save: async (input: SmsNumberInput) => {
          const created = await smsAdminApi.createNumber(input)
          await refresh()
          return created
        },
      },
    }).open()
    if (saved) toast.add({ title: t('numbers.created', 'Number added'), description: nameOf(saved), color: 'success', icon: 'i-lucide-check' })
    return saved
  }

  async function edit(number: SmsNumberDto) {
    const saved = await overlay.create(SmsNumberSlideover, {
      destroyOnClose: true,
      props: {
        number,
        save: async (input: SmsNumberInput) => {
          const updated = await smsAdminApi.updateNumber(number.id, input)
          await refresh()
          return updated
        },
      },
    }).open()
    if (saved) toast.add({ title: t('numbers.updated', 'Number saved'), description: nameOf(saved), color: 'success', icon: 'i-lucide-check' })
    return saved
  }

  async function toggle(number: SmsNumberDto) {
    await run(async () => {
      await smsAdminApi.updateNumber(number.id, { enabled: !number.enabled })
      await refresh()
    }, { success: number.enabled ? t('numbers.disabledToast', 'Number turned off') : t('numbers.enabledToast', 'Number turned on') })
  }

  async function remove(number: SmsNumberDto) {
    const confirmed = await confirm({
      title: t('numbers.deleteTitle', 'Delete {name}?', { name: nameOf(number) }),
      description: number.deviceId
        ? t('numbers.deleteLineDescription', 'The phone reports the line again on its next heartbeat, turned off.')
        : t('numbers.deleteDescription', 'Messages are no longer sent from it, and texts to it are no longer received. This cannot be undone.'),
      confirmText: t('numbers.delete', 'Delete number'),
      destructive: true,
    })
    if (!confirmed) return false
    return await run(async () => {
      await smsAdminApi.removeNumber(number.id)
      await refresh()
      return true
    }, { success: t('numbers.deleted', 'Number deleted') }) ?? false
  }

  const menu = (number: SmsNumberDto): DropdownMenuItem[][] => number.source === 'config'
    ? [[{ label: t('numbers.open', 'Open number'), icon: 'i-lucide-eye', onSelect: () => { void edit(number) } }]]
    : [[
        { label: t('numbers.edit', 'Edit number'), icon: 'i-lucide-pencil', onSelect: () => { void edit(number) } },
        { label: number.enabled ? t('numbers.disable', 'Turn number off') : t('numbers.enable', 'Turn number on'), icon: number.enabled ? 'i-lucide-pause' : 'i-lucide-play', onSelect: () => { void toggle(number) } },
      ], [
        { label: t('numbers.delete', 'Delete number'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => { void remove(number) } },
      ]]

  return { busy, create, edit, toggle, remove, menu }
}
