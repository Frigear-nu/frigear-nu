<script setup lang="ts">
import type { DropdownMenuItem, TableColumn } from '@nuxt/ui'
import type { CampaignDto, CampaignOwnerCampaignsDto, CampaignOwnerPreset } from '../../../types'
import { campaignsApi } from '../../utils/api'
import { CAMPAIGN_STATUS_COLORS, campaignTotals } from '../utils/admin-campaign'
import { computed, emptyCell, errorMessage, h, navigateTo, numericColumn, resolveComponent, tableUi, useAttrs, useCampaignActions, useCampaignOwners, useCampaignsAccess, useCampaignsLinks, useCampaignsTranslate, useFetch, useFormat, useModuleT } from '#imports'

defineOptions({ name: 'CampaignsOwnerMessagesTab', inheritAttrs: false })

// The "Messages" tab campaigns adds to an owner's staff page (`tabArea` of its `campaigns:owners` definition, such as
// `admin.events`). The page passes its record under `contextKey` (`event`); its `id` is the owner's. It lists the
// owner's messages in three groups: upcoming (drafts, dated and relative ones), automatic (on a happening) and sent, and
// adds them, blank or from the owner's presets.
const props = defineProps<{ ownerType: string, contextKey: string }>()

const t = useModuleT('campaigns')
const tr = useCampaignsTranslate()
const format = useFormat()
const links = useCampaignsLinks()
const attrs = useAttrs()
const owners = useCampaignOwners()
await useCampaignsAccess()
const actions = useCampaignActions()

const definition = computed(() => owners.definition(props.ownerType))
const ownerId = computed(() => {
  const record = attrs[props.contextKey] as { id?: string | number } | undefined
  return record?.id === undefined || record.id === null ? '' : String(record.id)
})

const { data, status, error, refresh } = await useFetch<CampaignOwnerCampaignsDto>(() => campaignsApi.admin.ownerCampaigns(props.ownerType, ownerId.value), {
  key: `campaigns:owner:${props.ownerType}:${ownerId.value}`,
  immediate: !!ownerId.value,
})
const loading = computed(() => status.value === 'pending' && !data.value)
const campaigns = computed(() => data.value?.campaigns ?? [])
const upcoming = computed(() => campaigns.value.filter(campaign => ['draft', 'scheduled', 'held'].includes(campaign.status)))
const automatic = computed(() => campaigns.value.filter(campaign => ['active', 'paused'].includes(campaign.status)))
const sent = computed(() => campaigns.value.filter(campaign => ['sending', 'sent', 'cancelled'].includes(campaign.status)))
const held = computed(() => campaigns.value.filter(campaign => campaign.status === 'held'))

const target = computed(() => ({ type: props.ownerType, id: ownerId.value }))
async function add(preset?: CampaignOwnerPreset) {
  if (await actions.create('people', { owner: target.value, preset })) await refresh()
}
const presetItems = computed<DropdownMenuItem[][]>(() => [
  [{ label: t('owner.blank', 'Blank message'), icon: 'i-lucide-file', onSelect: () => add() }],
  (definition.value?.presets ?? []).map(preset => ({ label: tr(preset.label), icon: 'i-lucide-sparkles', onSelect: () => add(preset) })),
].filter(group => group.length))

const statusLabel = (value: string) => t(`campaign.statuses.${value}`, {
  draft: 'Draft',
  scheduled: 'Scheduled',
  held: 'Held',
  active: 'On',
  paused: 'Paused',
  sending: 'Sending',
  sent: 'Sent',
  cancelled: 'Cancelled',
}[value] ?? value)
const channelLabel = (channel: string) => t(`campaign.channels.${channel}`, { email: 'Email', sms: 'SMS', push: 'Push' }[channel] ?? channel)

/** When it goes, went, or what it waits for. */
function whenOf(campaign: CampaignDto): string | null {
  if (campaign.status === 'held') return campaign.scheduledAt ? t('owner.wasDue', 'Was due {date}', { date: format.dateTime(campaign.scheduledAt) }) : t('owner.noDate', 'No date yet')
  const at = campaign.finishedAt ?? campaign.startedAt ?? campaign.scheduledAt
  return at ? format.dateTime(at) : null
}

const TableIdentity = resolveComponent('TableIdentity')
const StatusBadge = resolveComponent('StatusBadge')
const RowMenu = resolveComponent('RowMenu')
const UBadge = resolveComponent('UBadge')

