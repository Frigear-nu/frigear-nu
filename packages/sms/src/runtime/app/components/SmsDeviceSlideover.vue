<script setup lang="ts">
import * as z from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'
import type { SmsDeviceDto, SmsDeviceInput } from '../../../types'
import { reactive, useAction, useModuleT } from '#imports'

defineOptions({ name: 'SmsDeviceSlideover' })

/** Add a phone to pair, or edit one: its name, operation and channels. Closes with the saved phone, or `false`. */
const props = defineProps<{
  device?: SmsDeviceDto
  save: (input: SmsDeviceInput) => Promise<SmsDeviceDto>
}>()

const emit = defineEmits<{
  close: [value: SmsDeviceDto | false]
}>()

const t = useModuleT('sms')
const { busy, run } = useAction()

const schema = z.object({
  name: z.string().trim().min(1, t('phones.form.nameRequired', 'Name the phone.')).max(120),
  operationId: z.string().trim().max(120),
  notifySms: z.boolean(),
  inboxSms: z.boolean(),
  push: z.boolean(),
  wakeEmail: z.union([z.literal(''), z.email(t('phones.form.wakeEmailInvalid', 'An email address.'))]),
  number: z.string().trim().max(40),
})
type State = z.infer<typeof schema>

const state = reactive<State>({
  name: props.device?.name ?? '',
  operationId: props.device?.operationId ?? '',
  notifySms: props.device?.channels.notifySms ?? true,
  inboxSms: props.device?.channels.inboxSms ?? true,
  push: props.device?.channels.push ?? true,
  wakeEmail: props.device?.wakeEmail ?? '',
  number: '',
})
// iPhones send through a Shortcuts automation that an email wakes, and cannot tell their own number.
const ios = props.device?.platform === 'ios'
const formId = 'sms-device-form'

async function onSubmit(event: FormSubmitEvent<State>) {
  const value = event.data
  const saved = await run(() => props.save({
    name: value.name,
    operationId: value.operationId || null,
    channels: { notifySms: value.notifySms, inboxSms: value.inboxSms, push: value.push },
    ...(ios ? { wakeEmail: value.wakeEmail.trim() || null } : {}),
    ...(ios && value.number.trim() ? { number: value.number.trim() } : {}),
  }))
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    :title="device ? device.name : t('phones.form.createTitle', 'Add phone')"
    :description="device ? t('phones.form.editDescription', 'What this phone does for the server.') : t('phones.form.createDescription', 'A shared phone that sends and receives text messages. You get a pairing code next.')"
    :form-id="formId"
    :submit-label="device ? t('phones.form.save', 'Save phone') : t('phones.form.create', 'Add phone')"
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
        name="name"
        :label="t('phones.form.name', 'Name')"
        :description="t('phones.form.nameHint', 'Where it is or who carries it, e.g. “Info tent phone”.')"
        required
      >
        <UInput
          v-model="state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="operationId"
        :label="t('phones.form.operation', 'Operation')"
        :description="t('phones.form.operationHint', 'The operation id the phone serves; push notifications for it reach the phone.')"
      >
        <UInput
          v-model="state.operationId"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="notifySms"
        :description="t('phones.form.notifySmsHint', 'Routing may send notifications and other messages from its lines.')"
      >
        <USwitch
          v-model="state.notifySms"
          :label="t('phones.channels.notifySms', 'Sends notifications')"
        />
      </UFormField>
      <UFormField
        name="inboxSms"
        :description="t('phones.form.inboxSmsHint', 'Texts it receives become inbox threads, and replies go out from it.')"
      >
        <USwitch
          v-model="state.inboxSms"
          :label="t('phones.channels.inboxSms', 'Two-way inbox')"
        />
      </UFormField>
      <UFormField
        name="push"
        :description="t('phones.form.pushHint', 'Push notifications for its operation reach the phone itself.')"
      >
        <USwitch
          v-model="state.push"
          :label="t('phones.channels.push', 'Push to the phone')"
        />
      </UFormField>
      <template v-if="ios">
        <UFormField
          name="wakeEmail"
          :label="t('phones.form.wakeEmail', 'Wake-up email')"
          :description="t('phones.form.wakeEmailHint', 'An address the iPhone gets mail on. When messages wait, an email goes here, and the phone\'s Shortcuts automation sends them.')"
        >
          <UInput
            v-model="state.wakeEmail"
            type="email"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="number"
          :label="t('phones.form.iosNumber', 'Phone number')"
          :description="t('phones.form.iosNumberHint', 'iOS cannot tell its own number: type it, and the phone gets its line, switched on (it sends from its default line). Empty keeps the current one.')"
        >
          <UInput
            v-model="state.number"
            type="tel"
            placeholder="+4512345678"
            class="w-full"
          />
        </UFormField>
      </template>
    </UForm>
  </FormSlideover>
</template>
