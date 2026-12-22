<script setup lang="ts">
// Signed out: the start screen, a photo with sign-in and sign-up, then the website's upcoming events and the contact form
// (in a slideover, loaded when it is opened). In a wide window the photo is the left half. Signed in it
// redirects to the Home tab. It is also where a guarded page sends a visitor (`authorization.redirectTo`), with the
// page in `?redirect=`, and where a failed sign-in lands (`?error=sign-in`).
definePageMeta({
  // The photo reaches every edge, so no layout (it pads the page), navbar or tab bar. Always dark: the photo is, and the
  // status bar's text follows the colour mode.
  layout: false,
  colorMode: 'dark',
  mobile: { navbar: false, tabBar: false },
  // Already signed in when the app starts: straight to the Home tab, without rendering (and fetching for) this page. Only
  // with `access`: without it the guard of the Home tab sends the visitor back here, and the two would redirect forever.
  middleware: (to) => {
    if (useUserSession().loggedIn.value && useAuthorization().access.value) return navigateTo(useSignedInTarget()(to), { replace: true })
  },
})

const { t } = useI18n()
const route = useRoute()
const { loggedIn } = useUserSession()
const { login, signingIn, getClient } = useAuth()
const host = useMobileHost()
const hostPath = useHostPath()
const signedInTarget = useSignedInTarget()

const returnTo = computed(() => redirectQuery(route))

// Once a sign-in completes here: on to where the visitor was going, else the Home tab.
watch(loggedIn, (value) => {
  if (value) void navigateTo(signedInTarget(route), { replace: true })
})

const signInFailed = computed(() => route.query.error === 'sign-in')

async function signIn() {
  await login({ returnTo: returnTo.value })
}

// Sign-up happens on the website. Its `?redirect=` is the app's own sign-in (the `/oauth/authorize` URL with this app's
// PKCE challenge), which the website keeps through the email confirmation: following the emailed link finishes the
// sign-in in the app, even from another browser or after the app was closed (the pending sign-in is stored).
const signUpOpened = ref(false)
const contactOpen = ref(false)
async function createAccount() {
  let path = hostPath('/sign-up')
  try {
    const client = await getClient()
    const { url } = await client.startAuthorization({ returnTo: returnTo.value })
    const authorize = new URL(url)
    path = `${path}?redirect=${encodeURIComponent(`${authorize.pathname}${authorize.search}`)}`
  }
  catch (error) {
    // Without it the website signs the new account in on its own pages; the app's sign-in still works afterwards.
    console.warn('[app] Could not prepare the sign-in for sign-up:', error)
  }
  await host.open(path)
  signUpOpened.value = true
}
</script>

<template>
  <div class="relative min-h-dvh bg-default lg:grid lg:grid-cols-2">
    <div class="absolute inset-x-0 top-0 h-[72svh] lg:sticky lg:h-dvh">
      <img
        src="/images/start.webp"
        alt=""
        class="size-full object-cover object-[30%_50%]"
      >
      <div class="absolute inset-0 bg-linear-to-b from-black/35 via-transparent to-(--ui-bg) lg:bg-linear-to-r lg:from-transparent lg:via-transparent" />
    </div>

    <main class="relative mx-auto flex w-full max-w-md flex-col gap-8 px-6 pt-(--mobile-inset-top) pb-[calc(var(--mobile-inset-bottom)+1.5rem)] lg:justify-center lg:py-12">
      <section class="flex min-h-[84svh] flex-col gap-6 lg:min-h-0">
        <div class="flex flex-1 items-center justify-center lg:justify-start">
          <img
            src="/images/logo-dark.png"
            alt="Frigear"
            class="w-56 drop-shadow-lg lg:w-44"
          >
        </div>

        <div class="flex flex-col gap-2">
          <h1 class="text-3xl font-bold text-balance text-highlighted">
            {{ t('app.home.title') }}
          </h1>
          <p class="text-base text-pretty text-toned">
            {{ t('app.home.description') }}
          </p>
        </div>

        <UAlert
          v-if="signInFailed"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-alert"
          :title="t('app.home.signInFailed')"
        />
        <UAlert
          v-if="signUpOpened"
          color="info"
          variant="subtle"
          icon="i-lucide-mail-check"
          :title="t('app.home.confirmEmail.title')"
          :description="t('app.home.confirmEmail.description')"
        />

        <div class="flex flex-col gap-3">
          <UButton
            :label="t('app.home.signIn')"
            size="xl"
            block
            class="min-h-12"
            :loading="signingIn"
            data-sign-in
            @click="signIn"
          />
          <UButton
            :label="t('app.home.createAccount')"
            color="neutral"
            variant="outline"
            size="xl"
            block
            class="min-h-12"
            data-create-account
            @click="createAccount"
          />
        </div>
      </section>

      <HomeEvents hide-empty />

      <UButton
        :label="t('app.home.contact.title')"
        icon="i-lucide-message-circle"
        color="neutral"
        variant="link"
        class="self-center"
        data-contact
        @click="contactOpen = true"
      />
    </main>

    <USlideover
      v-model:open="contactOpen"
      :title="t('app.home.contact.title')"
      :description="t('app.home.contact.description')"
    >
      <template #body>
        <Suspense>
          <FormEmbed slug="contact" />
          <template #fallback>
            <USkeleton class="h-64 w-full" />
          </template>
        </Suspense>
      </template>
    </USlideover>
  </div>
</template>
