<script setup lang="ts">
import { smsApi } from '@frigear-nu/sms/api'

// iOS cannot hand an app the texts it receives. A Shortcuts personal automation can: "When I get a message" runs
// without asking (iOS 17 and later) and posts each text to this phone's inbound URL with its device token. This page
// walks the holder through it; copying the token needs an admin's unlock, as the token is the phone's credential.
definePageMeta({ mobile: { titleKey: 'app.shortcut.title', largeTitle: false, back: true, tab: 'settings' } })

const { t } = useI18n()
const toast = useToast()
const showError = useErrorToast()
const device = useDevice()
const unlock = useUnlock()

const url = computed(() => `${device.state.value.server ?? ''}${smsApi.device.inbound}`)
const lineNumber = computed(() => device.state.value.numbers.find(line => line.canReceive && line.number)?.number ?? '+45…')

const body = computed(() => JSON.stringify({
  from: `‹${t('app.shortcut.vars.sender')}›`,
  body: `‹${t('app.shortcut.vars.content')}›`,
  to: lineNumber.value,
  externalId: `‹${t('app.shortcut.vars.date')}› ‹${t('app.shortcut.vars.sender')}›`,
}, null, 2))

async function copy(text: string, title: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title, color: 'success', icon: 'i-lucide-clipboard-check' })
  }
  catch (error) {
    showError(error, t('app.shortcut.copyFailed'))
  }
}

const copying = ref(false)
async function copyToken() {
  copying.value = true
  try {
    await unlock.verify()
    const token = device.revealToken()
    if (token) await copy(`Bearer ${token}`, t('app.shortcut.tokenCopied'))
  }
  catch (error) {
    showError(error, t('app.shortcut.copyFailed'))
  }
  finally {
    copying.value = false
  }
}

const steps = computed(() => [
  { title: t('app.shortcut.steps.automation.title'), text: t('app.shortcut.steps.automation.text') },
  { title: t('app.shortcut.steps.trigger.title'), text: t('app.shortcut.steps.trigger.text') },
  { title: t('app.shortcut.steps.action.title'), text: t('app.shortcut.steps.action.text') },
  { title: t('app.shortcut.steps.headers.title'), text: t('app.shortcut.steps.headers.text') },
  { title: t('app.shortcut.steps.body.title'), text: t('app.shortcut.steps.body.text') },
  { title: t('app.shortcut.steps.test.title'), text: t('app.shortcut.steps.test.text') },
])
</script>

<template>
  <div class="flex flex-col gap-4">
    <UAlert
      color="info"
      variant="subtle"
      icon="i-lucide-info"
      :title="t('app.shortcut.limitsTitle')"
      :description="t('app.shortcut.limits')"
    />

    <ol class="flex flex-col gap-3">
      <li
        v-for="(step, index) in steps"
        :key="step.title"
        class="flex gap-3"
      >
        <span class="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
          {{ index + 1 }}
        </span>
        <div class="min-w-0 pt-0.5">
          <p class="font-medium">
            {{ step.title }}
          </p>
          <p class="text-sm text-muted">
            {{ step.text }}
          </p>
        </div>
      </li>
    </ol>

    <UCard :ui="{ body: 'flex flex-col gap-3' }">
      <UFormField :label="t('app.shortcut.url')">
        <div class="flex gap-2">
          <UInput
            :model-value="url"
            readonly
            class="w-full font-mono"
          />
          <TooltipButton
            icon="i-lucide-copy"
            color="neutral"
            variant="outline"
            :aria-label="t('app.shortcut.copyUrl')"
            :tooltip="t('app.shortcut.copyUrl')"
            @click="copy(url, t('app.shortcut.urlCopied'))"
          />
        </div>
      </UFormField>
      <UFormField
        :label="t('app.shortcut.json')"
        :description="t('app.shortcut.jsonHint')"
      >
        <pre class="overflow-x-auto rounded-md bg-elevated p-3 text-xs">{{ body }}</pre>
      </UFormField>
      <UFormField
        :label="t('app.shortcut.token')"
        :description="unlock.unlocked.value ? t('app.shortcut.tokenHint') : t('app.shortcut.tokenLocked')"
      >
        <TooltipButton
          :label="t('app.shortcut.copyToken')"
          :tooltip="t('app.shortcut.copyTokenTooltip')"
          icon="i-lucide-key-round"
          color="neutral"
          variant="outline"
          block
          :disabled="!unlock.unlocked.value"
          :loading="copying"
          @click="copyToken"
        />
      </UFormField>
    </UCard>
  </div>
</template>
