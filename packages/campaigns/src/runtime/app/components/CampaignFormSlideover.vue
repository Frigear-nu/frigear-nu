<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { grantFields } from '#auth/grant-fields'
import { campaignFormBody, campaignFormSchema, campaignOwnerFormBody, campaignToForm, CAMPAIGN_EXCLUDED_GRANT_KINDS, emptyCampaignForm, emptyOwnerCampaignForm } from '../utils/admin-campaign'
import type { CampaignFormState } from '../utils/admin-campaign'
import { campaignKindChannels } from '../../utils/delivery'
import { campaignOwnerVariableNames } from '../../utils/owners'
import { campaignsApi } from '../../utils/api'
import type { CampaignDto, CampaignKind, CampaignListDto, CampaignOwnerPreset, CampaignUserLookupDto, PublicModuleOptions } from '../../../types'
import { useCampaignsAccessState } from '../composables/useCampaignsAccess'
import { useCampaignOwners } from '../composables/useCampaignOwners'
import { $fetch, computed, reactive, useAction, useCampaignsTranslate, useConfirmDialog, useLazyFetch, useModuleT, useRuntimeConfig, watch } from '#imports'

defineOptions({ name: 'CampaignFormSlideover' })

// Create and edit form of a campaign draft, opened with `useOverlay()` by `useCampaignActions()`: it closes with the
// saved campaign, or `false` when cancelled. The kind is chosen once, on create. A campaign to lists goes to their subscribers; one to people
// goes to people and groups (roles, teams, operations). Sending is a separate step on the campaign's page. With `owner`
// it is a managed message of that owner (an event): to one of its audiences, sent by hand, relative to one of its dates
// or when something happens to it, with its `{{variables}}`; `preset` fills it in.
const props = defineProps<{
  campaign?: CampaignDto
  kind?: CampaignKind
  /** The lists of a new campaign to lists, picked to start with. */
  listIds?: string[]
  /** A managed message of this owner. */
  owner?: { type: string, id: string }
  /** The owner's preset a new managed message starts from. */
  preset?: CampaignOwnerPreset
}>()
const emit = defineEmits<{ close: [saved: CampaignDto | false] }>()

const t = useModuleT('campaigns')
const tr = useCampaignsTranslate()
const confirm = useConfirmDialog()
const can = useCampaignsAccessState()
const { busy, run } = useAction()

const owners = useCampaignOwners()
const definition = computed(() => owners.definition(props.owner?.type))
const managed = computed(() => !!props.owner && !!definition.value)

const schema = campaignFormSchema(t)
const state = reactive<CampaignFormState>(props.campaign
  ? campaignToForm(props.campaign)
  : props.owner && owners.definition(props.owner.type)
    ? emptyOwnerCampaignForm(owners.definition(props.owner.type)!, props.preset)
    : emptyCampaignForm(props.kind, props.listIds))

// --- A managed message: the owner's audiences, dates, happenings and variables ---------------------------------------
const audienceItems = computed(() => (definition.value?.audiences ?? []).map(audience => ({
  value: audience.key,
  label: tr(audience.label),
  ...(audience.description ? { description: tr(audience.description) } : {}),
})))
const anchorItems = computed(() => (definition.value?.anchors ?? []).map(anchor => ({ value: anchor.key, label: tr(anchor.label) })))
const eventItems = computed(() => (definition.value?.triggers ?? []).map(trigger => ({ value: trigger.key, label: tr(trigger.label) })))
const triggerItems = computed(() => [
  { value: 'manual', label: t('owner.form.manual', 'By hand'), description: t('owner.form.manualHelp', 'Send it now or at a time you pick.') },
  ...(anchorItems.value.length ? [{ value: 'relative', label: t('owner.form.relative', 'Before or after a date'), description: t('owner.form.relativeHelp', 'It follows the date when it moves.') }] : []),
  ...(eventItems.value.length ? [{ value: 'event', label: t('owner.form.event', 'When something happens'), description: t('owner.form.eventHelp', 'Each person gets it once, when it happens to them.') }] : []),
])
const unitItems = computed(() => [
  { value: 'days', label: t('owner.form.days', 'Days') },
  { value: 'hours', label: t('owner.form.hours', 'Hours') },
  { value: 'minutes', label: t('owner.form.minutes', 'Minutes') },
])
const directionItems = computed(() => [
  { value: 'before', label: t('owner.form.before', 'before') },
  { value: 'after', label: t('owner.form.after', 'after') },
])
// The variables, written out in the script: `{{` would start an interpolation in the template.
const variables = computed(() => definition.value
  ? campaignOwnerVariableNames(definition.value).map((name) => {
      const [, key] = name.split('.')
      const variable = definition.value!.variables?.find(entry => entry.key === key)
      return { name, text: `{{${name}}}`, label: name === 'recipient.name' ? t('owner.form.recipientName', 'Their name') : variable ? tr(variable.label) : name }
    })
  : [])
