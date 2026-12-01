<script setup lang="ts">
import * as z from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'
import { grantFields } from '#auth/grant-fields'
import type { SmsBroadcastAudience, SmsBroadcastDto, SmsBroadcastPreviewDto } from '../../../types'
import { smsAdminApi, useSmsNumbers } from '../composables/useSmsAdmin'
import { computed, reactive, ref, useAction, useModuleT, watch } from '#imports'

defineOptions({ name: 'SmsBroadcastSlideover' })

/**
 * The light mass send: one text to the members of some groups (roles, teams, operations, ...) and typed numbers, from
 * a chosen number or automatically. Shows how many it reaches before sending. Closes with the broadcast, or `false`.
 */
const emit = defineEmits<{
  close: [value: SmsBroadcastDto | false]
}>()

const t = useModuleT('sms')
const { busy, run } = useAction()
const { items: numbers } = useSmsNumbers()

// Groups only: a text never goes to everyone.
const kinds = grantFields.map(field => field.kind).filter(kind => kind !== 'public' && kind !== 'signed-in')

const AUTOMATIC = 'automatic'
const fromItems = computed(() => [
  { label: t('broadcast.automatic', 'Automatic'), value: AUTOMATIC, description: t('broadcast.automaticHint', 'API providers first, phones only when nothing else can send') },
  ...numbers.value.filter(number => number.canSend && number.enabled && number.number).map(number => ({
    label: number.label ? `${number.label} (${number.number})` : number.number!,
    value: number.id,
  })),
])

const schema = z.object({
  grants: z.array(z.looseObject({ kind: z.string() })),
  numbers: z.array(z.string().trim().regex(/^(\+|00)[1-9][\d\s-]{6,18}$/, t('broadcast.numberInvalid', 'Numbers in international format, e.g. +4512345678.'))),
  body: z.string().trim().min(1, t('broadcast.bodyRequired', 'Write the message.')).max(1600),
  from: z.string(),
})
type State = z.infer<typeof schema>
const state = reactive<State>({ grants: [], numbers: [], body: '', from: AUTOMATIC })

const audience = computed<SmsBroadcastAudience>(() => ({
  grants: state.grants as SmsBroadcastAudience['grants'],
  numbers: state.numbers,
}))
const empty = computed(() => !state.grants.length && !state.numbers.length)

// The count follows the audience; nothing goes out until it is known and above zero.
const preview = ref<SmsBroadcastPreviewDto | null>(null)
const previewing = ref(false)
let token = 0
watch(audience, async (value) => {
  preview.value = null
  if (empty.value) return
  const mine = ++token
  previewing.value = true
  try {
    const result = await smsAdminApi.previewBroadcast(value)
    if (mine === token) preview.value = result
  }
  catch {
    if (mine === token) preview.value = null
  }
  finally {
    if (mine === token) previewing.value = false
  }
}, { deep: true })

const segments = computed(() => Math.max(1, Math.ceil(state.body.length / 153)))
const formId = 'sms-broadcast-form'

async function onSubmit(event: FormSubmitEvent<State>) {
  const value = event.data
  const saved = await run(() => smsAdminApi.sendBroadcast({ audience: audience.value, body: value.body, from: value.from === AUTOMATIC ? null : value.from }))
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    :title="t('broadcast.title', 'Send SMS')"
    :description="t('broadcast.description', 'One text to groups of people and numbers. For newsletters with unsubscribe links, use Campaigns.')"
    :form-id="formId"
    :submit-label="preview ? t('broadcast.sendCount', 'Send to {count}', { count: preview.recipients }) : t('broadcast.send', 'Send SMS')"
    :loading="busy"
    :disabled="!preview || preview.recipients === 0"
    @close="emit('close', $event)"
  >
    <UForm
      :id="formId"
      :schema="schema"
      :state="state"
      class="grid gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="grants"
        :label="t('broadcast.groups', 'Groups')"
        :description="t('broadcast.groupsHint', 'Everyone in one of these with a phone number, unless they turned SMS off.')"
      >
        <GrantsEditor
          v-model="state.grants"
          :kinds="kinds"
          :empty-text="t('broadcast.groupsEmpty', 'No groups yet: add a role, a team or an operation, or type numbers below.')"
          :add-label="t('broadcast.groupsAdd', 'Add a group')"
        />
      </UFormField>
      <UFormField
        name="numbers"
        :label="t('broadcast.numbers', 'Numbers')"
        :description="t('broadcast.numbersHint', 'Press Enter after each one, e.g. +4512345678.')"
      >
        <UInputTags
          v-model="state.numbers"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="from"
        :label="t('broadcast.from', 'From')"
      >
        <USelect
          v-model="state.from"
          :items="fromItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="body"
        :label="t('broadcast.body', 'Text')"
        :hint="state.body.length === 1
          ? t('broadcast.segmentsOne', '1 character, {segments} SMS each', { segments })
          : t('broadcast.segments', '{count} characters, {segments} SMS each', { count: state.body.length, segments })"
        required
      >
        <UTextarea
          v-model="state.body"
          :rows="5"
          class="w-full"
        />
      </UFormField>
      <UAlert
        v-if="preview"
        :color="preview.recipients ? 'info' : 'warning'"
        variant="subtle"
        icon="i-lucide-users"
        :title="preview.recipients === 1
          ? t('broadcast.previewTitleOne', 'Reaches 1 number')
          : t('broadcast.previewTitle', 'Reaches {count} numbers', { count: preview.recipients })"
        :description="t('broadcast.previewDescription', '{noPhone} without a phone number, {optedOut} turned SMS off.', { noPhone: preview.noPhone, optedOut: preview.optedOut })"
      />
      <USkeleton
        v-else-if="previewing"
        class="h-16 w-full"
      />
    </UForm>
  </FormSlideover>
</template>
