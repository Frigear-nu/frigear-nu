<script setup lang="ts">
import type { ShortcutBlock } from '~/components/ShortcutGuide.vue'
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

// The finished automations, as the Shortcuts editor shows them. Sysgear's own actions keep their English names on
// every phone (`SysgearIntents.swift`), the rest follow the phone's language.
// A block's line keeps its `{name}` markers for the pills (vue-i18n would fill them in).
function line(key: string, ...names: string[]) {
  return t(`app.shortcut.picture.${key}`, Object.fromEntries(names.map(name => [name, `{${name}}`])))
}
const runSettings = computed(() => [
  { label: t('app.shortcut.picture.runImmediately'), on: true },
  { label: t('app.shortcut.picture.notifyWhenRun'), on: false },
])
// Sysgear's actions: the app's green tile. The pills are what Shortcuts shows after you hold a field and pick the
// variable (the repeat arrows mark a Repeat Item property).
const SYSGEAR_ICON = 'i-lucide-message-square-dot'
const item = (label: string) => ({ label, icon: 'i-lucide-repeat' })
const sendBlocks = computed((): ShortcutBlock[] => [
  {
    step: 1,
    icon: 'i-lucide-mail',
    tone: 'mail',
    text: line('send.trigger', 'sender', 'subject'),
    tokens: { sender: t('app.shortcut.picture.send.sender'), subject: SMS_WAKE_EMAIL_SUBJECT },
    settings: runSettings.value,
  },
  { step: 2, icon: SYSGEAR_ICON, tone: 'sysgear', text: 'Get Waiting Texts', settings: [{ label: 'Limit', value: '10' }] },
  {
    step: 3,
    icon: 'i-lucide-repeat',
    tone: 'control',
    text: line('send.repeat', 'list'),
    tokens: { list: { label: 'Get Waiting Texts', icon: SYSGEAR_ICON, tone: 'sysgear' } },
  },
  {
    step: 4,
    icon: 'i-lucide-message-circle',
    tone: 'message',
    text: line('send.message', 'body', 'to'),
    tokens: { body: item('Body'), to: item('To') },
    indent: true,
  },
  {
    step: 5,
    icon: SYSGEAR_ICON,
    tone: 'sysgear',
    text: 'Mark {id} as sent',
    tokens: { id: item('Message ID') },
    indent: true,
  },
  { icon: 'i-lucide-repeat', tone: 'control', text: t('app.shortcut.picture.send.endRepeat') },
])
const receiveBlocks = computed((): ShortcutBlock[] => [
  {
    step: 1,
    icon: 'i-lucide-message-circle',
    tone: 'message',
    text: line('receive.trigger', 'sender'),
    tokens: { sender: t('app.shortcut.picture.receive.anyone') },
    settings: runSettings.value,
  },
  {
    step: '2–3',
    icon: SYSGEAR_ICON,
    tone: 'sysgear',
    text: 'Report text from {sender} with {content}',
    tokens: {
      sender: { label: t('app.shortcut.picture.receive.senderField'), icon: 'i-lucide-workflow' },
      content: { label: t('app.shortcut.picture.receive.contentField'), icon: 'i-lucide-workflow' },
    },
  },
])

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
      :blocks="sendBlocks"
      :picture-label="t('app.shortcut.picture.label')"
      :picture-tip="t('app.shortcut.picture.holdTip')"
    />

    <ShortcutGuide
      data-shortcut-receive
      :title="t('app.shortcut.receive.title')"
      :description="t('app.shortcut.receive.description')"
      icon="i-lucide-message-square-text"
      :steps="receiveSteps"
      :blocks="receiveBlocks"
      :picture-label="t('app.shortcut.picture.label')"
      :picture-tip="t('app.shortcut.picture.receiveTip')"
    />
  </div>
</template>
