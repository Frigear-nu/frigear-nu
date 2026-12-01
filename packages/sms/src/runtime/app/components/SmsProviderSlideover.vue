<script setup lang="ts">
import * as z from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'
import type { SmsProviderDto, SmsProviderInput } from '../../../types'
import { useSmsProviderTypes } from '../composables/useSmsAdmin'
import { useSmsTranslate } from '../composables/useSmsTranslate'
import { computed, reactive, useAction, useModuleT } from '#imports'

defineOptions({ name: 'SmsProviderSlideover' })

/**
 * Add or edit a provider (read-only for a provider of `nuxt.config` or the phones). Secret settings are never shown:
 * leave one empty to keep it. Closes with the saved provider, or `false`.
 */
const props = defineProps<{
  provider?: SmsProviderDto
  save: (input: SmsProviderInput) => Promise<SmsProviderDto>
}>()

const emit = defineEmits<{
  close: [value: SmsProviderDto | false]
}>()

const t = useModuleT('sms')
const tr = useSmsTranslate()
const { busy, run } = useAction()
const { items: types, status: typesStatus } = useSmsProviderTypes()
const readOnly = computed(() => props.provider?.source === 'config')

const state = reactive({
  type: props.provider?.type ?? '',
  name: props.provider?.name ?? '',
  priority: props.provider?.priority ?? 100,
  enabled: props.provider?.enabled ?? true,
  values: { ...(props.provider?.config ?? {}) } as Record<string, string>,
})

const typeItems = computed(() => types.value.filter(type => type.creatable || type.type === state.type).map(type => ({ label: tr(type.label), value: type.type, icon: type.icon })))
const fields = computed(() => types.value.find(type => type.type === state.type)?.configSchema ?? [])

const schema = z.object({
  type: z.string().min(1, t('providers.form.typeRequired', 'Pick a provider.')),
  name: z.string().trim().min(1, t('providers.form.nameRequired', 'Name the provider.')),
  priority: z.number().int().min(0),
  enabled: z.boolean(),
})

const formId = 'sms-provider-form'

async function onSubmit(_event: FormSubmitEvent<z.infer<typeof schema>>) {
  if (readOnly.value) return
  const config: Record<string, string> = {}
  const secrets: Record<string, string> = {}
  for (const field of fields.value) {
    const value = (state.values[field.key] ?? '').trim()
    if (field.secret) {
      if (value) secrets[field.key] = value
    }
    else config[field.key] = value
  }
  const saved = await run(() => props.save({ type: state.type, name: state.name.trim(), priority: state.priority, enabled: state.enabled, config, secrets }))
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    :title="provider ? provider.name : t('providers.form.createTitle', 'Add provider')"
    :description="t('providers.form.description', 'A service that sends and receives text messages. Its numbers are added on the Numbers tab.')"
    :form-id="formId"
    :submit-label="provider ? t('providers.form.save', 'Save provider') : t('providers.form.create', 'Add provider')"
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
        :title="t('providers.form.managedTitle', 'Managed in nuxt.config')"
        :description="provider?.type === 'device'
          ? t('providers.form.deviceDescription', 'Phones are paired on the Phones tab; their SIM lines show up as numbers.')
          : t('providers.form.managedDescription', 'This provider is set in sms.providers (or NUXT_SMS_PROVIDERS_* variables) and cannot be changed here.')"
      />
      <UFormField
        name="type"
        :label="t('providers.form.type', 'Provider')"
        required
      >
        <USelect
          v-model="state.type"
          :items="typeItems"
          :loading="typesStatus === 'pending'"
          :disabled="!!provider"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('providers.form.name', 'Name')"
        :description="t('providers.form.nameHint', 'How the admin shows it, e.g. “Twilio production”.')"
        required
      >
        <UInput
          v-model="state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-for="field in fields"
        :key="field.key"
        :name="`values.${field.key}`"
        :label="tr(field.label)"
        :description="field.secret && provider?.secretsSet.includes(field.key) ? t('providers.form.secretKept', 'Stored encrypted. Leave empty to keep it.') : field.description ? tr(field.description) : undefined"
        :required="field.required && !(field.secret && provider?.secretsSet.includes(field.key))"
      >
        <UInput
          v-model="state.values[field.key]"
          :type="field.secret ? 'password' : 'text'"
          :placeholder="field.secret && provider?.secretsSet.includes(field.key) ? '••••••••' : field.placeholder"
          autocomplete="off"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="priority"
        :label="t('providers.form.priority', 'Priority')"
        :description="t('providers.form.priorityHint', 'Lower goes first when routing picks a number automatically.')"
      >
        <UInputNumber
          v-model="state.priority"
          :min="0"
          class="w-40"
        />
      </UFormField>
      <UFormField name="enabled">
        <USwitch
          v-model="state.enabled"
          :label="t('providers.form.enabled', 'On')"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
