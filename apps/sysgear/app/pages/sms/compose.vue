<script setup lang="ts">
import { z } from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'

// Write a text from this phone: queued on the server (`POST /api/sms/device/send`, so it is logged and replies land in
// the inbox thread of the line) and sent by this phone from the chosen line. iOS opens the compose sheet right away.
definePageMeta({ mobile: { titleKey: 'app.compose.title', largeTitle: false, back: true, tab: 'sms' } })

const { t } = useI18n()
const toast = useToast()
const showError = useErrorToast()
const device = useDevice()
const gateway = useGateway()

const lines = computed(() => device.state.value.numbers
  .filter(line => line.enabled && line.canSend)
  .map(line => ({ label: [line.label, line.number].filter(Boolean).join(' · ') || line.id, value: line.id })))

const schema = z.object({
  from: z.string().min(1, t('app.compose.errors.from')),
  to: z.string().trim().regex(/^\+?[\d\s()-]{6,20}$/, t('app.compose.errors.to')),
  body: z.string().trim().min(1, t('app.compose.errors.body')).max(1600, t('app.compose.errors.long')),
})
type Schema = z.output<typeof schema>

const form = reactive({ from: '', to: '', body: '' })
watchEffect(() => {
  if (!form.from && lines.value[0]) form.from = lines.value[0].value
})

// GSM-7 texts are 160 characters per SMS (153 when split), others (emoji, æøå are GSM) 70 (67).
const GSM = /^[\n\r !"#$%&'()*+,\-./0-9:;<=>?@A-Z_a-z¡£¤¥§¿ÄÅÆÇÉÑÖØÜßàäåæèéìñòöøùüΓΔΘΛΞΠΣΦΨΩ^{}\\[~\]|€]*$/
const segments = computed(() => {
  const length = form.body.length
  if (!length) return 0
  const gsm = GSM.test(form.body)
  const single = gsm ? 160 : 70
  const part = gsm ? 153 : 67
  return length <= single ? 1 : Math.ceil(length / part)
})

const sending = ref(false)
async function onSubmit(event: FormSubmitEvent<Schema>) {
  sending.value = true
  try {
    const to = event.data.to.replace(/[\s()-]/g, '')
    await device.send({ to, body: event.data.body, from: event.data.from })
    toast.add({ title: t('app.compose.queued', { to }), color: 'success', icon: 'i-lucide-send' })
    form.to = ''
    form.body = ''
    if (gateway.mode === 'native') void gateway.wake()
    if (gateway.mode === 'assisted') void gateway.sendWaiting()
  }
  catch (error) {
    showError(error, t('app.compose.errors.failed'))
  }
  finally {
    sending.value = false
  }
}

onTabEnter(() => void device.heartbeat().catch(() => undefined))
</script>

<template>
  <div class="flex flex-col gap-4">
    <UEmpty
      v-if="!lines.length"
      icon="i-lucide-sim-card"
      :title="t('app.compose.noLines.title')"
      :description="t('app.compose.noLines.description')"
      :actions="[{ label: t('app.compose.noLines.refresh'), color: 'neutral', variant: 'outline', icon: 'i-lucide-refresh-cw', onClick: () => void device.heartbeat().catch(() => undefined) }]"
    />
    <UForm
      v-else
      :schema="schema"
      :state="form"
      class="flex flex-col gap-4"
      data-compose-form
      @submit="onSubmit"
    >
      <UFormField
        name="from"
        :label="t('app.compose.from')"
        :description="t('app.compose.fromHint')"
      >
        <USelect
          v-model="form.from"
          :items="lines"
          size="lg"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="to"
        :label="t('app.compose.to')"
        :description="t('app.compose.toHint')"
      >
        <UInput
          v-model="form.to"
          type="tel"
          inputmode="tel"
          autocomplete="tel"
          placeholder="+45 12 34 56 78"
          size="lg"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="body"
        :label="t('app.compose.body')"
        :hint="t('app.compose.counter', { count: form.body.length, segments })"
      >
        <UTextarea
          v-model="form.body"
          :rows="6"
          autoresize
          size="lg"
          class="w-full"
        />
      </UFormField>
      <TooltipButton
        type="submit"
        :label="t('app.compose.send')"
        :tooltip="t('app.compose.sendTooltip')"
        icon="i-lucide-send"
        size="xl"
        block
        :loading="sending"
      />
    </UForm>
  </div>
</template>
