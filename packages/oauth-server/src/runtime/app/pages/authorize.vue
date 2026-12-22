<script setup lang="ts">
import type { ConsentDto, OAuthScopeDefinition } from '../../../types'
import { isNativeRedirectUri, websiteDomain } from '../../utils'
import { oauthServerApi, oidc } from '../../utils/api'
import { type ConsentArea, consentAreaIcon, groupConsentAreas, humanizeResource } from '../../utils/consent-areas'
import OAuthConsentArea from '../components/OAuthConsentArea.vue'
import { authApi } from '@frigear-nu/auth/api'
import { $fetch, computed, navigateTo, onBeforeUnmount, onMounted, ref, useAuthPages, useErrorToast, useFetch, useLocaleLink, useModuleT, useNuxtApp, useRoute } from '#imports'

defineOptions({ name: 'OAuthAuthorizePage' })

const t = useModuleT('oauthServer')
const route = useRoute()
// In this page's language, like the sign-in redirect of `/oauth/authorize`.
const signInPath = useLocaleLink().localize(useAuthPages().login)
const showError = useErrorToast()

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
  return groupConsentAreas(scopes).map(area => ({ key: area.key, title: areaTitle(area), icon: consentAreaIcon(area), items: area.scopes.map(toItem) }))
})

// A client that registered itself (CIMD, DCR): nobody vetted it, so every scope is a choice the user can untick.
const selectedScopes = ref<string[]>([...(consent?.scope ?? [])])
function toggleScopes(names: string[], on: boolean) {
  const others = selectedScopes.value.filter(name => !names.includes(name))
  selectedScopes.value = on ? [...others, ...names] : others
}

// As many areas as the screen has room for are shown, the rest behind "Show all". CSS decides, so the server renders the
// right rows and turning the phone keeps them right. A client nobody vetted has a warning above the areas: less room.
const ALWAYS_SHOWN = 3
const ROOM_FOR_ROW = dynamic
  ? [
      { row: 'hidden [@media(min-height:700px)]:block', rest: '[@media(min-height:700px)]:hidden' },
      { row: 'hidden [@media(min-height:745px)]:block', rest: '[@media(min-height:745px)]:hidden' },
      { row: 'hidden [@media(min-height:790px)]:block', rest: '[@media(min-height:790px)]:hidden' },
      { row: 'hidden [@media(min-height:835px)]:block', rest: '[@media(min-height:835px)]:hidden' },
      { row: 'hidden [@media(min-height:880px)]:block', rest: '[@media(min-height:880px)]:hidden' },
    ]
  : [
      { row: 'hidden [@media(min-height:645px)]:block', rest: '[@media(min-height:645px)]:hidden' },
      { row: 'hidden [@media(min-height:690px)]:block', rest: '[@media(min-height:690px)]:hidden' },
      { row: 'hidden [@media(min-height:735px)]:block', rest: '[@media(min-height:735px)]:hidden' },
      { row: 'hidden [@media(min-height:780px)]:block', rest: '[@media(min-height:780px)]:hidden' },
      { row: 'hidden [@media(min-height:825px)]:block', rest: '[@media(min-height:825px)]:hidden' },
    ]
