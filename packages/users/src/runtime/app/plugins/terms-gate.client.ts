import { watch } from 'vue'
import { usersApi } from '../../utils/api'
import type { PublicModuleOptions, UserTermsStatusDto } from '../../../types'
import UsersTermsGate from '../components/UsersTermsGate.vue'
import { $fetch, defineNuxtPlugin, useLocaleLink, useOverlay, useRouter, useRuntimeConfig, useUserSession } from '#imports'

// With `users.terms`: a signed-in user who has not accepted the current terms (new terms, or an account made without
// the registration form: OAuth, passkey, a sign-in link, staff) gets a prompt they can only answer by accepting or
// signing out. The status is fetched once per sign-in (and again when the user changes); the prompt steps aside on the
// terms and privacy pages so they can be read.
export default defineNuxtPlugin({
  name: 'users:terms-gate',
  setup(nuxtApp) {
    const terms = (useRuntimeConfig().public.users as PublicModuleOptions | undefined)?.terms
    if (!terms) return

    nuxtApp.hook('app:mounted', () => {
      nuxtApp.runWithContext(() => {
        const { loggedIn, user } = useUserSession()
        const router = useRouter()
        const { isActive } = useLocaleLink()
        const gate = useOverlay().create(UsersTermsGate, { destroyOnClose: true })

        let status: UserTermsStatusDto | null = null
        let open = false
        let checked: unknown

        const onLegalPage = () => isActive(terms.url) || (!!terms.privacyUrl && isActive(terms.privacyUrl))

        const sync = () => {
          const needed = !!status && !status.upToDate && loggedIn.value && !onLegalPage()
          if (needed && !open) {
            open = true
            void gate.open({ status: status! }).then((next) => {
              open = false
              if (next) status = next
            })
          }
          else if (!needed && open) {
            open = false
            gate.close()
          }
        }

        const check = async () => {
          const id = (user.value as { id?: unknown } | null)?.id
          if (!loggedIn.value || id === undefined) {
            status = null
            checked = undefined
            return sync()
          }
          if (checked === id) return sync()
          checked = id
          try {
            status = await $fetch<UserTermsStatusDto>(usersApi.me.terms)
          }
          catch {
            // Not answered (offline, a server error): no prompt now, the next sign-in or reload asks again.
            status = null
            checked = undefined
          }
          sync()
        }

        watch([loggedIn, () => (user.value as { id?: unknown } | null)?.id], () => void check(), { immediate: true })
        router.afterEach(() => sync())
      })
    })
  },
})
