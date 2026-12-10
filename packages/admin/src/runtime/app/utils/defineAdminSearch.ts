import type { AdminSearchDefinition } from '../../utils/search-shared'

/**
 * Types the default export of a file passed to `registerAdminSearch`: one source of the admin ⌘K palette, several, or a
 * function returning them, which runs in the admin layout's `setup()` and may call composables. Returns its argument.
 *
 * ```ts
 * export default defineAdminSearch(() => {
 *   const actions = useUserActions()
 *   return [
 *     { group: 'actions', items: [{ label: 'Add user', icon: 'i-lucide-user-plus', onSelect: () => actions.create() }] },
 *     { id: 'users', label: 'Users', search: async (q, { signal }) => findUsers(q, signal) },
 *   ]
 * })
 * ```
 */
export const defineAdminSearch = (definition: AdminSearchDefinition): AdminSearchDefinition => definition
