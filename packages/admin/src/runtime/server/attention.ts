import type { AdminAttentionItemDto, AdminAttentionResult, AdminAttentionSeverity } from '../../types'

/** A check as `#admin-attention` holds it: the registration with its handler loaded. */
export type AdminAttentionCheck<E> = {
  id: string
  label: string
  labelKey?: string
  icon?: string
  severity?: AdminAttentionSeverity
  to?: string
  permission: string
  handler: (event: E) => AdminAttentionResult | Promise<AdminAttentionResult>
}

const statusOf = (error: unknown) => {
  const value = error as { statusCode?: unknown, status?: unknown } | null
  const code = value?.statusCode ?? value?.status
  return typeof code === 'number' ? code : undefined
}

/**
 * Runs the checks the caller may see, side by side, and answers them in the given order. A check is left out when the
 * caller lacks its permission (`can`), when its handler answers `null`, or when the handler throws `401`/`403` (it
 * checks more than the permission); any other failure keeps the item with `error: true` and a count of `0`. Kept free
 * of Nitro so a unit test runs it.
 */
export async function collectAdminAttention<E>(
  event: E,
  checks: AdminAttentionCheck<E>[],
  can: (permission: string) => boolean | Promise<boolean>,
): Promise<AdminAttentionItemDto[]> {
  const results = await Promise.all(checks.map(async (check): Promise<AdminAttentionItemDto | null> => {
    if (!(await can(check.permission))) return null
    const item: AdminAttentionItemDto = {
      id: check.id,
      label: check.label,
      ...(check.labelKey ? { labelKey: check.labelKey } : {}),
      ...(check.icon ? { icon: check.icon } : {}),
      severity: check.severity ?? 'warning',
      count: 0,
      ...(check.to ? { to: check.to } : {}),
    }
    try {
      const result = await check.handler(event)
      if (result === null || result === undefined) return null
      const { count, to } = typeof result === 'number' ? { count: result, to: undefined } : result
      return { ...item, count: Math.max(0, Math.floor(Number(count) || 0)), ...(to ? { to } : {}) }
    }
    catch (error) {
      const status = statusOf(error)
      if (status === 401 || status === 403) return null
      console.error(`[@frigear-nu/admin] The attention check "${check.id}" failed:`, error)
      return { ...item, error: true }
    }
  }))
  return results.filter((item): item is AdminAttentionItemDto => item !== null)
}
