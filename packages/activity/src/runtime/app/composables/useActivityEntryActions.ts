import type { DropdownMenuItem } from '@nuxt/ui'
import type { ActivityItemDto } from '../../../types'
import { activityApi } from '../../utils/api'
import { $fetch, navigateTo, useAction, useActivityItem, useConfirmDialog, useLocaleLink, useModuleT } from '#imports'

/**
 * What staff (`activity:admin`) can do with an entry of the feed: `open` its record (when it has a page), `remove` it
 * (confirms first; the audit log keeps the deletion) and `menu(item)`: Open | Delete entry.
 */
export function useActivityEntryActions() {
  const t = useModuleT('activity')
  const confirm = useConfirmDialog()
  const { run } = useAction()
  const { localize } = useLocaleLink()
  const { label } = useActivityItem()

  const pathOf = (item: ActivityItemDto) => item.target?.path ? localize(item.target.path) : null

  function open(item: ActivityItemDto) {
    const path = pathOf(item)
    if (path) return navigateTo(path)
  }

  async function remove(item: ActivityItemDto): Promise<boolean> {
    const name = label(item)
    const confirmed = await confirm({
      title: t('entry.deleteTitle', 'Delete "{name}"?', { name }),
      description: item.count > 1
        ? t('entry.deleteGroupDescription', 'Only the newest of these {count} entries is deleted. Nobody sees it in a feed any more; the audit log keeps the action and the deletion.', { count: item.count })
        : t('entry.deleteDescription', 'Nobody sees it in a feed any more. The audit log keeps the action and the deletion.'),
      confirmText: t('entry.delete', 'Delete entry'),
      destructive: true,
    })
    if (!confirmed) return false
    const done = await run(
      // 204: resolves with no body, so map success to `true` (`run` resolves `undefined` on failure).
      () => $fetch(activityApi.admin.entry(item.id), { method: 'DELETE' }).then(() => true),
      { success: t('entry.deleted', 'Deleted "{name}"', { name }), error: t('entry.deleteFailed', 'Could not delete "{name}"', { name }) },
    )
    return done === true
  }

  function menu(item: ActivityItemDto, options: { onRemoved?: () => unknown } = {}): DropdownMenuItem[][] {
    const groups: DropdownMenuItem[][] = []
    if (pathOf(item)) groups.push([{ label: t('entry.open', 'Open record'), icon: 'i-lucide-arrow-right', onSelect: () => open(item) }])
    groups.push([{
      label: t('entry.delete', 'Delete entry'),
      icon: 'i-lucide-trash-2',
      color: 'error',
      onSelect: async () => {
        if (await remove(item)) await options.onRemoved?.()
      },
    }])
    return groups
  }

  return { open, remove, menu, pathOf }
}
