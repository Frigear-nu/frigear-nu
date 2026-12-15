<script setup lang="ts">
import type { AssemblyApplicationKind } from '#shared/assembly/applications'

const props = defineProps<{ kind: AssemblyApplicationKind }>()
const t = useModuleT('assembly')
const route = useRoute()
const format = useFormat()
const { localize } = useLocaleLink()
const { login: loginPath } = useAuthPages()
const year = computed(() => String(route.params.year))
const title = computed(() => props.kind === 'applications'
  ? t('fundingTitle', 'Funding applications for {year}', { year: year.value })
  : t('candidatesTitle', 'Board candidates for {year}', { year: year.value }))
const locale = computed(() => format.locale.value.startsWith('da') ? 'da' : 'en')
const login = computed(() => localize(`${loginPath}?redirect=${encodeURIComponent(route.fullPath)}`))

const cacheControl = useResponseHeader('cache-control')
cacheControl.value = 'private, no-store'
useSeoMeta({ title, robots: 'noindex, nofollow' })

const { data, error, status, refresh } = await useFetch(() => `/api/assembly/${props.kind}/${year.value}` as const, {
  query: { locale },
  cache: 'no-store',
})
const denied = computed(() => error.value?.statusCode === 403)
const signedOut = computed(() => error.value?.statusCode === 401)
</script>

<template>
  <UContainer>
    <UPage>
      <UPageHeader :title="title" />
      <UPageBody>
        <USkeleton
          v-if="status === 'pending'"
          class="h-36 w-full"
        />
        <UEmpty
          v-else-if="signedOut"
          icon="i-lucide-lock"
          :title="t('signInTitle', 'Sign in to see applications')"
          :description="t('membershipRequired', 'These applications are available to active Frigear members.')"
          :actions="[{ label: t('signIn', 'Sign in'), to: login }]"
        />
        <UEmpty
          v-else-if="denied"
          icon="i-lucide-lock"
          :title="t('membersOnly', 'Members only')"
          :description="t('membershipRequired', 'These applications are available to active Frigear members.')"
          :actions="[{ label: t('membership', 'See membership options'), to: localize('/membership') }]"
        />
        <UEmpty
          v-else-if="error"
          icon="i-lucide-circle-alert"
          :title="t('loadError', 'Applications could not be loaded')"
          :actions="[{ label: t('retry', 'Try again'), onClick: () => refresh() }]"
        />
        <UEmpty
          v-else-if="!data?.items.length"
          icon="i-lucide-inbox"
          :title="kind === 'applications' ? t('emptyFunding', 'No funding applications have been published') : t('emptyCandidates', 'No candidates have been published')"
          :actions="[{ label: t('back', 'General assembly'), to: localize('/general-assembly') }]"
        />
        <UPageGrid v-else>
          <template v-if="data.kind === 'applications'">
            <UCard
              v-for="item in data.items"
              :key="item.id"
            >
              <template #header>
                <h2 class="text-xl font-semibold">
                  {{ item.name }}
                </h2>
                <p
                  v-if="item.project"
                  class="mt-1 text-muted"
                >
                  {{ item.project }}
                </p>
              </template>
              <dl class="flex flex-col gap-2">
                <div
                  v-if="item.cvr"
                  class="flex flex-wrap gap-x-2"
                >
                  <dt class="text-muted">
                    {{ t('cvr', 'CVR') }}
                  </dt>
                  <dd>{{ item.cvr }}</dd>
                </div>
                <div
                  v-if="item.requestedAmount !== null"
                  class="flex flex-wrap gap-x-2"
                >
                  <dt class="text-muted">
                    {{ t('requestedAmount', 'Amount requested') }}
                  </dt>
                  <dd>{{ format.money(item.requestedAmount, 'DKK') }}</dd>
                </div>
                <div
                  v-if="item.startDate || item.endDate"
                  class="flex flex-wrap gap-x-2"
                >
                  <dt class="text-muted">
                    {{ t('projectDates', 'Project dates') }}
                  </dt>
                  <dd>{{ format.dateRange(item.startDate, item.endDate) }}</dd>
                </div>
              </dl>
              <ul
                v-if="item.links.length"
                class="mt-4 flex flex-wrap gap-2"
              >
                <li
                  v-for="link in item.links"
                  :key="link.url"
                >
                  <UButton
                    :to="link.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    size="sm"
                    variant="outline"
                    color="neutral"
                  >
                    {{ link.label }}
                  </UButton>
                </li>
              </ul>
              <ul
                v-if="item.media.length"
                class="mt-4 grid grid-cols-2 gap-3"
              >
                <li
                  v-for="media in item.media"
                  :key="media.src"
                  class="flex items-center"
                >
                  <img
                    v-if="media.type === 'image'"
                    :src="media.src"
                    :alt="t('applicationImage', 'Image submitted by {name}', { name: item.name })"
                    class="max-h-36 w-full rounded-md object-contain"
                    loading="lazy"
                  >
                  <UButton
                    v-else
                    :to="media.src"
                    external
                    size="sm"
                    variant="outline"
                    color="neutral"
                    icon="i-lucide-download"
                  >
                    {{ t('downloadLogo', 'Download logo (PDF)') }}
                  </UButton>
                </li>
              </ul>
            </UCard>
          </template>
          <UCard
            v-for="item in data.kind === 'applicants' ? data.items : []"
            :key="item.id"
          >
            <template #header>
              <div class="flex items-center gap-3">
                <UAvatar
                  :src="item.avatar ?? undefined"
                  :alt="item.name"
                  size="lg"
                  referrerpolicy="no-referrer"
                />
                <h2 class="text-xl font-semibold">
                  {{ item.name }}
                </h2>
              </div>
            </template>
            <p
              v-if="item.background"
              class="wrap-break-word whitespace-pre-wrap"
            >
              {{ item.background }}
            </p>
          </UCard>
        </UPageGrid>
      </UPageBody>
    </UPage>
  </UContainer>
</template>
