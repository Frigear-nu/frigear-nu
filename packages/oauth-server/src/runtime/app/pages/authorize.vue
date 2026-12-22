<script setup lang="ts">
import type { ConsentDto, OAuthScopeDefinition } from '../../../types'
import { isNativeRedirectUri, websiteDomain } from '../../utils'
import { oauthServerApi, oidc } from '../../utils/api'
import { type ConsentArea, groupConsentAreas, humanizeResource } from '../../utils/consent-areas'
import OAuthConsentArea from '../components/OAuthConsentArea.vue'
import { authApi } from '@frigear-nu/auth/api'
import { $fetch, computed, navigateTo, onBeforeUnmount, onMounted, ref, useAppConfig, useAuthPages, useErrorToast, useFetch, useLocaleLink, useModuleT, useNuxtApp, useRoute } from '#imports'

defineOptions({ name: 'OAuthAuthorizePage' })

const t = useModuleT('oauthServer')
const route = useRoute()
// In this page's language, like the sign-in redirect of `/oauth/authorize`.
const signInPath = useLocaleLink().localize(useAuthPages().login)
const showError = useErrorToast()
// The same branding as the sign-in pages (`app.config.ts`: `users: { authLogo }`).
const logo = useAppConfig().users?.authLogo as string | { light: string, dark: string } | undefined

const { data, error } = await useFetch<ConsentDto>(oauthServerApi.consent, {
  query: route.query,
  key: `oauth-server:consent:${route.fullPath}`,
})

// Not signed in (e.g. the session expired on the way here): sign in and come back.
const signInUrl = `${signInPath}?redirect=${encodeURIComponent(route.fullPath)}`
if (error.value?.statusCode === 401) {
  await navigateTo(signInUrl)
}

// What the user decides on, fixed at load: nothing that happens to the fetched data on the way out changes the page.
const consent = data.value
const application = consent?.application
const dynamic = consent?.dynamic
const domain = websiteDomain(application?.websiteUrl)
// An icon is an Iconify name (`i-lucide-...`); an image URL is shown as a logo. Without either, the initial.
const iconIsImage = /^(?:https?:)?\/\//.test(application?.icon ?? '') || !!application?.icon?.startsWith('/')
const initial = application?.name.trim().charAt(0).toUpperCase() || '?'

const i18n = useNuxtApp().$i18n as { t: (key: string) => string, te?: (key: string) => boolean } | undefined
// Scope labels name full i18n keys (any namespace).
const translated = (key: string | undefined, fallback: string | undefined) => key && i18n?.te?.(key) ? i18n.t(key) : fallback

function toItem(scope: OAuthScopeDefinition) {
  const known: Record<string, string> = {
    openid: t('authorize.scope.openid', 'Verify your identity'),
    profile: t('authorize.scope.profile', 'Your name and profile picture'),
    email: t('authorize.scope.email', 'Your email address'),
    offline_access: t('authorize.scope.offline_access', 'Stay signed in'),
  }
  const label = translated(scope.labelKey, scope.label)
  const description = translated(scope.descriptionKey, scope.description)
  // A scope often only has a description: it is the best title there is.
  return {
    name: scope.name,
    label: label || known[scope.name] || description || scope.name,
    description: label ? description : undefined,
  }
}

function areaTitle(area: ConsentArea) {
  if (area.kind === 'account') return t('authorize.accountGroup', 'Your account')
  if (area.kind === 'service') return area.name!
  if (area.kind === 'other') return t('authorize.otherGroup', 'Other')
  return t(`authorize.areas.${area.name}`, humanizeResource(area.name!))
}

const areas = computed(() => {
  // Older servers only send `scope`.
  const details = new Map((consent?.scopes ?? []).map(scope => [scope.name, scope]))
  const scopes = (consent?.scope ?? []).map(name => details.get(name) ?? { name })
  return groupConsentAreas(scopes).map(area => ({ key: area.key, title: areaTitle(area), items: area.scopes.map(toItem) }))
})

// A client that registered itself (CIMD, DCR): nobody vetted it, so every scope is a choice the user can untick.
const selectedScopes = ref<string[]>([...(consent?.scope ?? [])])
function toggleScopes(names: string[], on: boolean) {
  const others = selectedScopes.value.filter(name => !names.includes(name))
  selectedScopes.value = on ? [...others, ...names] : others
}

