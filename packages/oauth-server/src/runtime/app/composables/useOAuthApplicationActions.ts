import type { DropdownMenuItem } from '@nuxt/ui'
import type { AdminApplicationDto, ApplicationInput, CreatedApplicationDto } from '../../../types'
import OAuthApplicationSlideover from '../components/OAuthApplicationSlideover.vue'
import OAuthCredentialsModal from '../components/OAuthCredentialsModal.vue'
import OAuthDynamicClientSlideover from '../components/OAuthDynamicClientSlideover.vue'
import { OAUTH_APPLICATIONS_KEY, oauthApplicationsApi } from './useOAuthApplications'
import { ref, refreshNuxtData, useAction, useConfirmDialog, useCopyToClipboard, useModuleT, useOverlay, useRoute, useRouter, useToast } from '#imports'

type SavedApplication = AdminApplicationDto | CreatedApplicationDto | false | undefined

/**
 * Everything you can do to an application: `create` / `edit` (a `FormSlideover`), `remove`, `toggle`, `rotateSecret`,
 * `signOutEveryone`, `copyClientId` and `menu(application)` for the row menu. Toasts, confirmations and the refresh
 * of the admin list are handled here.
 *
 * `edit` owns the `?application=<id>` query parameter of the page it is opened from: it is set while the form is open
 * and cleared when it closes, so an edit can be linked to and survives a reload (the admin page opens it again).
 */
