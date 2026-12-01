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

const { t, loadLocaleMessages } = useI18n()
const showError = useErrorToast()
const { isIos } = useCapacitor()

// Shortcuts names its actions and fields in the iPhone's language, which need not be the app's: the guide below the
// header follows the language picked here, starting from the phone's own.
const guideLocale = ref<'da' | 'en'>(import.meta.client && navigator.language.toLowerCase().startsWith('da') ? 'da' : 'en')
// Only the app's language is loaded at start; the other one is fetched when picked.
// vue-i18n does not redraw a `t` call for another locale when its messages arrive, so `loaded` does.
const loaded = ref<string[]>([])
watch(guideLocale, async (value) => {
  await loadLocaleMessages(value)
  if (!loaded.value.includes(value)) loaded.value = [...loaded.value, value]
}, { immediate: true })
const guideLocales = [{ label: 'Dansk', value: 'da' }, { label: 'English', value: 'en' }]
function gt(key: string, params: Record<string, unknown> = {}) {
  if (!loaded.value.includes(guideLocale.value)) return ''
  return t(`app.shortcut.${key}`, params, { locale: guideLocale.value })
}

const sendSteps = computed(() => (['trigger', 'get', 'repeat', 'message', 'mark', 'test'] as const)
  .map(key => ({ title: gt(`send.steps.${key}.title`), text: gt(`send.steps.${key}.text`, { subject: SMS_WAKE_EMAIL_SUBJECT }) })))
const receiveSteps = computed(() => (['trigger', 'action', 'fields', 'test'] as const)
  .map(key => ({ title: gt(`receive.steps.${key}.title`), text: gt(`receive.steps.${key}.text`) })))

// The finished automations, as the Shortcuts editor shows them. Sysgear's own actions keep their English names on
// every phone (`SysgearIntents.swift`), the rest follow the phone's language.
// A block's line keeps its `{name}` markers for the pills (vue-i18n would fill them in).
function line(key: string, ...names: string[]) {
  return gt(`picture.${key}`, Object.fromEntries(names.map(name => [name, `{${name}}`])))
}
// Sysgear's actions: the app's green tile. The pills are what Shortcuts shows after you hold a field and pick the
// variable (the repeat arrows mark a Repeat Item property).
const SYSGEAR_ICON = 'i-lucide-message-square-dot'
const item = (label: string) => ({ label, icon: 'i-lucide-repeat' })
const sendBlocks = computed((): ShortcutBlock[] => [
  {
    step: 1,
    icon: 'i-lucide-mail',
    tone: 'trigger',
    text: gt('picture.send.trigger'),
    more: true,
    filters: [{ text: line('subjectContains', 'field', 'value'), tokens: { field: gt('picture.subject'), value: SMS_WAKE_EMAIL_SUBJECT } }],
    addFilter: gt('picture.addFilter'),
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
    more: true,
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
  { icon: 'i-lucide-repeat', tone: 'control', text: gt('picture.send.endRepeat') },
])
const receiveBlocks = computed((): ShortcutBlock[] => [
  {
    step: 1,
    icon: 'i-lucide-message-circle',
    tone: 'message',
    text: gt('picture.receive.trigger'),
    more: true,
    addFilter: gt('picture.addFilter'),
  },
  {
    step: '2–3',
    icon: SYSGEAR_ICON,
    tone: 'sysgear',
    text: 'Report text from {sender} with {content}',
    tokens: {
      sender: { label: gt('picture.receive.senderField'), icon: 'i-lucide-workflow' },
      content: { label: gt('picture.receive.contentField'), icon: 'i-lucide-workflow' },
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

    <div class="flex items-center justify-between gap-3 px-1">
      <p class="text-sm text-muted">
        {{ t('app.shortcut.guideLanguage') }}
      </p>
      <UTabs
        v-model="guideLocale"
        :items="guideLocales"
        :content="false"
        size="xs"
        data-shortcut-language
      />
    </div>

    <ShortcutGuide
      data-shortcut-send
      :title="gt('send.title')"
      :description="gt('send.description')"
      icon="i-lucide-send"
      :steps="sendSteps"
      :blocks="sendBlocks"
      :picture-label="gt('picture.label')"
      :picture-tip="gt('picture.holdTip')"
    />

    <ShortcutGuide
      data-shortcut-receive
      :title="gt('receive.title')"
      :description="gt('receive.description')"
      icon="i-lucide-message-square-text"
      :steps="receiveSteps"
      :blocks="receiveBlocks"
      :picture-label="gt('picture.label')"
      :picture-tip="gt('picture.receiveTip')"
    />
  </div>
</template>
