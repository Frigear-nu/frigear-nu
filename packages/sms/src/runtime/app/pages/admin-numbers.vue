<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { SmsNumberDto } from '../../../types'
import { useSmsDevices, useSmsNumbers, useSmsProviders } from '../composables/useSmsAdmin'
import SmsAdminHeading from '../components/SmsAdminHeading.vue'
import { computed, errorMessage, tableUi, useModuleT, useSmsNumberActions } from '#imports'

defineOptions({ name: 'SmsAdminNumbersPage' })

const t = useModuleT('sms')
const [{ items, loading, forbidden, error, data, refresh }, { items: providers }, { items: devices }] = await Promise.all([useSmsNumbers(), useSmsProviders(), useSmsDevices()])
const actions = useSmsNumberActions()
const failed = computed(() => !!error.value && !forbidden.value && !data.value?.length)

const sourceOf = (number: SmsNumberDto) => number.deviceId
  ? devices.value.find(device => device.id === number.deviceId)?.name ?? t('numbers.phone', 'Phone')
  : providers.value.find(provider => provider.id === number.providerId)?.name ?? number.providerId

const columns = computed<TableColumn<SmsNumberDto>[]>(() => [
  { accessorKey: 'number', header: t('numbers.number', 'Number') },
  { id: 'source', header: t('numbers.source', 'Provider or phone') },
  { id: 'does', header: t('numbers.does', 'Does') },
  { id: 'status', header: t('numbers.statusHeader', 'Status') },
  { id: 'actions', header: '', meta: { class: { th: 'w-0', td: 'w-0' } } },
])
</script>

<template>
  <div class="flex flex-col gap-4">
    <SmsAdminHeading>
      <template
        v-if="!forbidden"
        #actions
      >
        <TooltipButton
          :kbds="['meta', 'enter']"
          shortcut-level="page"
          icon="i-lucide-plus"
          :label="t('numbers.new', 'Add number')"
          :tooltip="t('numbers.newHint', 'Add a number of a provider to send from and receive on')"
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
      :title="t('numbers.loadFailed', 'The numbers could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="[{ label: t('admin.tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />
    <TableCard
      v-else
      :loading="loading"
    >
      <UTable
        :data="items"
        :columns="columns"
        :ui="tableUi()"
        @select="(_event, row) => actions.edit(row.original)"
      >
        <template #number-cell="{ row }">
          <TableIdentity
            :title="row.original.number ?? t('numbers.unknownNumber', 'Number not known yet')"
            :description="row.original.label ?? undefined"
            :avatar="{ icon: row.original.deviceId ? 'i-lucide-smartphone' : 'i-lucide-hash' }"
          >
            <template #badges>
              <UBadge
                v-if="row.original.isDefault"
                color="primary"
                variant="subtle"
                size="sm"
                :label="t('numbers.default', 'Default')"
              />
              <UBadge
                v-if="row.original.source === 'config'"
                color="neutral"
                variant="outline"
                size="sm"
                icon="i-lucide-file-cog"
                :label="t('providers.managed', 'nuxt.config')"
              />
            </template>
          </TableIdentity>
        </template>
        <template #source-cell="{ row }">
          <span class="text-sm">{{ sourceOf(row.original) }}</span>
          <span
            v-if="row.original.operationId"
            class="block text-xs text-muted"
          >{{ row.original.operationId }}</span>
        </template>
        <template #does-cell="{ row }">
          <div class="flex flex-wrap gap-1">
            <UBadge
              v-if="row.original.canSend"
              color="neutral"
              variant="subtle"
              size="sm"
              icon="i-lucide-send"
              :label="t('numbers.sends', 'Sends')"
            />
            <UBadge
              v-if="row.original.canReceive"
              color="neutral"
              variant="subtle"
              size="sm"
              icon="i-lucide-inbox"
              :label="t('numbers.receives', 'Receives')"
            />
          </div>
        </template>
        <template #status-cell="{ row }">
          <StatusBadge
            :status="row.original.enabled ? 'active' : 'inactive'"
            :label="row.original.enabled ? t('numbers.on', 'On') : t('numbers.off', 'Off')"
          />
        </template>
        <template #actions-cell="{ row }">
          <RowMenu
            :items="actions.menu(row.original)"
            :subject="row.original.number ?? row.original.id"
          />
        </template>
        <template #empty>
          <UEmpty
            variant="naked"
            icon="i-lucide-hash"
            :title="t('numbers.emptyTitle', 'No numbers yet')"
            :description="t('numbers.emptyDescription', 'Add a number of a provider; a paired phone reports its SIM lines here by itself.')"
            :actions="[{ label: t('numbers.new', 'Add number'), icon: 'i-lucide-plus', onClick: () => actions.create() }]"
          />
        </template>
      </UTable>
    </TableCard>
  </div>
</template>