const ifLate = computed({
  get: () => state.ifLate === 'send',
  set: (value: boolean) => {
    state.ifLate = value ? 'send' : 'hold'
  },
})

const { data: lists, status: listsStatus } = useLazyFetch<CampaignListDto[]>(campaignsApi.admin.lists, { key: 'campaigns:form:lists', default: () => [], immediate: !props.owner })
const listItems = computed(() => (lists.value ?? []).map(list => ({ value: list.id, label: tr(list.name), description: list.slug })))

// The names of the people a draft already lists, so the picker shows them.
const { data: selectedUsers } = useLazyFetch<CampaignUserLookupDto[]>(campaignsApi.admin.users, {
  key: `campaigns:form:users:${props.campaign?.id ?? 'new'}`,
  query: { ids: state.userIds.join(',') },
  immediate: state.userIds.length > 0,
  default: () => [],
})

const kinds = computed(() => [
  { value: 'lists', label: t('campaign.kinds.lists', 'To lists'), description: t('campaign.kinds.listsHelp', 'To the subscribers of lists, by email or SMS.') },
  { value: 'people', label: t('campaign.kinds.people', 'To people'), description: t('campaign.kinds.peopleHelp', 'To users picked by name, role, team or operation, by email, SMS or push.') },
])
const channelLabel = (channel: string) => t(`campaign.channels.${channel}`, { email: 'Email', sms: 'SMS', push: 'Push' }[channel] ?? channel)
const channelItems = computed(() => campaignKindChannels(state.kind).map(value => ({ value, label: channelLabel(value) })))
watch(() => state.kind, (kind) => {
  const allowed = campaignKindChannels(kind)
  state.channels = state.channels.filter(channel => allowed.includes(channel))
  if (!state.channels.length) state.channels = ['email']
  if (kind === 'lists') state.important = false
})

// With `@frigear-nu/sms`: the number the SMS goes out from, "Automatic" or one of its send numbers. A viewer who may not
// read them (`sms:send-numbers`) sees no picker, and the campaign keeps the number it has.
type SendNumber = { id: string, number: string, label: string | null }
const smsConfig = (useRuntimeConfig().public.campaigns as PublicModuleOptions | undefined)?.sms ?? null
const AUTOMATIC = 'automatic'
const { data: sendNumbers, status: sendNumbersStatus } = useLazyFetch<SendNumber[]>(smsConfig?.sendNumbers ?? '', {
  key: 'campaigns:form:sms-numbers',
  immediate: !!smsConfig,
  default: () => [],
  server: false,
})
const showSmsFrom = computed(() => !!smsConfig && sendNumbersStatus.value !== 'error')
const smsFromItems = computed(() => {
  const items = [
    { value: AUTOMATIC, label: t('campaign.fields.smsFromAutomatic', 'Automatic') },
    ...(sendNumbers.value ?? []).map(number => ({ value: number.id, label: number.label ? `${number.label} (${number.number})` : number.number })),
  ]
  // A number that is gone (or turned off) stays visible until it is changed: SMS picks one automatically meanwhile.
  if (state.smsFrom && sendNumbersStatus.value === 'success' && !items.some(item => item.value === state.smsFrom)) {
    items.push({ value: state.smsFrom, label: t('campaign.fields.smsFromUnavailable', '{number} (not available)', { number: state.smsFrom }) })
  }
  return items
})
const smsFrom = computed({
  get: () => state.smsFrom || AUTOMATIC,
  set: (value: string) => {
    state.smsFrom = value === AUTOMATIC ? '' : value
  },
})

