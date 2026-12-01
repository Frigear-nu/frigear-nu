import { operationsApi } from '@frigear-nu/operations/api'
import type { OperationWristbandOperationDto } from '@frigear-nu/operations/utils'
import { translate } from '@frigear-nu/ui/translated'

const STORAGE_KEY = 'frigear:wallet:pairing-operation'

const remembered = (): string | undefined => {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? undefined
  }
  catch {
    return undefined
  }
}

/**
 * The operation a wristband station works for (`GET /api/admin/operations/wristband-operations`): `?operation=`, the
 * last one used on this phone (remembered in `localStorage`), or the only one. Shared by the wristband scan modes.
 */
export function useWristbandOperation() {
  const { locale } = useI18n()
  const format = useFormat()
  const route = useRoute()

  const { data: operations, status, error, refresh } = useLazyFetch<OperationWristbandOperationDto[]>(operationsApi.admin.wristbandOperations, {
    key: 'wallet-pairing-operations',
    default: () => [],
  })

  const name = (operation: OperationWristbandOperationDto) => translate(operation.name, locale.value)
  const dates = (operation: OperationWristbandOperationDto) => operation.endsAt
    ? `${format.date(operation.startsAt)} – ${format.date(operation.endsAt)}`
    : format.date(operation.startsAt)

  const requested = typeof route.query.operation === 'string' ? route.query.operation : undefined
  const operationId = ref<string | undefined>()
  watch(operations, (list) => {
    if (!list?.length || list.some(operation => operation.id === operationId.value)) return
    const preferred = [requested, remembered()].find(id => id && list.some(operation => operation.id === id))
    operationId.value = preferred ?? (list.length === 1 ? list[0]!.id : undefined)
  }, { immediate: true })
  watch(operationId, (id) => {
    if (!id) return
    try {
      localStorage.setItem(STORAGE_KEY, id)
    }
    catch {
      // Private mode or storage off: the station asks again next time.
    }
  })
  const operation = computed(() => (operations.value ?? []).find(item => item.id === operationId.value))

  return { operations, status, error, refresh, operationId, operation, name, dates }
}