// The areas start as rows when they all fit the screen, and as one row that names them when they do not. CSS decides, by
// the number of rows, so the server renders the right one and turning the phone keeps it right.
const FOLDS = [
  { max: 2, summary: 'hidden', list: '' },
  { max: 4, summary: '[@media(min-height:660px)]:hidden', list: 'hidden [@media(min-height:660px)]:block' },
  { max: 6, summary: '[@media(min-height:750px)]:hidden', list: 'hidden [@media(min-height:750px)]:block' },
  { max: 8, summary: '[@media(min-height:840px)]:hidden', list: 'hidden [@media(min-height:840px)]:block' },
  { max: 12, summary: '[@media(min-height:1020px)]:hidden', list: 'hidden [@media(min-height:1020px)]:block' },
  { max: Infinity, summary: '', list: 'hidden' },
]
const fold = computed(() => FOLDS.find(step => areas.value.length <= step.max)!)
const showAreas = ref(false)
const SUMMARY_NAMES = 3
const summary = computed(() => {
  const names = areas.value.map(area => area.title)
  const rest = names.length - SUMMARY_NAMES
  return rest > 0
    ? t('authorize.areasSummary', '{names} and {count} more', { names: names.slice(0, SUMMARY_NAMES).join(', '), count: rest })
    : names.join(', ')
})
const summaryCount = computed(() => {
  const total = consent?.scope.length ?? 0
  return dynamic && selectedScopes.value.length < total
    ? t('authorize.permissionsChosen', 'Permissions: {count} of {total}', { count: selectedScopes.value.length, total })
    : t('authorize.permissionCount', 'Permissions: {count}', { count: total })
})

const showWarning = ref(false)

const pending = ref<'approve' | 'deny' | 'switch' | null>(null)
// The decision is made and the browser is on its way: the page stays as it is, only the buttons make way for a status.
const leaving = ref(false)
// A native app's redirect: iOS only opens a custom scheme from a tap, not after a fetch, so there is a button for it when
// the app has not taken over after a moment.
const appRedirectUrl = ref<string | null>(null)
const showReturn = ref(false)
let returnTimer: ReturnType<typeof setTimeout> | undefined
const RETURN_AFTER = 1500

function reset() {
  clearTimeout(returnTimer)
  pending.value = null
  leaving.value = false
  showReturn.value = false
  appRedirectUrl.value = null
}

// The browser's back button brings the page back as it was left, waiting: let the user decide again.
function onPageShow(event: PageTransitionEvent) {
  if (event.persisted) reset()
}
onMounted(() => window.addEventListener('pageshow', onPageShow))
onBeforeUnmount(() => {
  window.removeEventListener('pageshow', onPageShow)
  clearTimeout(returnTimer)
})

async function decide(approved: boolean) {
  pending.value = approved ? 'approve' : 'deny'
  try {
    const { redirectUrl } = await $fetch<{ redirectUrl: string }>(oidc.authorize, {
      method: 'POST',
      // A dynamic client only gets the scopes the user left ticked.
      body: { ...route.query, approved, ...(dynamic ? { scopes: selectedScopes.value } : {}) },
    })
    leaving.value = true
    if (isNativeRedirectUri(redirectUrl)) {
      appRedirectUrl.value = redirectUrl
      returnTimer = setTimeout(() => (showReturn.value = true), RETURN_AFTER)
      window.location.href = redirectUrl
      return
    }
    await navigateTo(redirectUrl, { external: true })
  }
  catch (err) {
    showError(err, t('authorize.failed', 'Could not complete the sign-in. Please try again.'))
    reset()
  }
}

// "Not you?": sign out, then sign in again and come back to this request. A full load drops the old session state.
async function switchAccount() {
  pending.value = 'switch'
  try {
    await $fetch(authApi.logout, { method: 'POST' })
    await navigateTo(signInUrl, { external: true })
  }
  catch (err) {
    showError(err, t('authorize.switchFailed', 'Could not sign you out. Please try again.'))
    pending.value = null
  }
}
</script>

