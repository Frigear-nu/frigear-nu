import type { UserPreferences } from '../../../types'
import { preferencesApi } from '../../utils/api'
import { $fetch, computed, ref, useUserSession } from '#imports'

/**
 * The signed-in user's preferences, typed from every registered definer file.
 *
 *     const { preferences, set } = useUserPreferences()
 *     await set('colorMode', 'dark')
 *
 * Only the keys of `UserPreferences` are here. A key its module registered as `managed` (such as
 * `notificationChannels` or `dashboardLayouts`) is left out on purpose: the session never carries it and
 * `PATCH /api/preferences` refuses it. Its module reads and writes it through its own routes; on the server,
 * `getUserPreference(row, key)` reads it from the user row (`ManagedUserPreferences` types it).
 */
export const useUserPreferences = () => {
  const { user, fetch: refreshSession } = useUserSession()
  const pending = ref(false)

  const preferences = computed<UserPreferences>(() => (user.value?.preferences ?? {}) as UserPreferences)

  /** One preference from the session. `managed` keys are not in the session, so they are not offered here. */
  function get<K extends keyof UserPreferences>(key: K): UserPreferences[K] | undefined {
    return preferences.value[key]
  }

  /**
   * Saves one preference (`null` clears it) and refreshes the session so `preferences` reflects it. `managed` keys
   * are not offered: the server refuses them (400 `preference_managed`), their module's own routes write them.
   */
  async function set<K extends keyof UserPreferences>(key: K, value: UserPreferences[K] | null) {
    pending.value = true
    try {
      await $fetch(preferencesApi.root, { method: 'PATCH', body: { [key]: value } })
      await refreshSession()
    }
    finally {
      pending.value = false
    }
  }

  return { preferences, get, set, pending }
}
