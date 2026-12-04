<script setup lang="ts">
import { computed, surfaceClass, useDashboardItem, useModuleT, useMyApplications, watchEffect } from '#imports'
import type { UserApplicationDto } from '../../../types'

defineOptions({ name: 'OAuthAppsWidget' })

// "Your apps" (`oauth-server.apps`): the applications the user may sign in to, as rows of a list opening each in a new
// tab. Rows in two columns once the item is wide, so one app never leaves half the card empty. The
// frame shows the skeleton and the error (with a retry); with no applications the item leaves the dashboard (`empty`).
const t = useModuleT('oauthServer')
const item = useDashboardItem()
const { applications, loading, error, refresh } = useMyApplications()

const sources = {
  loading: () => loading.value,
  error: () => applications.value.length ? null : error.value,
  empty: () => !loading.value && !error.value && !applications.value.length,
}
// `bind` lets the server render the item's final state; an older `@frigear-nu/dashboard` has only the refs (and the
// oldest no `empty`: it shows the title over nothing).
if (item.bind) item.bind(sources)
else watchEffect(() => {
  item.loading.value = sources.loading()
  item.error.value = sources.error()
  if (item.empty) item.empty.value = sources.empty()
})
item.onRefresh(refresh)

const host = (url: string | null) => {
  if (!url) return undefined
  try {
    return new URL(url).host
  }
  catch {
    return undefined
  }
}

const cards = computed(() => applications.value.map((application: UserApplicationDto) => ({
  id: application.id,
  title: application.name,
  description: application.description || host(application.websiteUrl) || host(application.loginUrl),
  icon: application.icon || 'i-lucide-globe',
  to: application.loginUrl,
})))
</script>

<template>
  <div
    v-if="cards.length"
    :class="[surfaceClass, '@container h-full']"
    data-oauth-apps
  >
    <ul class="grid grid-cols-1 gap-x-6 px-4 text-sm @2xl:grid-cols-2 [&>li]:border-default [&>li]:border-b [&>li:last-child]:border-b-0 @2xl:[&>li:nth-last-child(2):nth-child(odd)]:border-b-0">
      <li
        v-for="card in cards"
        :key="card.id"
      >
        <a
          :href="card.to ?? undefined"
          target="_blank"
          rel="noopener noreferrer"
          class="group focus-visible:outline-primary -mx-2 flex items-center gap-3 rounded-md px-2 py-2.5 focus-visible:outline-2"
          :aria-label="t('applications.openApplication', 'Open {name}', { name: card.title })"
        >
          <span
            class="bg-primary/10 ring-primary/25 text-primary flex size-9 shrink-0 items-center justify-center rounded-lg ring ring-inset"
            aria-hidden="true"
          >
            <UIcon
              :name="card.icon"
              class="size-4"
            />
          </span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="text-highlighted group-hover:text-primary truncate font-medium transition-colors">{{ card.title }}</span>
            <span
              v-if="card.description"
              class="text-muted truncate text-xs"
            >{{ card.description }}</span>
          </span>
          <UIcon
            name="i-lucide-arrow-up-right"
            class="text-dimmed group-hover:text-default size-4 shrink-0 transition-colors"
          />
        </a>
      </li>
    </ul>
  </div>
</template>
