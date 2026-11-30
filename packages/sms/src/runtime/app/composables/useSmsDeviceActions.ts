import type { DropdownMenuItem } from '@nuxt/ui'
import type { SmsDeviceDto, SmsDeviceInput, SmsPairingPurpose } from '../../../types'
import SmsDeviceSlideover from '../components/SmsDeviceSlideover.vue'
import SmsPairingModal from '../components/SmsPairingModal.vue'
import { SMS_KEYS, smsAdminApi } from './useSmsAdmin'
import { refreshNuxtData, useAction, useConfirmDialog, useModuleT, useOverlay, useToast } from '#imports'

/**
 * Everything you can do to a paired phone: `create` (then show its pairing code), `edit`, `pair` / `unlock` (a QR code,
 * shown once), `revoke`, `remove` and `menu(device)`.
 */
export function useSmsDeviceActions() {
  const t = useModuleT('sms')
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const toast = useToast()
  const { busy, run } = useAction()
  const refresh = () => Promise.all([refreshNuxtData(SMS_KEYS.devices), refreshNuxtData(SMS_KEYS.numbers)])

  async function showCode(device: SmsDeviceDto, purpose: SmsPairingPurpose) {
    const pairing = await run(() => smsAdminApi.pairing(device.id, purpose))
    if (!pairing) return
    await overlay.create(SmsPairingModal, { destroyOnClose: true, props: { device, pairing } }).open()
    await refresh()
  }

  const pair = (device: SmsDeviceDto) => showCode(device, 'pair')
  const unlock = (device: SmsDeviceDto) => showCode(device, 'unlock')

  async function create() {
    const saved = await overlay.create(SmsDeviceSlideover, {
      destroyOnClose: true,
      props: {
        save: async (input: SmsDeviceInput) => {
          const created = await smsAdminApi.createDevice(input)
          await refresh()
          return created
        },
      },
    }).open()
    if (!saved) return saved
    toast.add({ title: t('phones.created', 'Phone added'), description: saved.name, color: 'success', icon: 'i-lucide-check' })
    await pair(saved)
    return saved
  }

  async function edit(device: SmsDeviceDto) {
    const saved = await overlay.create(SmsDeviceSlideover, {
      destroyOnClose: true,
      props: {
        device,
        save: async (input: SmsDeviceInput) => {
          const updated = await smsAdminApi.updateDevice(device.id, input)
          await refresh()
          return updated
        },
      },
    }).open()
    if (saved) toast.add({ title: t('phones.updated', 'Phone saved'), description: saved.name, color: 'success', icon: 'i-lucide-check' })
    return saved
  }

  async function revoke(device: SmsDeviceDto) {
    const confirmed = await confirm({
      title: t('phones.revokeTitle', 'Sign out {name}?', { name: device.name }),
      description: t('phones.revokeDescription', 'The phone stops sending and receiving at once, and its waiting messages go to other numbers. Pair it again to use it.'),
      confirmText: t('phones.revoke', 'Sign out phone'),
      destructive: true,
    })
    if (!confirmed) return
    await run(async () => {
      await smsAdminApi.revokeDevice(device.id)
      await refresh()
    }, { success: t('phones.revoked', 'Phone signed out') })
  }

  async function remove(device: SmsDeviceDto) {
    const confirmed = await confirm({
      title: t('phones.deleteTitle', 'Delete the phone {name}?', { name: device.name }),
      description: t('phones.deleteDescription', 'Its lines are deleted, its waiting messages go to other numbers, and the message log keeps what it sent. This cannot be undone.'),
      confirmText: t('phones.delete', 'Delete phone'),
      destructive: true,
    })
    if (!confirmed) return false
    return await run(async () => {
      await smsAdminApi.removeDevice(device.id)
      await refresh()
      return true
    }, { success: t('phones.deleted', 'Phone deleted') }) ?? false
  }

  /** Edit, pair or unlock, then sign out and delete in their own group. */
  const menu = (device: SmsDeviceDto): DropdownMenuItem[][] => [[
    { label: t('phones.edit', 'Edit phone'), icon: 'i-lucide-pencil', onSelect: () => { void edit(device) } },
    device.paired
      ? { label: t('phones.unlock', 'Show unlock code'), icon: 'i-lucide-lock-open', onSelect: () => { void unlock(device) } }
      : { label: t('phones.pair', 'Show pairing code'), icon: 'i-lucide-qr-code', onSelect: () => { void pair(device) } },
  ], [
    ...(device.paired ? [{ label: t('phones.revoke', 'Sign out phone'), icon: 'i-lucide-log-out', color: 'error' as const, onSelect: () => { void revoke(device) } }] : []),
    { label: t('phones.delete', 'Delete phone'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => { void remove(device) } },
  ]]

  return { busy, create, edit, pair, unlock, revoke, remove, menu }
}
