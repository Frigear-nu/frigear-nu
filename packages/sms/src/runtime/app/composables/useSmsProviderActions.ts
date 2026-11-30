import type { DropdownMenuItem } from '@nuxt/ui'
import type { SmsProviderDto, SmsProviderInput } from '../../../types'
import SmsProviderSlideover from '../components/SmsProviderSlideover.vue'
import SmsTestSlideover from '../components/SmsTestSlideover.vue'
import { SMS_KEYS, smsAdminApi } from './useSmsAdmin'
import { refreshNuxtData, useAction, useConfirmDialog, useModuleT, useOverlay, useToast } from '#imports'

/**
 * Everything you can do to a provider: `create` / `edit` (a `FormSlideover`), `test` (send a test message), `remove`
 * and `menu(provider)`. Config providers and the phones' provider are read-only: open and test only.
 */
export function useSmsProviderActions() {
  const t = useModuleT('sms')
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const toast = useToast()
  const { busy, run } = useAction()
  const refresh = () => Promise.all([refreshNuxtData(SMS_KEYS.providers), refreshNuxtData(SMS_KEYS.numbers)])

  async function create(): Promise<SmsProviderDto | false | undefined> {
    const saved = await overlay.create(SmsProviderSlideover, {
      destroyOnClose: true,
      props: {
        save: async (input: SmsProviderInput) => {
          const created = await smsAdminApi.createProvider(input)
          await refresh()
          return created
        },
      },
    }).open()
    if (saved) toast.add({ title: t('providers.created', 'Provider added'), description: saved.name, color: 'success', icon: 'i-lucide-check' })
    return saved
  }

  async function edit(provider: SmsProviderDto): Promise<SmsProviderDto | false | undefined> {
    const saved = await overlay.create(SmsProviderSlideover, {
      destroyOnClose: true,
      props: {
        provider,
        save: async ({ type: _type, ...input }: SmsProviderInput) => {
          const updated = await smsAdminApi.updateProvider(provider.id, input)
          await refresh()
          return updated
        },
      },
    }).open()
    if (saved) toast.add({ title: t('providers.updated', 'Provider saved'), description: saved.name, color: 'success', icon: 'i-lucide-check' })
    return saved
  }

  async function test(provider: SmsProviderDto) {
    const sent = await overlay.create(SmsTestSlideover, { destroyOnClose: true, props: { provider } }).open()
    if (!sent) return
    if (sent.status === 'failed') {
      toast.add({ title: t('providers.testFailed', 'The test message was not sent'), description: sent.error ?? provider.name, color: 'error', icon: 'i-lucide-circle-alert' })
      return
    }
    toast.add({
      title: sent.status === 'queued' ? t('providers.testQueued', 'Test message queued for the phone') : t('providers.testSent', 'Test message sent'),
      description: provider.name,
      color: 'success',
      icon: 'i-lucide-send',
    })
  }

  async function remove(provider: SmsProviderDto) {
    const confirmed = await confirm({
      title: t('providers.deleteTitle', 'Delete the provider {name}?', { name: provider.name }),
      description: t('providers.deleteDescription', 'Its numbers are deleted too, and messages are no longer sent through it. This cannot be undone.'),
      confirmText: t('providers.delete', 'Delete provider'),
      destructive: true,
    })
    if (!confirmed) return false
    return await run(async () => {
      await smsAdminApi.removeProvider(provider.id)
      await refresh()
      return true
    }, { success: t('providers.deleted', 'Provider deleted') }) ?? false
  }

  /** Open (or edit), test, then delete in its own group (database providers only). */
  const menu = (provider: SmsProviderDto): DropdownMenuItem[][] => {
    const readOnly = provider.source === 'config'
    const groups: DropdownMenuItem[][] = [[
      { label: readOnly ? t('providers.open', 'Open provider') : t('providers.edit', 'Edit provider'), icon: readOnly ? 'i-lucide-eye' : 'i-lucide-pencil', onSelect: () => { void edit(provider) } },
      ...(provider.type !== 'device' ? [{ label: t('providers.test', 'Send test message'), icon: 'i-lucide-send', onSelect: () => { void test(provider) } }] : []),
    ]]
    if (readOnly) return groups
    return [...groups, [
      { label: t('providers.delete', 'Delete provider'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => { void remove(provider) } },
    ]]
  }

  return { busy, create, edit, test, remove, menu }
}
