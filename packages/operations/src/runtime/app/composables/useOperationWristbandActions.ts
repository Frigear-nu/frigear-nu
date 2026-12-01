import type { DropdownMenuItem } from '@nuxt/ui'
import OperationWristbandSlideover from '../wristbands/OperationWristbandSlideover.vue'
import OperationWristbandImportSlideover from '../wristbands/OperationWristbandImportSlideover.vue'
import { userDisplayName } from '@frigear-nu/users/api'
import { operationsApi } from '../../utils/api'
import { OPERATION_WRISTBAND_REVOKED_BY_LABELS } from '../../utils/wristbands'
import type { OperationWristbandDto } from '../../../types'
import { $fetch, useAction, useConfirmDialog, useFormat, useModuleT, useOverlay } from '#imports'

export type OperationWristbandMenuOptions = {
  /** Runs after a band was changed, replaced, revoked or deleted (refresh the list). */
  onChanged?: () => unknown
}

/**
 * What staff can do with the wristbands of an operation (`operation-wristbands:pii`): `create`, `edit` and `replace`
 * (a slideover, resolving with the saved band or `false`), `revoke` (`lost` or `revoked`, asks first), `remove` (asks
 * first), `importCsv` (the import slideover, resolving with the number of bands written or `false`), `menu(band)`,
 * the row menu: Edit, Replace, Mark as lost, Revoke | Delete, and `revokedNote(band)`, who took a band out of use and
 * when ("Revoked by Ada · 1 Dec 2026, 14:03"; `null` while active or when nobody was recorded).
 */
export function useOperationWristbandActions() {
  const t = useModuleT('operations')
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const { run } = useAction()

  const format = useFormat()

  const nameOf = (band: OperationWristbandDto) => band.user?.name || band.user?.email || `#${band.userId}`

  function revokedNote(band: OperationWristbandDto): string | null {
    if (band.status === 'active' || !band.revokedBy || !band.revokedAt) return null
    const reason = band.revokedReason ?? band.status
    const by = band.revokedByUser
    const name = by ? (userDisplayName(by) || by.email || `#${by.id}`) : `#${band.revokedBy}`
    return t(`wristbands.revokedBy.${reason}`, OPERATION_WRISTBAND_REVOKED_BY_LABELS[reason], { name, date: format.dateTime(band.revokedAt) })
  }

  async function create(operationId: string): Promise<OperationWristbandDto | false> {
    return await overlay.create(OperationWristbandSlideover, { destroyOnClose: true, props: { operationId } }).open() as OperationWristbandDto | false
  }

  async function edit(band: OperationWristbandDto): Promise<OperationWristbandDto | false> {
    return await overlay.create(OperationWristbandSlideover, { destroyOnClose: true, props: { operationId: band.operationId, wristband: band } }).open() as OperationWristbandDto | false
  }

  /** A new band for the person of `band`, which becomes `lost`. */
  async function replace(band: OperationWristbandDto): Promise<OperationWristbandDto | false> {
    return await overlay.create(OperationWristbandSlideover, { destroyOnClose: true, props: { operationId: band.operationId, replaceFor: band } }).open() as OperationWristbandDto | false
  }

  /** Takes an active band out of use, after asking. Resolves with the updated band, or `false`. */
  async function revoke(band: OperationWristbandDto, status: 'lost' | 'revoked'): Promise<OperationWristbandDto | false> {
    const name = nameOf(band)
    const lost = status === 'lost'
    const confirmed = await confirm({
      title: lost
        ? t('wristbands.lostTitle', 'Mark wristband {number} as lost?', { number: band.number })
        : t('wristbands.revokeTitle', 'Revoke wristband {number}?', { number: band.number }),
      description: lost
        ? t('wristbands.lostDescription', '{name} no longer wears it. Its number and NFC UID stay taken at this operation; give {name} a new band afterwards.', { name })
        : t('wristbands.revokeDescription', '{name} no longer wears it. Its number and NFC UID stay taken at this operation. This cannot be undone.', { name }),
      confirmText: lost ? t('wristbands.lostAction', 'Mark as lost') : t('wristbands.revokeAction', 'Revoke wristband'),
      destructive: !lost,
    })
    if (!confirmed) return false
    const updated = await run(
      () => $fetch<OperationWristbandDto>(operationsApi.admin.wristbandRevoke(band.operationId, band.id), { method: 'POST', body: { status } }),
      {
        success: lost
          ? t('wristbands.markedLost', 'Marked wristband {number} of {name} as lost', { number: band.number, name })
          : t('wristbands.revoked', 'Revoked wristband {number} of {name}', { number: band.number, name }),
        error: t('wristbands.revokeFailed', 'The wristband could not be changed'),
      },
    )
    return updated ?? false
  }

  async function remove(band: OperationWristbandDto): Promise<boolean> {
    const name = nameOf(band)
    const confirmed = await confirm({
      title: t('wristbands.deleteTitle', 'Delete wristband {number}?', { number: band.number }),
      description: t('wristbands.deleteDescription', 'Removes the band from {name} and frees its number and NFC UID. For a band that was handed out, mark it lost or revoke it instead.', { name }),
      confirmText: t('wristbands.deleteAction', 'Delete wristband'),
      destructive: true,
    })
    if (!confirmed) return false
    const done = await run(
      () => $fetch(operationsApi.admin.wristband(band.operationId, band.id), { method: 'DELETE' }).then(() => true),
      { success: t('wristbands.deleted', 'Deleted wristband {number} of {name}', { number: band.number, name }), error: t('wristbands.deleteFailed', 'The wristband could not be deleted') },
    )
    return done === true
  }

  async function importCsv(operationId: string): Promise<number | false> {
    return await overlay.create(OperationWristbandImportSlideover, { destroyOnClose: true, props: { operationId } }).open() as number | false
  }

  function menu(band: OperationWristbandDto, options: OperationWristbandMenuOptions = {}): DropdownMenuItem[][] {
    const changed = async (result: unknown) => {
      if (result) await options.onChanged?.()
    }
    const edits: DropdownMenuItem[] = [{
      label: t('wristbands.editAction', 'Edit wristband'),
      icon: 'i-lucide-pencil',
      onSelect: async () => changed(await edit(band)),
    }]
    if (band.status === 'active') {
      edits.push(
        { label: t('wristbands.replaceAction', 'Replace wristband'), icon: 'i-lucide-replace', onSelect: async () => changed(await replace(band)) },
        { label: t('wristbands.lostAction', 'Mark as lost'), icon: 'i-lucide-search-x', onSelect: async () => changed(await revoke(band, 'lost')) },
        { label: t('wristbands.revokeAction', 'Revoke wristband'), icon: 'i-lucide-ban', onSelect: async () => changed(await revoke(band, 'revoked')) },
      )
    }
    const destructive: DropdownMenuItem[] = [{
      label: t('wristbands.deleteAction', 'Delete wristband'),
      icon: 'i-lucide-trash-2',
      color: 'error',
      onSelect: async () => changed(await remove(band)),
    }]
    return [edits, destructive]
  }

  return { create, edit, replace, revoke, remove, importCsv, menu, revokedNote }
}
