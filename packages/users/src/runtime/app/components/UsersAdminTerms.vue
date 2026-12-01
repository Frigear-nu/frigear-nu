<script setup lang="ts">
import { computed } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import { usersApi } from '../../utils/api'
import type { UserTermsAcceptanceDto } from '../../../types'
import { tableUi, useFormat, useLazyFetch, useModuleT } from '#imports'

defineOptions({ name: 'UsersAdminTerms' })

// The user's terms acceptances on the admin user page (Overview tab, `users:pii`, with `users.terms`): the latest in the
// header, every acceptance below, newest first. The hash is the SHA-256 of the file accepted (the proof of the text).
const props = defineProps<{ userId: number, currentVersion: string }>()

const t = useModuleT('users')
const format = useFormat()
const { data, status, error } = useLazyFetch<UserTermsAcceptanceDto[]>(() => usersApi.admin.terms(props.userId), {
  key: `users:admin:terms:${props.userId}`,
  default: () => [],
})
const loading = computed(() => status.value === 'pending' && !data.value?.length)

const latest = computed(() => data.value?.[0])
const summary = computed(() => {
  if (error.value) return t('admin.terms.loadFailed', 'The terms history could not be loaded.')
  if (!latest.value) return t('admin.terms.none', 'Has not accepted any terms.')
  const text = t('admin.terms.latest', 'Version {version}, accepted {date}.', { version: latest.value.version, date: format.dateTime(latest.value.acceptedAt) })
  return latest.value.version === props.currentVersion ? text : `${text} ${t('admin.terms.outdated', 'Not the current version ({version}).', { version: props.currentVersion })}`
})

const sourceLabel = (source: UserTermsAcceptanceDto['source']) => source === 'sign-up'
  ? t('admin.terms.sources.signUp', 'Sign-up')
  : source === 'oauth'
    ? t('admin.terms.sources.oauth', 'Another app (login)')
    : t('admin.terms.sources.prompt', 'Signed in')

const columns = computed<TableColumn<UserTermsAcceptanceDto>[]>(() => [
  { accessorKey: 'version', header: t('admin.terms.version', 'Version') },
  { accessorKey: 'acceptedAt', header: t('admin.terms.acceptedAt', 'Accepted'), cell: ({ row }) => format.dateTime(row.original.acceptedAt) },
  { accessorKey: 'source', header: t('admin.terms.source', 'Where'), cell: ({ row }) => sourceLabel(row.original.source) },
  { accessorKey: 'locale', header: t('admin.terms.locale', 'Language') },
  { accessorKey: 'contentHash', header: t('admin.terms.hash', 'Text hash'), cell: ({ row }) => row.original.contentHash.slice(0, 12) },
])
</script>

<template>
  <TableCard
    :title="t('admin.terms.title', 'Terms')"
    :description="summary"
    :loading="loading"
  >
    <UTable
      :data="data ?? []"
      :columns="columns"
      :ui="tableUi({ tr: '' })"
    >
      <template #empty>
        <UEmpty
          icon="i-lucide-scroll-text"
          variant="naked"
          :title="t('admin.terms.empty', 'No acceptances yet')"
          :description="t('admin.terms.emptyHint', 'The user is asked to accept the terms when they next sign in.')"
        />
      </template>
    </UTable>
  </TableCard>
</template>
