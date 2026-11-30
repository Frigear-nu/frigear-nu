<script setup lang="ts">
import { SMS_WAKE_EMAIL_SUBJECT } from '~/utils/shortcuts'
import { SysgearSms } from '~/utils/sysgear-native'

// iPhones: no app may send or read texts on its own, but Shortcuts personal automations can (iOS 17 and later, "Run
// Immediately"). Two are made by hand on each phone, from the app's own actions (`ios/App/App/SysgearIntents.swift`):
// - Send: "When I get an email" (the server's wake-up email) → Get Waiting Texts → Send Message for each → Mark Text Sent.
// - Receive: "When I get a message" → Report Text to Sysgear.
// The actions read the pairing from the Keychain, so the device token never goes into a shortcut.
definePageMeta({ mobile: { titleKey: 'app.shortcut.title', largeTitle: false, back: true, tab: 'settings' } })

const { t } = useI18n()
const showError = useErrorToast()
const { isIos } = useCapacitor()

const sendSteps = computed(() => (['trigger', 'get', 'repeat', 'message', 'mark', 'test'] as const)
  .map(key => ({ title: t(`app.shortcut.send.steps.${key}.title`), text: t(`app.shortcut.send.steps.${key}.text`, { subject: SMS_WAKE_EMAIL_SUBJECT }) })))
const receiveSteps = computed(() => (['trigger', 'action', 'fields', 'test'] as const)
  .map(key => ({ title: t(`app.shortcut.receive.steps.${key}.title`), text: t(`app.shortcut.receive.steps.${key}.text`) })))

async function openShortcuts() {
  try {
    await SysgearSms.openShortcuts()
  }
  catch (error) {
    showError(error, t('app.shortcut.openFailed'))
  }
}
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

    <UCard :ui="{ body: 'flex flex-col gap-3' }">
      <p class="flex items-start gap-2 text-sm text-muted">
        <UIcon
          name="i-lucide-shield-check"
          class="mt-0.5 size-4 shrink-0 text-success"
        />
        {{ t('app.shortcut.safe') }}
      </p>
      <TooltipButton
        v-if="isIos"
        :label="t('app.shortcut.open')"
        :tooltip="t('app.shortcut.openTooltip')"
        icon="i-lucide-square-arrow-out-up-right"
        block
        @click="openShortcuts"
      />
    </UCard>

    <ShortcutGuide
      data-shortcut-send
      :title="t('app.shortcut.send.title')"
      :description="t('app.shortcut.send.description')"
      icon="i-lucide-send"
      :steps="sendSteps"
    />

    <ShortcutGuide
      data-shortcut-receive
      :title="t('app.shortcut.receive.title')"
      :description="t('app.shortcut.receive.description')"
      icon="i-lucide-message-square-text"
      :steps="receiveSteps"
    />
  </div>
</template>