const showAll = ref(false)
// The last area takes the place of the "Show all" row, so it needs no more room than the one before it.
const roomFor = (row: number) => ROOM_FOR_ROW[Math.min(row, areas.value.length - 1) - ALWAYS_SHOWN - 1]
function rowClass(index: number) {
  const row = index + 1
  if (showAll.value || Math.min(row, areas.value.length - 1) <= ALWAYS_SHOWN) return undefined
  return roomFor(row)?.row ?? 'hidden'
}
const canFold = computed(() => areas.value.length > ALWAYS_SHOWN + 1)
const showAllClass = computed(() => roomFor(areas.value.length)?.rest)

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
    class="flex h-[calc(100dvh-var(--ui-header-height,4rem))] min-h-[30rem] flex-col items-center sm:justify-center sm:px-6 sm:py-2 [@media(max-height:480px)]:py-0"
  >
    <div class="flex min-h-0 w-full flex-1 flex-col sm:max-w-md sm:flex-initial sm:rounded-2xl sm:border sm:border-default sm:shadow-lg">
      <!-- Who is asking, and who is signed in. On a low screen the icon moves next to the title. -->
      <div class="flex shrink-0 flex-col items-center gap-3 px-4 pt-6 pb-2 sm:px-6 [@media(max-height:620px)]:pt-4">
        <div class="flex max-w-full min-w-0 flex-col items-center gap-3 text-center [@media(max-height:620px)]:flex-row [@media(max-height:620px)]:text-left">
          <div class="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-primary/10 text-primary ring ring-primary/20 ring-inset [@media(max-height:620px)]:size-11 [@media(max-height:620px)]:rounded-xl">
            <img
              v-if="iconIsImage"
              :src="application.icon!"
              alt=""
              class="size-full object-cover"
            >
            <UIcon
              v-else-if="application.icon"
              :name="application.icon"
              class="size-8 [@media(max-height:620px)]:size-6"
            />
            <span
              v-else
              class="text-2xl font-semibold [@media(max-height:620px)]:text-xl"
              aria-hidden="true"
            >{{ initial }}</span>
          </div>
          <div class="max-w-full min-w-0">
            <h1 class="line-clamp-2 text-xl leading-tight font-semibold text-balance break-words text-highlighted [@media(max-height:620px)]:text-lg">
              {{ t('authorize.title', 'Sign in to {name}', { name: application.name }) }}
            </h1>
            <ULink
              v-if="application.websiteUrl"
              :to="application.websiteUrl"
              external
              target="_blank"
              rel="noopener noreferrer"
              class="mt-0.5 block truncate text-sm text-muted hover:text-default"
            >
              {{ domain }}
            </ULink>
          </div>
        </div>

        <div class="flex max-w-full min-w-0 items-center gap-2 rounded-full bg-elevated/60 py-1 pr-3 pl-1">
          <UAvatar
            :src="consent.user.avatar || undefined"
            :alt="consent.user.name"
            size="xs"
            class="shrink-0"
          />
          <p class="min-w-0 truncate text-sm text-default">
            <span class="sr-only">{{ consent.user.name }}</span>
            {{ consent.user.email }}
          </p>
          <UButton
            color="primary"
            variant="link"
            size="sm"
            class="shrink-0 p-0"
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
        class="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain [scrollbar-width:thin] px-4 pt-2 pb-4 transition-opacity duration-300 motion-reduce:transition-none sm:flex-initial sm:px-6"
        :class="leaving && 'opacity-50'"
        :inert="leaving"
        data-test="consent-details"
      >
        <!-- Nobody vetted a client that registered itself: say so, and where the sign-in goes -->
        <div
          v-if="dynamic"
          class="shrink-0 rounded-xl bg-warning/10 text-sm"
        >
          <button
            type="button"
            class="flex w-full cursor-pointer items-start gap-3 rounded-xl px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-warning"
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
              <div class="flex flex-col gap-2 pr-4 pb-3 pl-11 text-muted">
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
          <div class="px-1">
            <h2
              id="consent-areas"
              class="text-sm break-words text-muted"
            >
              {{ t('authorize.wants', '{name} asks for access to:', { name: application.name }) }}
            </h2>
            <p
              v-if="dynamic"
              class="text-xs text-dimmed"
            >
              {{ t('authorize.chooseScopes', 'Untick anything you do not want to share.') }}
            </p>
          </div>

          <div class="overflow-hidden rounded-xl bg-elevated/50">
            <ul
              id="consent-area-list"
              class="divide-y divide-default/60"
              data-test="consent-areas"
            >
              <OAuthConsentArea
                v-for="(area, index) in areas"
                :key="area.key"
                :class="[rowClass(index), showAll && 'motion-safe:animate-[fade-in_200ms_ease-out]']"
                :title="area.title"
                :icon="area.icon"
                :items="area.items"
                :selectable="!!dynamic"
                :selected="selectedScopes"
                :default-open="areas.length === 1"
                @toggle="toggleScopes"
              />
            </ul>
            <button
              v-if="canFold"
              type="button"
              class="flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 border-t border-default/60 px-4 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              :class="showAllClass"
              :aria-expanded="showAll"
              aria-controls="consent-area-list"
              data-test="consent-show-all"
              @click="showAll = !showAll"
            >
              {{ showAll ? t('authorize.showFewer', 'Show fewer') : t('authorize.showAll', 'Show all {count}', { count: areas.length }) }}
              <UIcon
                name="i-lucide-chevron-down"
                class="size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none"
                :class="showAll && 'rotate-180'"
              />
            </button>
          </div>
        </section>
      </div>

      <!-- Decide. Every state shares one grid cell, so the area keeps its height when the buttons make way. -->
      <div class="sticky bottom-0 z-10 grid shrink-0 bg-default px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] *:col-start-1 *:row-start-1 *:transition-opacity *:duration-300 motion-reduce:*:transition-none sm:rounded-b-2xl sm:px-6">
        <div
          class="pointer-events-none -mx-4 -mt-2 h-6 -translate-y-full self-start bg-linear-to-t from-(--ui-bg) to-transparent sm:-mx-6"
          aria-hidden="true"
        />
        <div
          class="flex flex-col gap-3"
          :class="leaving && 'invisible opacity-0'"
        >
          <p
            v-if="!dynamic"
            class="text-center text-xs text-pretty text-muted"
          >
            {{ t('authorize.trust', 'Only allow {name} if you trust it.', { name: application.name }) }}
          </p>
          <div class="grid grid-cols-2 gap-3">
            <UButton
              color="neutral"
              variant="soft"
              size="xl"
              block
              class="min-h-12 rounded-xl"
              :label="t('authorize.deny', 'Deny')"
              :loading="pending === 'deny'"
              :disabled="!!pending"
              @click="decide(false)"
            />
            <UButton
              size="xl"
              block
              class="min-h-12 rounded-xl"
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
          class="flex flex-col justify-end gap-3"
          :class="!showReturn && 'invisible opacity-0'"
        >
          <p
            v-if="!dynamic"
            class="truncate text-center text-xs text-muted"
          >
            {{ t('authorize.returnHint', 'Did the app not open? Tap the button.') }}
          </p>
          <UButton
            :to="appRedirectUrl"
            external
            block
            size="xl"
            class="min-h-12 rounded-xl"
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