const sendKinds = grantFields.map(field => field.kind).filter(kind => !(CAMPAIGN_EXCLUDED_GRANT_KINDS as readonly string[]).includes(kind))
// In the script, not the template: vue-tsc misreads the markdown sample inside an attribute.
const emailBodyHelp = computed(() => t('campaign.fields.emailBodyHelp', 'Markdown: **bold**, _italics_, [links](https://…) and blank lines between paragraphs. An unsubscribe link is added at the end.'))
const showImportant = computed(() => (managed.value || state.kind === 'people') && (can.value.sendImportant || state.important))

// Important overrides people's choices: ask before turning it on.
async function toggleImportant(value: boolean) {
  if (!value) {
    state.important = false
    return
  }
  const confirmed = await confirm({
    title: t('campaign.importantTitle', 'Send as an important message?'),
    description: t('campaign.importantDescription', 'An important message reaches people on every channel you pick, also on the channels they turned off for messages. Use it only for what they must know, such as safety information or a changed time.'),
    confirmText: t('campaign.importantConfirm', 'Make it important'),
  })
  state.important = confirmed
}

async function save(event: FormSubmitEvent<CampaignFormState>) {
  const body = managed.value ? campaignOwnerFormBody(event.data) : campaignFormBody(event.data)
  const owner = props.owner
  const saved = await run(
    () => owner && managed.value
      ? props.campaign
        ? $fetch<CampaignDto>(campaignsApi.admin.ownerCampaign(owner.type, owner.id, props.campaign.id), { method: 'PATCH', body })
        : $fetch<CampaignDto>(campaignsApi.admin.ownerCampaigns(owner.type, owner.id), { method: 'POST', body })
      : props.campaign
        ? $fetch<CampaignDto>(campaignsApi.admin.campaign(props.campaign.id), { method: 'PATCH', body })
        : $fetch<CampaignDto>(campaignsApi.admin.campaigns, { method: 'POST', body: { kind: event.data.kind, ...body } }),
    {
      success: props.campaign ? t('campaign.saved', 'Saved {name}', { name: body.name }) : t('campaign.created', 'Created {name}', { name: body.name }),
      error: props.campaign ? t('campaign.saveFailed', 'Could not save the campaign') : t('campaign.createFailed', 'Could not create the campaign'),
    },
  )
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    form-id="campaign-form"
    :title="managed
      ? (campaign ? t('owner.form.editTitle', 'Edit message') : t('owner.form.createTitle', 'Add message'))
      : (campaign ? t('campaign.editTitle', 'Edit campaign') : t('campaign.create', 'Create campaign'))"
    :description="campaign ? undefined : managed
      ? t('owner.form.createDescription', 'It is saved as a draft. Turn it on, or send it, from the Messages tab.')
      : t('campaign.createDescription', 'It is saved as a draft. Check who it reaches, then send it now or schedule it from its page.')"
    :submit-label="managed
      ? (campaign ? t('owner.form.saveAction', 'Save message') : t('owner.form.createAction', 'Add message'))
      : (campaign ? t('campaign.saveAction', 'Save campaign') : t('campaign.create', 'Create campaign'))"
    :loading="busy"
    @close="emit('close', false)"
  >
    <UForm
      id="campaign-form"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        v-if="!campaign && !managed"
        name="kind"
        :label="t('campaign.fields.kind', 'Kind')"
        required
      >
        <URadioGroup
          v-model="state.kind"
          :items="kinds"
          variant="card"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('campaign.fields.name', 'Name')"
        :description="t('campaign.fields.nameHelp', 'For staff only: recipients see the subject or text, never this name.')"
        required
      >
        <UInput
          v-model="state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="channels"
        :label="t('campaign.fields.channels', 'Channels')"
        :description="state.kind === 'lists'
          ? t('campaign.fields.channelsListsHelp', 'Each subscriber gets it on the channels they subscribed with.')
          : t('campaign.fields.channelsMessageHelp', 'People get it on the channels they keep on for messages; SMS is off until they turn it on.')"
        required
      >
        <UCheckboxGroup
          v-model="state.channels"
          :items="channelItems"
          orientation="horizontal"
        />
      </UFormField>

      <template v-if="managed">
        <UFormField
          name="ownerAudience"
          :label="t('owner.form.audience', 'To')"
          :description="t('owner.form.audienceHelp', 'Who is in it is read when the message goes out, so people who join until then get it too.')"
          required
        >
          <USelect
            v-model="state.ownerAudience"
            :items="audienceItems"
            class="w-full"
            data-owner-audience
          />
        </UFormField>
        <UFormField
          name="triggerType"
          :label="t('owner.form.when', 'When')"
          required
        >
          <URadioGroup
            v-model="state.triggerType"
            :items="triggerItems"
            variant="card"
            data-owner-trigger
          />
        </UFormField>
        <template v-if="state.triggerType === 'relative'">
          <div class="flex flex-wrap items-end gap-2">
            <UFormField
              name="offsetAmount"
              :label="t('owner.form.offset', 'How long')"
            >
              <UInputNumber
                v-model="state.offsetAmount"
                :min="0"
                class="w-28"
              />
            </UFormField>
            <UFormField name="offsetUnit">
              <USelect
                v-model="state.offsetUnit"
                :items="unitItems"
                :aria-label="t('owner.form.unit', 'Unit')"
                class="w-32"
              />
            </UFormField>
            <UFormField name="offsetDirection">
              <USelect
                v-model="state.offsetDirection"
                :items="directionItems"
                :aria-label="t('owner.form.direction', 'Before or after')"
                class="w-28"
              />
            </UFormField>
            <UFormField name="anchor">
              <USelect
                v-model="state.anchor"
                :items="anchorItems"
                :aria-label="t('owner.form.anchor', 'Date')"
                class="w-40"
              />
            </UFormField>
          </div>
          <UFormField
            name="ifLate"
            :description="t('owner.form.ifLateHelp', 'Off: a message whose time has passed waits for you instead of going out late.')"
          >
            <USwitch
              v-model="ifLate"
              :label="t('owner.form.ifLate', 'Send at once if this time has passed')"
            />
          </UFormField>
        </template>
        <UFormField
          v-else-if="state.triggerType === 'event'"
          name="eventKey"
          :label="t('owner.form.happening', 'Happening')"
        >
          <USelect
            v-model="state.eventKey"
            :items="eventItems"
            class="w-full"
          />
        </UFormField>
      </template>

      <UFormField
        v-else-if="state.kind === 'lists'"
        name="listIds"
        :label="t('campaign.fields.lists', 'Lists')"
        :description="t('campaign.fields.listsHelp', 'Everyone subscribed to one of these gets it once per channel, even when they are on several.')"
      >
        <USelectMenu
          v-model="state.listIds"
          :items="listItems"
          value-key="value"
          multiple
          :loading="listsStatus === 'pending'"
          :placeholder="t('campaign.fields.listsPlaceholder', 'Pick lists')"
          class="w-full"
        />
      </UFormField>
      <template v-else>
        <UFormField
          name="userIds"
          :label="t('campaign.fields.people', 'People')"
          :description="t('campaign.fields.peopleHelp', 'Search by name.')"
        >
          <UserPicker
            v-model="state.userIds"
            multiple
            :create="false"
            :endpoint="campaignsApi.admin.users"
            :selected="selectedUsers"
            :placeholder="t('campaign.fields.peoplePlaceholder', 'Search people')"
          />
        </UFormField>
        <UFormField
          name="grants"
          :label="t('campaign.fields.groups', 'Groups')"
          :description="t('campaign.fields.groupsHelp', 'Everyone who matches one of these: a role, a team, the people who take part in an operation.')"
        >
          <GrantsEditor
            v-model="state.grants"
            :kinds="sendKinds"
            :empty-text="t('campaign.fields.groupsEmpty', 'No groups yet: add the groups to send to, or pick people above.')"
            :add-label="t('campaign.fields.groupsAdd', 'Add a group')"
          />
        </UFormField>
      </template>

      <template v-if="state.channels.includes('email')">
        <USeparator :label="t('campaign.channels.email', 'Email')" />
        <UFormField
          name="emailSubject"
          :label="t('campaign.fields.subject', 'Subject')"
        >
          <TranslatedInput v-model="state.emailSubject" />
        </UFormField>
        <UFormField
          name="emailBody"
          :label="t('campaign.fields.body', 'Text')"
          :description="emailBodyHelp"
        >
          <TranslatedInput
            v-model="state.emailBody"
            multiline
            :rows="8"
          />
        </UFormField>
      </template>

      <template v-if="state.channels.includes('sms')">
        <USeparator :label="t('campaign.channels.sms', 'SMS')" />
        <UFormField
          name="smsBody"
          :label="t('campaign.fields.body', 'Text')"
          :description="t('campaign.fields.smsBodyHelp', 'Plain text. A line with an unsubscribe link is added at the end.')"
        >
          <TranslatedInput
            v-model="state.smsBody"
            multiline
            :preview="false"
            :rows="3"
          />
        </UFormField>
        <UFormField
          v-if="showSmsFrom"
          name="smsFrom"
          :label="t('campaign.fields.smsFrom', 'From')"
          :description="t('campaign.fields.smsFromHelp', 'The number the texts go out from. Automatic lets SMS pick one, and it moves on to another number when this one cannot send.')"
        >
          <USelect
            v-model="smsFrom"
            :items="smsFromItems"
            :loading="sendNumbersStatus === 'pending'"
            class="w-full"
          />
        </UFormField>
      </template>

      <template v-if="state.channels.includes('push')">
        <USeparator :label="t('campaign.channels.push', 'Push')" />
        <UFormField
          name="pushTitle"
          :label="t('campaign.fields.pushTitle', 'Title')"
        >
          <TranslatedInput v-model="state.pushTitle" />
        </UFormField>
        <UFormField
          name="pushBody"
          :label="t('campaign.fields.body', 'Text')"
        >
          <TranslatedInput
            v-model="state.pushBody"
            multiline
            :preview="false"
            :rows="2"
          />
        </UFormField>
        <UFormField
          name="pushUrl"
          :label="t('campaign.fields.pushUrl', 'Link')"
          :description="t('campaign.fields.pushUrlHelp', 'Where tapping the notification leads: a page on this site (/news) or a full URL.')"
        >
          <UInput
            v-model="state.pushUrl"
            class="w-full"
          />
        </UFormField>
      </template>

      <UFormField
        v-if="managed && variables.length"
        :label="t('owner.form.variables', 'Variables')"
        :description="t('owner.form.variablesHelp', 'Write one in a text, and each person gets their own value.')"
        data-owner-variables
      >
        <div class="flex flex-wrap gap-1">
          <UTooltip
            v-for="variable in variables"
            :key="variable.name"
            :text="variable.label"
          >
            <UBadge
              color="neutral"
              variant="subtle"
              class="font-mono"
              :label="variable.text"
            />
          </UTooltip>
        </div>
      </UFormField>

      <USeparator :label="t('campaign.fields.tracking', 'Tracking')" />
      <UFormField
        name="trackClicks"
        :description="t('campaign.fields.trackClicksHelp', 'Links become short links that count each recipient\'s clicks.')"
      >
        <USwitch
          v-model="state.trackClicks"
          :label="t('campaign.fields.trackClicks', 'Count clicks')"
        />
      </UFormField>
      <UFormField
        v-if="state.channels.includes('email')"
        name="trackOpens"
        :description="t('campaign.fields.trackOpensHelp', 'Adds an invisible image to the email. Mail apps that load images by themselves count as opens too, so the number is a rough one.')"
      >
        <USwitch
          v-model="state.trackOpens"
          :label="t('campaign.fields.trackOpens', 'Count opens')"
        />
      </UFormField>
      <UFormField
        v-if="showImportant"
        name="important"
        :description="t('campaign.fields.importantHelp', 'Reaches people also on the channels they turned off for messages.')"
      >
        <USwitch
          :model-value="state.important"
          :disabled="!can.sendImportant"
          :label="t('campaign.fields.important', 'Important message')"
          @update:model-value="toggleImportant"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
