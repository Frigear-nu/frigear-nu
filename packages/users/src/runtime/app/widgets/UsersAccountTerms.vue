<script setup lang="ts">
import { computed } from 'vue'
import { usersApi } from '../../utils/api'
import type { UserTermsStatusDto } from '../../../types'
import { useFormat, useLazyFetch, useLocaleLink, useModuleT } from '#imports'

defineOptions({ name: 'UsersAccountTerms' })

// The terms the signed-in user accepted, on their profile page (`account.profile`, with `users.terms`).
// `user` is the area's context; the status comes from the terms route.
defineProps<{ user?: unknown }>()
const t = useModuleT('users')
const format = useFormat()
const { localize } = useLocaleLink()
const { data, status, error } = useLazyFetch<UserTermsStatusDto>(usersApi.me.terms, { key: 'users:me:terms' })
const loading = computed(() => status.value === 'pending' && !data.value)

const summary = computed(() => {
  const accepted = data.value?.accepted
  if (!accepted) return t('terms.account.none', 'You have not accepted the terms yet.')
  return t('terms.account.accepted', 'You accepted version {version} on {date}.', { version: accepted.version, date: format.dateTime(accepted.acceptedAt) })
})
</script>

<template>
  <SectionCard
    :title="t('terms.account.title', 'Terms')"
    :description="t('terms.account.description', 'The terms you accepted for using this site.')"
    :loading="loading"
  >
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="t('terms.account.loadFailed', 'Your terms could not be loaded.')"
    />
    <div
      v-else-if="data"
      class="flex flex-col gap-2 text-sm"
      data-users-account-terms
    >
      <p class="text-highlighted">
        {{ summary }}
      </p>
      <p
        v-if="data.accepted && !data.upToDate"
        class="text-muted"
      >
        {{ t('terms.account.outdated', 'The terms have changed since (version {version}).', { version: data.current.version }) }}
      </p>
    </div>
    <template #footer>
      <div class="flex justify-end">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-scroll-text"
          :to="localize(data?.current.url ?? '')"
          target="_blank"
          :disabled="!data"
          :label="t('terms.account.read', 'Read the terms')"
        />
      </div>
    </template>
  </SectionCard>
</template>
