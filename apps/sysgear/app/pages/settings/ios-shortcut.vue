<script setup lang="ts">
import { smsApi } from '@frigear-nu/sms/api'
import { SMS_WAKE_EMAIL_SUBJECT } from '~/utils/shortcuts'

// iPhones: no app may send or read texts on its own, but Shortcuts personal automations can (iOS 17 and later, "Run
// Immediately"). Two are built by hand on each phone:
// - Send: "When I get an email" (the server's wake-up email) → claim the outbox → Send Message for each → report.
// - Receive: "When I get a message" → post it to the inbound URL.
// Both call the server with the phone's device token. It stays hidden until tapped, and needs an admin's unlock.
definePageMeta({ mobile: { titleKey: 'app.shortcut.title', largeTitle: false, back: true, tab: 'settings' } })

const { t } = useI18n()
const toast = useToast()
const showError = useErrorToast()
const device = useDevice()
const unlock = useUnlock()

const server = computed(() => device.state.value.server ?? '')
const urls = computed(() => ({
  claim: `${server.value}${smsApi.device.claim}`,
  result: `${server.value}${smsApi.device.result('ID').replace('ID', `‹${t('app.shortcut.vars.itemId')}›`)}`,
  inbound: `${server.value}${smsApi.device.inbound}`,
}))
const lineNumber = computed(() => device.state.value.numbers.find(line => line.canReceive && line.number)?.number ?? '+45…')

const inboundBody = computed(() => JSON.stringify({
  from: `‹${t('app.shortcut.vars.sender')}›`,
  body: `‹${t('app.shortcut.vars.content')}›`,
  to: lineNumber.value,
  externalId: `‹${t('app.shortcut.vars.date')}› ‹${t('app.shortcut.vars.sender')}›`,
}, null, 2))

const sendSteps = computed(() => (['trigger', 'claim', 'repeat', 'message', 'result', 'test'] as const)
  .map(key => ({ title: t(`app.shortcut.send.steps.${key}.title`), text: t(`app.shortcut.send.steps.${key}.text`, { subject: SMS_WAKE_EMAIL_SUBJECT }) })))
const receiveSteps = computed(() => (['trigger', 'action', 'body', 'test'] as const)
  .map(key => ({ title: t(`app.shortcut.receive.steps.${key}.title`), text: t(`app.shortcut.receive.steps.${key}.text`) })))

async function copy(text: string, title: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title, color: 'success', icon: 'i-lucide-clipboard-check' })
  }
  catch (error) {
    showError(error, t('app.shortcut.copyFailed'))
  }
}

// The token: hidden until tapped, and only after an admin unlocked the settings (it is the phone's credential).
const shownToken = ref<string | null>(null)
const revealing = ref(false)
async function toggleToken() {
  if (shownToken.value) {
    shownToken.value = null
    return
  }
  revealing.value = true
  try {
    await unlock.verify()
    shownToken.value = device.revealToken()
  }
  catch (error) {
    showError(error, t('app.shortcut.tokenFailed'))
  }
  finally {
    revealing.value = false
  }
}
async function copyToken() {
  revealing.value = true
  try {
    await unlock.verify()
    const token = device.revealToken()
    if (token) await copy(`Bearer ${token}`, t('app.shortcut.tokenCopied'))
  }
  catch (error) {
    showError(error, t('app.shortcut.tokenFailed'))
  }
  finally {
    revealing.value = false
  }
}
onBeforeUnmount(() => (shownToken.value = null))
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

    <UCard
      :ui="{ body: 'flex flex-col gap-3' }"
      data-shortcut-token
    >
      <div>
        <h2 class="font-semibold">
          {{ t('app.shortcut.token') }}
        </h2>
        <p class="text-sm text-muted">
          {{ unlock.unlocked.value ? t('app.shortcut.tokenHint') : t('app.shortcut.tokenLocked') }}
        </p>
      </div>
      <code
        class="block rounded-md bg-elevated p-3 font-mono text-xs break-all"
        :class="shownToken ? '' : 'text-muted'"
      >Bearer {{ shownToken ?? '••••••••••••••••••••••••••••••••••••••••' }}</code>
      <div class="grid grid-cols-2 gap-2">
        <UButton
          :label="shownToken ? t('app.shortcut.hideToken') : t('app.shortcut.showToken')"
          :icon="shownToken ? 'i-lucide-eye-off' : 'i-lucide-eye'"
          color="neutral"
          variant="outline"
          block
          :disabled="!unlock.unlocked.value"
          :loading="revealing"
          @click="toggleToken"
        />
        <TooltipButton
          :label="t('app.shortcut.copyToken')"
          :tooltip="t('app.shortcut.copyTokenTooltip')"
          icon="i-lucide-key-round"
          color="neutral"
          variant="outline"
          block
          :disabled="!unlock.unlocked.value"
          :loading="revealing"
          @click="copyToken"
        />
      </div>
    </UCard>

    <ShortcutGuide
      data-shortcut-send
      :title="t('app.shortcut.send.title')"
      :description="t('app.shortcut.send.description')"
      icon="i-lucide-send"
      :steps="sendSteps"
    >
      <ShortcutUrl
        :label="t('app.shortcut.send.claimUrl')"
        :value="urls.claim"
        @copy="copy(urls.claim, t('app.shortcut.urlCopied'))"
      />
      <ShortcutUrl
        :label="t('app.shortcut.send.resultUrl')"
        :value="urls.result"
        @copy="copy(urls.result, t('app.shortcut.urlCopied'))"
      />
      <UFormField
        :label="t('app.shortcut.json')"
        :description="t('app.shortcut.send.jsonHint')"
      >
        <pre class="overflow-x-auto rounded-md bg-elevated p-3 text-xs">{"status": "sent"}</pre>
      </UFormField>
    </ShortcutGuide>

    <ShortcutGuide
      data-shortcut-receive
      :title="t('app.shortcut.receive.title')"
      :description="t('app.shortcut.receive.description')"
      icon="i-lucide-message-square-text"
      :steps="receiveSteps"
    >
      <ShortcutUrl
        :label="t('app.shortcut.receive.url')"
        :value="urls.inbound"
        @copy="copy(urls.inbound, t('app.shortcut.urlCopied'))"
      />
      <UFormField
        :label="t('app.shortcut.json')"
        :description="t('app.shortcut.jsonHint')"
      >
        <pre class="overflow-x-auto rounded-md bg-elevated p-3 text-xs">{{ inboundBody }}</pre>
      </UFormField>
    </ShortcutGuide>
  </div>
</template>
