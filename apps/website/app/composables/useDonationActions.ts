import type { DropdownMenuItem } from '@nuxt/ui'
import DonationFormSlideover from '~/components/donations/DonationFormSlideover.vue'
import DonationImportSlideover from '~/components/donations/DonationImportSlideover.vue'
import { donationsApi } from '#shared/donations'
import type { AdminDonation, DonationOperation } from '#shared/donations'

export function useDonationActions(operations: Ref<DonationOperation[] | undefined>, refresh: () => Promise<void>) {
  const t = useModuleT('donationsAdmin')
  const overlay = useOverlay()
  const route = useRoute()
  const router = useRouter()
  const confirm = useConfirmDialog()
  const { run } = useAction()

  const editId = computed(() => typeof route.query.edit === 'string' ? route.query.edit : undefined)

  onMounted(() => watch([editId, operations], async ([id, choices], _, onCleanup) => {
    if (!id || !choices) return
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    const donation = await run(
      () => $fetch<AdminDonation>(donationsApi.record(id), { signal: controller.signal })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) throw error
          return undefined
        }),
      { error: t('loadRecordError', 'Could not load the donation') },
    )
    if (controller.signal.aborted || editId.value !== id) return
    if (donation) {
      const slideover = overlay.create(DonationFormSlideover, { destroyOnClose: true })
      const result = slideover.open({ donation, operations: choices })
      onCleanup(() => {
        if (overlay.isOpen(slideover.id)) slideover.close(false)
      })
      if (await result) await refresh()
    }
    if (editId.value === id) await router.replace({ query: { ...route.query, edit: undefined } })
  }, { immediate: true }))

  async function create() {
    const form = overlay.create(DonationFormSlideover, { destroyOnClose: true })
    if (await form.open({ operations: operations.value ?? [] })) await refresh()
  }

  function edit(donation: AdminDonation) {
    return router.push({ query: { ...route.query, edit: donation.id } })
  }

  async function importCsv() {
    const form = overlay.create(DonationImportSlideover, { destroyOnClose: true })
    if (await form.open()) await refresh()
  }

  async function remove(donation: AdminDonation) {
    const name = donation.recipientName
    if (!await confirm({
      title: t('deleteTitle', 'Delete the donation to {name}?', { name }),
      description: t('deleteDescription', 'This permanently removes the record. A public donation will disappear from the website totals and recipient list.'),
      confirmText: t('delete', 'Delete donation'),
      destructive: true,
    })) return

    const deleted = await run(async () => {
      await $fetch<undefined>(donationsApi.record(donation.id), { method: 'DELETE' })
      return true
    }, {
      success: t('deleted', 'Deleted the donation to {name}', { name }),
      error: t('deleteError', 'Could not delete the donation'),
    })
    if (deleted) await refresh()
  }

  function menu(donation: AdminDonation): DropdownMenuItem[][] {
    return [
      [{ label: t('edit', 'Edit donation'), icon: 'i-lucide-pencil', onSelect: () => edit(donation) }],
      [{ label: t('delete', 'Delete donation'), icon: 'i-lucide-trash-2', color: 'error', onSelect: () => remove(donation) }],
    ]
  }

  return { create, edit, importCsv, menu }
}