<template>
  <!-- As tall as the screen below the header: only the middle scrolls, so the buttons are always in view. On a screen too
       low for that (a phone on its side) the page scrolls and the buttons stick to the bottom. -->
  <div
    v-if="consent && application"
    class="flex h-[calc(100dvh-var(--ui-header-height,4rem))] min-h-[30rem] flex-col items-center sm:justify-center sm:gap-6 sm:p-6 [@media(max-height:480px)]:py-0"
  >
    <!-- The site header has the logo on a phone. -->
    <div
      v-if="logo"
      class="hidden shrink-0 sm:[@media(min-height:800px)]:block"
    >
      <img
        v-if="typeof logo === 'string'"
        :src="logo"
        alt=""
        class="h-14 w-auto"
      >
      <template v-else>
        <img
          :src="logo.light"
          alt=""
          class="h-14 w-auto dark:hidden"
        >
        <img
          :src="logo.dark"
          alt=""
          class="hidden h-14 w-auto dark:block"
        >
      </template>
    </div>

    <div class="flex min-h-0 w-full flex-1 flex-col sm:max-w-md sm:flex-initial sm:rounded-lg sm:border sm:border-default">
      <!-- Who is asking, and who is signed in -->
      <div class="flex shrink-0 flex-col gap-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-6">
        <div class="flex min-w-0 items-center gap-3">
          <div class="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary/10 text-primary ring ring-default">
            <img
              v-if="iconIsImage"
              :src="application.icon!"
              alt=""
              class="size-full object-cover"
            >
            <UIcon
              v-else-if="application.icon"
              :name="application.icon"
              class="size-6"
            />
            <span
              v-else
              class="text-xl font-semibold"
              aria-hidden="true"
            >{{ initial }}</span>
          </div>
          <div class="min-w-0 flex-1">
            <h1 class="line-clamp-2 text-lg leading-tight font-semibold break-words text-highlighted">
              {{ t('authorize.title', 'Sign in to {name}', { name: application.name }) }}
            </h1>
            <ULink
              v-if="application.websiteUrl"
              :to="application.websiteUrl"
              external
              target="_blank"
              rel="noopener noreferrer"
              class="block truncate text-sm text-muted hover:text-default"
            >
              {{ domain }}
            </ULink>
          </div>
        </div>

        <div class="flex min-w-0 items-center gap-2.5">
          <UAvatar
            :src="consent.user.avatar || undefined"
            :alt="consent.user.name"
            size="sm"
            class="shrink-0"
          />
          <p class="min-w-0 flex-1 truncate text-sm text-muted">
            <span class="font-medium text-highlighted">{{ consent.user.name }}</span>
            · {{ consent.user.email }}
          </p>
          <UButton
            color="neutral"
            variant="link"
            size="sm"
            class="shrink-0 px-0"
            :label="t('authorize.notYou', 'Not you?')"
            :aria-label="t('authorize.switchAccount', 'Sign in with another account')"
            :loading="pending === 'switch'"
            :disabled="!!pending"
            @click="switchAccount"
          />
        </div>
      </div>

      <!-- What it may do -->
      <div
        class="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain border-t border-default px-4 pt-4 pb-8 transition-opacity duration-300 motion-reduce:transition-none sm:flex-initial sm:px-6"
        :class="leaving && 'opacity-50'"
        :inert="leaving"
        data-test="consent-details"
      >
        <!-- Nobody vetted a client that registered itself: say so, and where the sign-in goes -->
        <div
          v-if="dynamic"
          class="shrink-0 rounded-lg bg-warning/10 text-sm ring ring-warning/25 ring-inset"
        >
          <button
            type="button"
            class="flex w-full cursor-pointer items-start gap-3 rounded-lg p-3 text-left focus-visible:outline-2 focus-visible:outline-warning"
            :aria-expanded="showWarning"
            aria-controls="consent-warning"
            @click="showWarning = !showWarning"
          >
            <UIcon
              name="i-lucide-shield-alert"
              class="mt-0.5 size-4 shrink-0 text-warning"
            />
            <span class="min-w-0 flex-1">
              <span class="block font-medium text-highlighted">{{ t('authorize.unverifiedTitle', 'We have not checked this app') }}</span>
              <span class="block break-words text-muted">{{ t('authorize.unverifiedHost', 'It sends you to {host}', { host: dynamic.redirectHost }) }}</span>
            </span>
            <UIcon
              name="i-lucide-chevron-down"
              class="mt-0.5 size-4 shrink-0 text-muted transition-transform duration-200 motion-reduce:transition-none"
              :class="showWarning && 'rotate-180'"
            />
          </button>
          <UCollapsible
            id="consent-warning"
            v-model:open="showWarning"
          >
            <template #content>
              <div class="flex flex-col gap-2 pr-3 pb-3 pl-10 text-muted">
                <p>{{ t('authorize.unverifiedDescription', '{name} added itself to this site. Only continue if you are connecting it yourself, right now.', { name: application.name }) }}</p>
                <p v-if="dynamic.loopbackOnly">
                  {{ t('authorize.loopbackDescription', 'The sign-in goes to a program running on your own computer. Only allow it if you just started that program.') }}
                </p>
              </div>
            </template>
          </UCollapsible>
        </div>

        <section
          v-if="areas.length"
          class="flex shrink-0 flex-col gap-2"
          aria-labelledby="consent-areas"
        >
          <div>
            <h2
              id="consent-areas"
              class="text-sm font-medium break-words text-highlighted"
            >
              {{ t('authorize.wants', '{name} asks for access to:', { name: application.name }) }}
            </h2>
            <p
              v-if="dynamic"
              class="text-xs text-muted"
            >
              {{ t('authorize.chooseScopes', 'Untick anything you do not want to share.') }}
            </p>
          </div>

          <div class="overflow-hidden rounded-lg border border-default">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center gap-3 p-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              :class="fold.summary"
              :aria-expanded="showAreas"
              aria-controls="consent-area-list"
              data-test="consent-summary"
              @click="showAreas = !showAreas"
            >
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium break-words text-highlighted">{{ summary }}</span>
                <span class="block text-xs text-muted">{{ summaryCount }}</span>
              </span>
              <UIcon
                name="i-lucide-chevron-down"
                class="size-4 shrink-0 text-muted transition-transform duration-200 motion-reduce:transition-none"
                :class="showAreas && 'rotate-180'"
              />
            </button>
            <ul
              id="consent-area-list"
              class="divide-y divide-default"
              :class="showAreas ? 'border-t border-default motion-safe:animate-[fade-in_200ms_ease-out]' : fold.list"
              data-test="consent-areas"
            >
              <OAuthConsentArea
                v-for="area in areas"
                :key="area.key"
                :title="area.title"
                :items="area.items"
                :selectable="!!dynamic"
                :selected="selectedScopes"
                @toggle="toggleScopes"
              />
            </ul>
          </div>
        </section>
      </div>

      <!-- Decide. Every state shares one grid cell, so the area keeps its height when the buttons make way. -->
      <div class="sticky bottom-0 z-10 grid shrink-0 border-t border-default bg-default px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] *:col-start-1 *:row-start-1 *:transition-opacity *:duration-300 motion-reduce:*:transition-none sm:rounded-b-lg sm:px-6 sm:pb-6">
        <div
          class="pointer-events-none -mx-4 -mt-[calc(0.75rem+1px)] h-6 -translate-y-full self-start bg-linear-to-t from-(--ui-bg) to-transparent sm:-mx-6"
          aria-hidden="true"
        />
        <div
          class="flex flex-col gap-2"
          :class="leaving && 'invisible opacity-0'"
        >
          <p class="text-center text-xs text-pretty text-muted">
            {{ t('authorize.trust', 'Only allow {name} if you trust it.', { name: application.name }) }}
          </p>
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 [@media(max-height:640px)]:grid-cols-2">
            <UButton
              color="neutral"
              variant="outline"
              size="xl"
              block
              class="order-last min-h-11 sm:order-first [@media(max-height:640px)]:order-first"
              :label="t('authorize.deny', 'Deny')"
              :loading="pending === 'deny'"
              :disabled="!!pending"
              @click="decide(false)"
            />
            <UButton
              size="xl"
              block
              class="min-h-11"
              :label="t('authorize.allow', 'Allow')"
              :loading="pending === 'approve'"
              :disabled="!!pending"
              @click="decide(true)"
            />
          </div>
        </div>
        <div
          class="flex items-center justify-center gap-2 text-sm font-medium text-highlighted"
          :class="(!leaving || showReturn) && 'invisible opacity-0'"
          role="status"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-5 shrink-0 animate-spin text-primary"
          />
          <span class="min-w-0 break-words">{{ leaving ? t('authorize.leaving', 'Taking you back to {name}…', { name: application.name }) : '' }}</span>
        </div>
        <div
          v-if="appRedirectUrl"
          class="flex flex-col justify-center gap-2"
          :class="!showReturn && 'invisible opacity-0'"
        >
          <p class="text-center text-xs text-pretty text-muted">
            {{ t('authorize.returnHint', 'If the app did not open, tap the button below. You can close this window afterwards.') }}
          </p>
          <UButton
            :to="appRedirectUrl"
            external
            block
            size="xl"
            class="min-h-11"
            icon="i-lucide-external-link"
            :label="t('authorize.returnToApp', 'Return to the app')"
          />
        </div>
      </div>
    </div>
  </div>

  <AuthCard
    v-else
    :title="t('authorize.invalidTitle', 'This sign-in request cannot be completed')"
    :description="error?.statusMessage || t('authorize.invalidDescription', 'The request is invalid.')"
  />
</template>
