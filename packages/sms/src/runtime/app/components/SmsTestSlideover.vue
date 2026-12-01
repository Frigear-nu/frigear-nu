<script setup lang="ts">
import * as z from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'
import type { SendSmsResult, SmsProviderDto } from '../../../types'
import { smsAdminApi, useSmsNumbers } from '../composables/useSmsAdmin'
import { computed, reactive, useAction, useModuleT } from '#imports'

defineOptions({ name: 'SmsTestSlideover' })

/** Sends a test message through one provider (it checks the settings first). Closes with the result, or `false`. */
const props = defineProps<{ provider: SmsProviderDto }>()

const emit = defineEmits<{
  close: [value: SendSmsResult | false]
}>()

const t = useModuleT('sms')
const { busy, run } = useAction()
const { items: numbers } = useSmsNumbers()
const fromItems = computed(() => numbers.value
  .filter(number => number.providerId === props.provider.id && number.canSend && number.enabled)
  .map(number => ({ label: number.label ? `${number.label} (${number.number ?? '?'})` : number.number ?? number.id, value: number.id })))

const schema = z.object({
  to: z.string().trim().regex(/^(\+|00)[1-9][\d\s-]{6,18}$/, t('test.toInvalid', 'A number in international format, e.g. +4512345678.')),
  body: z.string().trim().min(1).max(1600),
  from: z.string().optional(),
})
type State = z.infer<typeof schema>
const state = reactive<State>({ to: '', body: t('test.defaultBody', 'Test message'), from: undefined })
const formId = 'sms-test-form'

async function onSubmit(event: FormSubmitEvent<State>) {
  const sent = await run(() => smsAdminApi.testProvider(props.provider.id, { to: event.data.to, body: event.data.body, ...(event.data.from ? { from: event.data.from } : {}) }))
  if (sent) emit('close', sent)
}
</script>

<template>
  <FormSlideover
    :title="t('test.title', 'Send test message')"
    :description="provider.name"
    :form-id="formId"
    :submit-label="t('test.send', 'Send test message')"
    :loading="busy"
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
        name="to"
        :label="t('test.to', 'To')"
        required
      >
        <UInput
          v-model="state.to"
          placeholder="+4512345678"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="fromItems.length > 1"
        name="from"
        :label="t('test.from', 'From')"
        :description="t('test.fromHint', 'The provider\'s first number without a choice.')"
      >
        <USelect
          v-model="state.from"
          :items="fromItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="body"
        :label="t('test.body', 'Text')"
        required
      >
        <UTextarea
          v-model="state.body"
          :rows="3"
          class="w-full"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