const columns = computed<TableColumn<CampaignDto>[]>(() => [
  {
    id: 'name',
    header: t('campaign.fields.name', 'Name'),
    cell: ({ row }) => h(TableIdentity, { title: row.original.name, description: owners.triggerLabel(row.original.trigger, props.ownerType) }, row.original.important
      ? { badges: () => h(UBadge, { color: 'warning', variant: 'subtle', size: 'sm', label: t('campaign.important', 'Important') }) }
      : undefined),
  },
  {
    id: 'status',
    header: t('campaign.status', 'Status'),
    cell: ({ row }) => h(StatusBadge, { status: row.original.status, label: statusLabel(row.original.status), colors: CAMPAIGN_STATUS_COLORS }),
  },
  { id: 'audience', header: t('owner.form.audience', 'To'), cell: ({ row }) => owners.audienceLabel(row.original) || emptyCell() },
  { id: 'channels', header: t('campaign.fields.channels', 'Channels'), cell: ({ row }) => row.original.channels.map(channelLabel).join(', ') },
  {
    id: 'when',
    header: t('campaign.when', 'When'),
    cell: ({ row }) => {
      const when = whenOf(row.original)
      return when ? h('span', { class: 'tabular-nums' }, when) : emptyCell()
    },
  },
  {
    id: 'sent',
    header: t('campaign.stats.sent', 'Sent'),
    meta: numericColumn,
    cell: ({ row }) => {
      const totals = campaignTotals(row.original.counts)
      return totals ? String(totals.sent) : emptyCell()
    },
  },
  {
    id: 'actions',
    meta: { class: { th: 'w-0', td: 'w-0' } },
    cell: ({ row }) => h(RowMenu, { items: actions.menu(row.original, { owner: true, onChanged: () => refresh(), onRemoved: () => refresh() }), subject: row.original.name }),
  },
])

const groups = computed(() => [
  { key: 'upcoming', title: t('owner.upcoming', 'Upcoming'), description: t('owner.upcomingDescription', 'Drafts, and messages that go out by hand or at a time before or after a date.'), rows: upcoming.value },
  { key: 'automatic', title: t('owner.automatic', 'Automatic'), description: t('owner.automaticDescription', 'They go to each person when something happens to them, once per person.'), rows: automatic.value },
  { key: 'sent', title: t('owner.sent', 'Sent'), description: undefined, rows: sent.value },
].filter(group => group.rows.length))

function open(campaign: CampaignDto) {
  const to = links.adminCampaign(campaign.id)
  if (to) void navigateTo(to)
}
</script>

<template>
  <div
    class="flex flex-col gap-4"
    data-owner-messages
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-highlighted text-base font-semibold">
          {{ t('owner.title', 'Messages') }}
        </h2>
        <p class="text-muted text-sm">
          {{ t('owner.description', 'Emails, texts and push notifications to the people of {name}. They can turn them off under "{topic}".', { name: data?.owner.name ?? '', topic: definition ? tr(definition.topic.label) : '' }) }}
        </p>
      </div>
      <UDropdownMenu
        v-if="data"
        :items="presetItems"
      >
        <TooltipButton
          icon="i-lucide-plus"
          trailing-icon="i-lucide-chevron-down"
          :label="t('owner.add', 'Add message')"
          :tooltip="t('owner.addHint', 'Start a draft, blank or from a ready-made message; nothing goes out until you turn it on or send it')"
          data-owner-add
        />
      </UDropdownMenu>
    </div>

    <UAlert
      v-if="data && !data.owner.live"
      color="neutral"
      variant="subtle"
      icon="i-lucide-pause-circle"
      :title="t('owner.notLive', 'Messages before or after a date wait while this is not live.')"
    />
    <UAlert
      v-if="held.length"
      color="warning"
      variant="subtle"
      icon="i-lucide-clock-alert"
      :title="t('owner.heldAlert', 'Held messages')"
      :description="t('owner.heldAlertDescription', 'Their time passed before they went out (the date is closer than they allow), or this is not live. Send them now, cancel them, or move the date.')"
      data-owner-held
    />

    <UAlert
      v-if="error && !data"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="t('owner.loadFailed', 'The messages could not be loaded')"
      :description="errorMessage(error, '')"
    />
    <TableCard
      v-else-if="loading"
      loading
    />
    <UEmpty
      v-else-if="!groups.length"
      icon="i-lucide-send"
      :title="t('owner.empty', 'No messages yet')"
      :description="t('owner.emptyDescription', 'Remind people before it starts, thank them afterwards, or confirm when they sign up.')"
      :actions="[{ label: t('owner.add', 'Add message'), icon: 'i-lucide-plus', onClick: () => add() }]"
    />
    <TableCard
      v-for="group in groups"
      v-else
      :key="group.key"
      :title="group.title"
      :description="group.description"
    >
      <UTable
        :data="group.rows"
        :columns="columns"
        :ui="tableUi()"
        :data-owner-group="group.key"
        @select="(_: Event, row: { original: CampaignDto }) => open(row.original)"
      />
    </TableCard>
  </div>
</template>