export function useOAuthApplicationActions() {
  const t = useModuleT('oauthServer')
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const toast = useToast()
  const { busy, run } = useAction()
  const { copy } = useCopyToClipboard()

  const route = useRoute()
  const router = useRouter()
  /** The application whose form is open, so a second `edit` for it (the page reacting to the query) is ignored. */
  const editing = ref<string | null>(null)

  const refresh = () => refreshNuxtData(OAUTH_APPLICATIONS_KEY)

  /** Sets or clears `?application=` without adding a history entry. */
  function setQuery(id: string | null) {
    const { application: _previous, ...rest } = route.query
    return router.replace({ query: id ? { ...rest, application: id } : rest })
  }

  /** Shows the client secret once, with the `.env` an app needs to sign in with it. */
  function showCredentials(credentials: { name: string, clientId: string, clientSecret: string | null, issuer: string, redirectUri: string | null }) {
    overlay.create(OAuthCredentialsModal, { destroyOnClose: true, props: credentials }).open()
  }

  /** Opens the form to add an application. Resolves with the application, or `false` when cancelled. */
  async function create(): Promise<SavedApplication> {
    const saved = await overlay.create(OAuthApplicationSlideover, {
      destroyOnClose: true,
      props: {
        save: async (input: ApplicationInput) => {
          const created = await oauthApplicationsApi.create(input)
          await refresh()
          return created
        },
      },
    }).open()
    if (saved && 'clientSecret' in saved) {
      toast.add({ title: t('admin.created', 'Application created'), description: saved.name, color: 'success', icon: 'i-lucide-check' })
      showCredentials({ name: saved.name, clientId: saved.clientId, clientSecret: saved.clientSecret, issuer: saved.issuer, redirectUri: saved.callbackUrl ?? saved.redirectUris[0] ?? null })
    }
    return saved
  }

  /**
   * Opens the form to edit an application and puts `?application=<id>` in the URL while it is open. Resolves with the
   * application, or `false` when cancelled (`undefined` when its form is already open).
   */
  async function edit(application: AdminApplicationDto): Promise<SavedApplication> {
    if (editing.value === application.id) return undefined
    editing.value = application.id
    const path = route.path
    await setQuery(application.id)
    try {
      // A client that registered itself is read-only: its details, nothing to save.
      if (application.dynamic) {
        return await overlay.create(OAuthDynamicClientSlideover, { destroyOnClose: true, props: { application } }).open()
      }
      const saved = await overlay.create(OAuthApplicationSlideover, {
        destroyOnClose: true,
        props: {
          application,
          save: async (input: ApplicationInput) => {
            const updated = await oauthApplicationsApi.update(application.id, input)
            await refresh()
            return updated
          },
        },
      }).open()
      if (saved) toast.add({ title: t('admin.updated', 'Application updated'), description: saved.name, color: 'success', icon: 'i-lucide-check' })
      return saved
    }
    finally {
      editing.value = null
      // Only while still on the page it was opened from: the visitor may have navigated away with the form open.
      if (route.path === path && route.query.application === application.id) await setQuery(null)
    }
  }

  async function remove(application: AdminApplicationDto) {
    const confirmed = await confirm({
      title: t('admin.deleteTitle', 'Delete {name}?', { name: application.name }),
      description: t('admin.deleteDescription', 'Users can no longer sign in to it and every active sign-in ends. This cannot be undone.'),
      confirmText: t('admin.delete', 'Delete application'),
      destructive: true,
    })
    if (!confirmed) return false
    const done = await run(async () => {
      await oauthApplicationsApi.remove(application.id)
      await refresh()
      return true
    }, { success: t('admin.deleted', 'Application deleted') })
    return done ?? false
  }

  async function toggle(application: AdminApplicationDto) {
    await run(async () => {
      await oauthApplicationsApi.update(application.id, { isActive: !application.isActive })
      await refresh()
    }, { success: application.isActive ? t('admin.disabledToast', 'Application disabled') : t('admin.enabled', 'Application enabled') })
  }

  async function rotateSecret(application: AdminApplicationDto) {
    const confirmed = await confirm({
      title: t('admin.rotateTitle', 'Replace the client secret of {name}?', { name: application.name }),
      description: t('admin.rotateDescription', 'The old secret stops working and everyone is signed out of the application.'),
      confirmText: t('admin.newSecret', 'New client secret'),
      destructive: true,
    })
    if (!confirmed) return
    const rotated = await run(async () => {
      const result = await oauthApplicationsApi.rotateSecret(application.id)
      await refresh()
      return result
    }, { success: t('admin.secretReplaced', 'Client secret replaced') })
    if (rotated) {
      showCredentials({
        name: application.name,
        clientId: application.id,
        clientSecret: rotated.clientSecret,
        issuer: rotated.issuer,
        redirectUri: application.callbackUrl ?? application.redirectUris[0] ?? null,
      })
    }
  }

  async function signOutEveryone(application: AdminApplicationDto) {
    const confirmed = await confirm({
      title: t('admin.signOutTitle', 'Sign everyone out of {name}?', { name: application.name }),
      description: t('admin.signOutDescription', 'Their sessions in the application end. They can sign in again.'),
      confirmText: t('admin.signOutEveryone', 'Sign everyone out'),
      destructive: true,
    })
    if (!confirmed) return
    await run(async () => {
      await oauthApplicationsApi.revokeGrants(application.id)
      await refresh()
    }, { success: t('admin.signedOut', 'Everyone signed out') })
  }

  const copyClientId = (application: AdminApplicationDto) => copy(application.id, t('credentials.copiedClientId', 'Client ID copied'))

  /**
   * The row menu: edits, then the destructive action in its own group (none for configured clients: config owns them).
   * A client that registered itself only opens read-only, and can be disabled or deleted.
   */
  const menu = (application: AdminApplicationDto): DropdownMenuItem[][] => [[
    application.dynamic
      ? { label: t('admin.open', 'Open application'), icon: 'i-lucide-eye', onSelect: () => { void edit(application) } }
      : { label: t('admin.edit', 'Edit application'), icon: 'i-lucide-pencil', onSelect: () => { void edit(application) } },
    { label: t('admin.copyClientId', 'Copy client ID'), icon: 'i-lucide-copy', onSelect: () => { void copyClientId(application) } },
    {
      label: application.isActive ? t('admin.disable', 'Disable application') : t('admin.enable', 'Enable application'),
      icon: application.isActive ? 'i-lucide-pause' : 'i-lucide-play',
      onSelect: () => { void toggle(application) },
    },
    // Public clients have no secret to replace.
    ...(application.clientType === 'public' ? [] : [{ label: t('admin.newSecret', 'New client secret'), icon: 'i-lucide-key-round', onSelect: () => { void rotateSecret(application) } }]),
    { label: t('admin.signOutEveryone', 'Sign everyone out'), icon: 'i-lucide-log-out', onSelect: () => { void signOutEveryone(application) } },
  ], ...(application.managed
    ? []
    : [[
        { label: t('admin.delete', 'Delete application'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => { void remove(application) } },
      ]])]

  return { busy, create, edit, remove, toggle, rotateSecret, signOutEveryone, copyClientId, menu }
}
