<script setup lang="ts">
import type { PageTabItem } from '@frigear-nu/ui/types'
import type { SmsPublicConfig } from '../../../types'
import { computed, useLocaleLink, useModuleT, useRuntimeConfig } from '#imports'

defineOptions({ name: 'SmsAdminHeading' })

/** The heading of the SMS settings: one title, the page's primary action (`#actions`), then the tabs of the area. */
defineSlots<{
  actions?: () => unknown
}>()

const t = useModuleT('sms')
const { localize } = useLocaleLink()
const pages = (useRuntimeConfig().public.sms as SmsPublicConfig | undefined)?.pages

// Exact matching: each tab is its own page, and the others sit under the providers' path.
const tabs = computed<PageTabItem[]>(() => [
  ...(pages?.admin ? [{ label: t('tabs.providers', 'Providers'), icon: 'i-lucide-plug', to: localize(pages.admin), exact: true }] : []),
  ...(pages?.numbers ? [{ label: t('tabs.numbers', 'Numbers'), icon: 'i-lucide-hash', to: localize(pages.numbers), exact: true }] : []),
  ...(pages?.phones ? [{ label: t('tabs.phones', 'Phones'), icon: 'i-lucide-smartphone', to: localize(pages.phones), exact: true }] : []),
  ...(pages?.messages ? [{ label: t('tabs.messages', 'Messages'), icon: 'i-lucide-messages-square', to: localize(pages.messages), exact: true }] : []),
])
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading
      :title="t('heading.title', 'SMS')"
      :description="t('heading.description', 'Providers, numbers and phones that send and receive text messages.')"
    >
      <template
        v-if="$slots.actions"
        #actions
      >
        <slot name="actions" />
      </template>
    </PageHeading>
    <PageTabs
      v-if="tabs.length > 1"
      :items="tabs"
    />
  </div>
</template>
