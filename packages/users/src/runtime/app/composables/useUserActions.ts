import type { DropdownMenuItem } from '@nuxt/ui'
import UserCreateSlideover from '../components/UserCreateSlideover.vue'
import type { UserCreateResult, UserRow, UserSubject } from '../utils/admin-user'
import { ADMIN_USERS_KEY } from '../utils/admin-user'
import { usersApi } from '../../utils/api'
import { $fetch, computed, navigateTo, refreshNuxtData, useAction, useConfirmDialog, useLocaleLink, useModuleT, useOverlay, useRuntimeConfig } from '#imports'

export interface UserMenuOptions {
  /** Extra groups between the sign-in link and the destructive group (modules add theirs here). */
  extra?: DropdownMenuItem[][]
  /** Runs after the user was deleted; without it the users list is refreshed. */
  onRemoved?: () => void | Promise<void>
  /** Runs after the user's avatar was removed; without it the users list is refreshed. */
  onAvatarRemoved?: () => void | Promise<void>
  /** Leave out "Open", e.g. on the user's own page. Default `true`. */
  open?: boolean
  /** Hide the entries the acting staff member may not use (known on the detail page). Both default to `true`. */
  can?: { update?: boolean, delete?: boolean }
}

/**
 * Everything staff do to a user: `create` (a slideover, then the new user's page), `remove` (confirm, toast, refresh),
 * `removeAvatar` (the same) and `menu(user)` for the `RowMenu` of the list rows and the detail heading, ordered Open,
 * sign-in link, extras, then Remove avatar and Delete in their own group.
 */
export function useUserActions() {
  const t = useModuleT('users')
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const { run } = useAction()
  const { localize } = useLocaleLink()

  const adminPage = useRuntimeConfig().public.users?.pages?.admin ?? '/admin/users'
  /** The users list. */
  const listPath = computed(() => localize(adminPage.replace(/\/+$/, '')))
  /** The admin page of one user. */
  const userPath = (id: number) => `${listPath.value}/${id}`

  /** Opens the create form, then opens the new user's page; resolves with the created user, or `false` when cancelled. */
  async function create(): Promise<UserRow | false> {
    const result = await overlay.create(UserCreateSlideover, { destroyOnClose: true }).open() as UserCreateResult
    if (!result || 'existing' in result) return false
    await navigateTo(userPath(result.id))
    return result
  }

  /** Confirms, deletes and refreshes. Resolves `true` once the user is gone. */
  async function remove(user: UserSubject, options: Pick<UserMenuOptions, 'onRemoved'> = {}): Promise<boolean> {
    const confirmed = await confirm({
      title: t('admin.deleteTitle', 'Delete {name}?', { name: user.name }),
      description: t('admin.deleteBody', 'This permanently removes the account and its sign-in methods. It cannot be undone.'),
      confirmText: t('admin.deleteUser', 'Delete user'),
      destructive: true,
    })
    if (!confirmed) return false
    const done = await run(
      () => $fetch(usersApi.admin.user(user.id), { method: 'DELETE' }).then(() => true),
      { success: t('admin.deleted', 'User deleted.') },
    )
    if (!done) return false
    if (options.onRemoved) await options.onRemoved()
    else await refreshNuxtData(ADMIN_USERS_KEY)
    return true
  }

  /** Confirms and removes the user's avatar (an inappropriate photo), then refreshes. Resolves `true` once it is gone. */
  async function removeAvatar(user: UserSubject, options: Pick<UserMenuOptions, 'onAvatarRemoved'> = {}): Promise<boolean> {
    const confirmed = await confirm({
      title: t('admin.removeAvatarTitle', 'Remove the avatar of {name}?', { name: user.name }),
      description: t('admin.removeAvatarBody', 'The photo disappears from their profile everywhere in the app, and an uploaded photo is deleted. They can add a new one.'),
      confirmText: t('admin.removeAvatar', 'Remove avatar'),
      destructive: true,
    })
    if (!confirmed) return false
    const done = await run(
      () => $fetch(usersApi.admin.avatar(user.id), { method: 'DELETE' }).then(() => true),
      { success: t('admin.avatarRemoved', 'Removed the avatar of {name}', { name: user.name }) },
    )
    if (!done) return false
    if (options.onAvatarRemoved) await options.onAvatarRemoved()
    else await refreshNuxtData(ADMIN_USERS_KEY)
    return true
  }

  /** Emails the sign-in link (or, for an unverified address, the verification email) again. */
  async function resend(user: UserSubject): Promise<boolean> {
    const sent = await run(
      () => $fetch(usersApi.admin.resend(user.id), { method: 'POST' }).then(() => true),
      { success: t('admin.resent', 'Sign-in link sent.') },
    )
    return !!sent
  }

  /** `RowMenu` items: Open, then the sign-in link, then `extra`, then Remove avatar and Delete in their own red group. */
  function menu(user: UserSubject, options: UserMenuOptions = {}): DropdownMenuItem[][] {
    const canUpdate = options.can?.update ?? true
    const canDelete = options.can?.delete ?? true
    const groups: DropdownMenuItem[][] = []

    const first: DropdownMenuItem[] = []
    if (options.open !== false) {
      first.push({ label: t('admin.open', 'Open'), icon: 'i-lucide-arrow-right', to: userPath(user.id) })
    }
    // Auth's resource mode sends no sign-in links: people sign in at the issuer.
    if (canUpdate && useRuntimeConfig().public.authentication?.mode !== 'resource') {
      first.push({
        label: user.emailVerifiedAt ? t('admin.resendLink', 'Resend sign-in link') : t('admin.sendVerification', 'Resend verification email'),
        icon: 'i-lucide-mail',
        onSelect: () => { void resend(user) },
      })
    }
    if (first.length) groups.push(first)
    groups.push(...(options.extra ?? []).filter(group => group.length))
    const destructive: DropdownMenuItem[] = []
    if (canUpdate && user.avatar) {
      destructive.push({
        label: t('admin.removeAvatar', 'Remove avatar'),
        icon: 'i-lucide-image-off',
        color: 'error',
        onSelect: () => { void removeAvatar(user, { onAvatarRemoved: options.onAvatarRemoved }) },
      })
    }
    if (canDelete) {
      destructive.push({
        label: t('admin.deleteUser', 'Delete user'),
        icon: 'i-lucide-trash-2',
        color: 'error',
        onSelect: () => { void remove(user, { onRemoved: options.onRemoved }) },
      })
    }
    if (destructive.length) groups.push(destructive)
    return groups
  }

  return { listPath, userPath, create, remove, removeAvatar, resend, menu }
}
