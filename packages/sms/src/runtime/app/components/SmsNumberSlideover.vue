<script setup lang="ts">
import * as z from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'
import type { SmsNumberDto, SmsNumberInput } from '../../../types'
import { normalizeSmsSender, smsAndroidRateLimitCommand } from '../../utils/phone'
import { useSmsProviders } from '../composables/useSmsAdmin'
import { computed, reactive, useAction, useModuleT } from '#imports'

defineOptions({ name: 'SmsNumberSlideover' })

/**
 * Add a number of an API provider, or edit any database number (a phone's SIM line too: label it, set its number when
 * the SIM does not know it, and turn it on). Config numbers are read-only. Closes with the saved number, or `false`.
 */
const props = defineProps<{
  number?: SmsNumberDto
  save: (input: SmsNumberInput) => Promise<SmsNumberDto>
}>()

const emit = defineEmits<{
  close: [value: SmsNumberDto | false]
}>()

const t = useModuleT('sms')
const { busy, run } = useAction()
const { items: providers, status: providersStatus } = useSmsProviders()
const readOnly = computed(() => props.number?.source === 'config')
const line = computed(() => !!props.number?.deviceId)

const providerItems = computed(() => providers.value
  .filter(provider => provider.source === 'db' || (provider.source === 'config' && provider.type !== 'device') || provider.id === props.number?.providerId)
  .map(provider => ({ label: provider.name, value: provider.id })))

const schema = z.object({
  providerId: z.string().min(1, t('numbers.form.providerRequired', 'Pick a provider.')),
  number: line.value
    ? z.string().trim().regex(/^$|^(\+|00)[1-9][\d\s-]{6,18}$/, t('numbers.form.numberInvalid', 'A number in international format, e.g. +4512345678.'))
    : z.string().trim().refine(value => !!normalizeSmsSender(value), t('numbers.form.senderHint', 'Enter an international number or a sender name of up to 11 letters, digits and spaces with at least one letter.')),
  label: z.string().trim().max(120),
  operationId: z.string().trim().max(120),
  canSend: z.boolean(),
  canReceive: z.boolean(),
  isDefault: z.boolean(),
  priority: z.number().int().min(0),
  rateLimit: z.number().int().min(1).nullable(),
  enabled: z.boolean(),
})
type State = z.infer<typeof schema>

const state = reactive<State>({
  providerId: props.number?.providerId ?? '',
  number: props.number?.number ?? '',
  label: props.number?.label ?? '',
  operationId: props.number?.operationId ?? '',
  canSend: props.number?.canSend ?? true,
  canReceive: props.number?.canReceive ?? true,
  isDefault: props.number?.isDefault ?? false,
  priority: props.number?.priority ?? 100,
  rateLimit: props.number?.rateLimit ?? null,
  enabled: props.number?.enabled ?? true,
})

const namedSender = computed(() => {
  const sender = normalizeSmsSender(state.number)
  return !!sender && !sender.startsWith('+')
})
const formId = 'sms-number-form'
const adbCommand = computed(() => smsAndroidRateLimitCommand(Math.max(state.rateLimit ?? 30, 30)))

async function onSubmit(event: FormSubmitEvent<State>) {
  if (readOnly.value) return
  const value = event.data
  const saved = await run(() => props.save({
    providerId: value.providerId,
    number: value.number,
    label: value.label || null,
    operationId: value.operationId || null,
    canSend: value.canSend,
    canReceive: !!value.canReceive && !namedSender.value,
    isDefault: value.isDefault,
    priority: value.priority,
    rateLimit: value.rateLimit,
    enabled: value.enabled,
  }))
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    :title="number ? (number.label || number.number || t('numbers.unknownNumber', 'Number not known yet')) : t('numbers.form.createTitle', 'Add number')"
    :description="line ? t('numbers.form.lineDescription', 'A SIM line of a paired phone.') : t('numbers.form.description', 'A number of a provider to send from and receive on.')"
    :form-id="formId"
    :submit-label="number ? t('numbers.form.save', 'Save number') : t('numbers.form.create', 'Add number')"
    :loading="busy"
    :disabled="readOnly"
    @close="emit('close', $event)"
  >
    <UForm
      :id="formId"
      :schema="schema"
      :state="state"
      :disabled="readOnly"
      class="grid gap-4"
      @submit="onSubmit"
    >
      <UAlert
        v-if="readOnly"
        color="neutral"
        variant="subtle"
        icon="i-lucide-file-cog"
        :title="t('numbers.form.managedTitle', 'Managed in nuxt.config')"
        :description="t('numbers.form.managedDescription', 'This number belongs to a provider of sms.providers and cannot be changed here.')"
      />
      <UFormField
        v-if="!line"
        name="providerId"
        :label="t('numbers.form.provider', 'Provider')"
        required
      >
        <USelect
          v-model="state.providerId"
          :items="providerItems"
          :loading="providersStatus === 'pending'"
          :disabled="!!number"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="number"
        :label="line ? t('numbers.form.number', 'Number') : t('numbers.form.sender', 'Number or sender ID')"
        :description="line ? t('numbers.form.lineNumberHint', 'Fill it in when the SIM does not know its own number.') : t('numbers.form.senderHint', 'Enter an international number or a sender name of up to 11 letters, digits and spaces with at least one letter.')"
        :required="!line"
      >
        <UInput
          v-model="state.number"
          placeholder="+4512345678"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="label"
        :label="t('numbers.form.label', 'Label')"
        :description="t('numbers.form.labelHint', 'What people see when they pick a number to send from, e.g. “Info desk”.')"
      >
        <UInput
          v-model="state.label"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="operationId"
        :label="t('numbers.form.operation', 'Operation')"
        :description="t('numbers.form.operationHint', 'The operation id this number serves. Its default number sends that operation\'s messages first.')"
      >
        <UInput
          v-model="state.operationId"
          class="w-full"
        />
      </UFormField>
      <UFormField name="canSend">
        <USwitch
          v-model="state.canSend"
          :label="t('numbers.form.canSend', 'Sends messages')"
        />
      </UFormField>
      <UFormField name="canReceive">
        <USwitch
          :model-value="state.canReceive && !namedSender"
          :disabled="namedSender"
          :label="t('numbers.form.canReceive', 'Receives messages')"
          @update:model-value="state.canReceive = $event"
        />
      </UFormField>
      <UFormField
        name="isDefault"
        :description="t('numbers.form.isDefaultHint', 'Tried first: for its operation, or for messages of no operation.')"
      >
        <USwitch
          v-model="state.isDefault"
          :label="t('numbers.form.isDefault', 'Default number')"
        />
      </UFormField>
      <UFormField
        name="priority"
        :label="t('numbers.form.priority', 'Priority')"
        :description="t('numbers.form.priorityHint', 'Lower goes first.')"
      >
        <UInputNumber
          v-model="state.priority"
          :min="0"
          class="w-40"
        />
      </UFormField>
      <UFormField
        v-if="line"
        name="rateLimit"
        :label="t('numbers.form.rateLimit', 'Bulk messages per 30 minutes')"
        :description="t('numbers.form.rateLimitHint', 'Android asks before an app sends more than 30 in 30 minutes. Raise the phone\'s limit with:')"
      >
        <UInputNumber
          v-model="state.rateLimit"
          :min="1"
          class="w-40"
        />
        <code class="mt-2 block rounded bg-elevated px-2 py-1 text-xs">{{ adbCommand }}</code>
      </UFormField>
      <UFormField name="enabled">
        <USwitch
          v-model="state.enabled"
          :label="t('numbers.form.enabled', 'On')"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
