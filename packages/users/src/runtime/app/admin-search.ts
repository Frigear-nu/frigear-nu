import { usersApi } from '../utils/api'
import { userDisplayName } from '../utils/profile'
import type { UsersPage } from './utils/admin-user'
import { useUserActions } from './composables/useUserActions'
import { $fetch, defineAdminSearch, useRuntimeConfig } from '#imports'

// The users' part of the admin ⌘K palette (registered in `module.ts` with the admin pages): "Add user" under Actions,
// and a Users group that finds people by name or email as you type, through the admin list (`users:list`).
export default defineAdminSearch(() => {
  const actions = useUserActions()
  const list = (useRuntimeConfig().public.users?.pages?.admin ?? '/admin/users').replace(/\/+$/, '')

  return [
    {
      group: 'actions',
      permission: 'users:create',
      items: ({ t }) => [{
        id: 'users-create',
        label: t('users.admin.create', 'Add user'),
        icon: 'i-lucide-user-plus',
        onSelect: () => actions.create(),
      }],
    },
    {
      id: 'users',
      label: 'Users',
      labelKey: 'users.admin.title',
      permission: 'users:list',
      order: 250,
      search: async (q, { signal }) => {
        const page = await $fetch<UsersPage>(usersApi.admin.users, { query: { q, pageSize: 5 }, signal })
        return page.items.map(user => ({
          id: `user-${user.id}`,
          label: userDisplayName(user),
          suffix: user.email,
          avatar: user.avatar ? { src: user.avatar, alt: user.name } : { icon: 'i-lucide-user' },
          to: `${list}/${user.id}`,
        }))
      },
    },
  ]
})
