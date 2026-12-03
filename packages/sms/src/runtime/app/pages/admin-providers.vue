<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { SmsProviderDto, SmsPublicConfig } from '../../../types'
import { useSmsProviders, useSmsProviderTypes } from '../composables/useSmsAdmin'
import { useSmsTranslate } from '../composables/useSmsTranslate'
import SmsAdminHeading from '../components/SmsAdminHeading.vue'
import { computed, errorMessage, tableUi, useModuleT, useRuntimeConfig, useSmsProviderActions } from '#imports'

defineOptions({ name: 'SmsAdminProvidersPage' })

const t = useModuleT('sms')
const tr = useSmsTranslate()
const database = (useRuntimeConfig().public.sms as SmsPublicConfig | undefined)?.database ?? false
const [{ items, loading, forbidden, error, data, refresh }, { items: types }] = await Promise.all([useSmsProviders(), useSmsProviderTypes()])
const actions = useSmsProviderActions()
const failed = computed(() => !!error.value && !forbidden.value && !data.value?.length)

const typeLabel = (type: string) => {
  const info = types.value.find(item => item.type === type)
  return info ? tr(info.label) : type
}
const typeIcon = (type: string) => types.value.find(item => item.type === type)?.icon ?? 'i-lucide-message-square'

const statusOf = (provider: SmsProviderDto) => !provider.configured ? 'incomplete' : provider.enabled ? 'active' : 'inactive'
const statusLabel = (status: string) => ({
  incomplete: t('providers.status.incomplete', 'Not configured'),
  active: t('providers.status.active', 'On'),
  inactive: t('providers.status.inactive', 'Off'),
}[status] ?? status)

const columns = computed<TableColumn<SmsProviderDto>[]>(() => [
  { accessorKey: 'name', header: t('providers.provider', 'Provider') },
  { id: 'status', header: t('providers.statusHeader', 'Status') },
  { accessorKey: 'priority', header: t('providers.priority', 'Priority') },
  { id: 'actions', header: '', meta: { class: { th: 'w-0', td: 'w-0' } } },
])
</script>

<template>
  <div class="flex flex-col gap-4">
    <SmsAdminHeading>
      <template
        v-if="database && !forbidden"
        #actions
      >
        <TooltipButton
          :kbds="['meta', 'enter']"
          shortcut-level="page"
          icon="i-lucide-plus"
          :label="t('providers.new', 'Add provider')"
          :tooltip="t('providers.newHint', 'Connect a service such as Twilio to send and receive texts')"
          @click="actions.create()"
        />
      </template>
    </SmsAdminHeading>

    <UEmpty
      v-if="forbidden"
      icon="i-lucide-lock"
      :title="t('admin.forbiddenTitle', 'You are not allowed to see the SMS settings')"
      :description="t('admin.forbiddenDescription', 'Ask an administrator for access.')"
    />
    <UEmpty
      v-else-if="failed"
      icon="i-lucide-circle-alert"
      :title="t('providers.loadFailed', 'The providers could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="[{ label: t('admin.tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />
    <template v-else>
      <UAlert
        v-if="!database"
        color="neutral"
        variant="subtle"
        icon="i-lucide-database-zap"
        :title="t('providers.noDatabaseTitle', 'Providers come from nuxt.config')"
        :description="t('providers.noDatabaseDescription', 'Without a database, SMS uses the providers of sms.providers only: no phones, no message log.')"
      />
      <TableCard :loading="loading">
        <UTable
          :data="items"
          :columns="columns"
          :ui="tableUi()"
          @select="(_event, row) => actions.edit(row.original)"
        >
          <template #name-cell="{ row }">
            <TableIdentity
              :title="row.original.name"
              :description="typeLabel(row.original.type)"
              :avatar="{ icon: typeIcon(row.original.type) }"
            >
              <template #badges>
                <UBadge
                  v-if="row.original.source === 'config' && row.original.type !== 'device'"
                  color="neutral"
                  variant="outline"
                  size="sm"
                  icon="i-lucide-file-cog"
                  :label="t('providers.managed', 'nuxt.config')"
                />
              </template>
            </TableIdentity>
          </template>
          <template #status-cell="{ row }">
            <StatusBadge
              :status="statusOf(row.original)"
              :label="statusLabel(statusOf(row.original))"
              :colors="{ incomplete: 'warning' }"
            />
          </template>
          <template #actions-cell="{ row }">
            <RowMenu
              :items="actions.menu(row.original)"
              :subject="row.original.name"
            />
          </template>
          <template #empty>
            <UEmpty
              variant="naked"
              icon="i-lucide-plug"
              :title="t('providers.emptyTitle', 'No SMS providers yet')"
              :description="database ? t('providers.emptyDescription', 'Add a provider such as Twilio, or pair a phone on the Phones tab.') : t('providers.emptyConfigDescription', 'Set a provider in sms.providers, e.g. Twilio with NUXT_SMS_PROVIDERS_TWILIO_* variables.')"
              :actions="database ? [{ label: t('providers.new', 'Add provider'), icon: 'i-lucide-plus', onClick: () => actions.create() }] : []"
            />
          </template>
        </UTable>
      </TableCard>
    </template>
  </div>
</template>
