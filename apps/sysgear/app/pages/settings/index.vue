<script setup lang="ts">
import type { SmsDeviceChannels } from '@frigear-nu/sms'
import { Preferences } from '@capacitor/preferences'
import { UnlockFailure } from '~/composables/useUnlock'
import { AdminSignInError } from '~/composables/useAdminSignIn'

// Settings. Crew hold the phone, so what it offers (channels) and unpairing are locked: an admin unlocks with an
// unlock QR from the admin (SMS → Phones → Unlock) or by signing in here; neither is kept. The language is anyone's.
const { t, locale, setLocale } = useI18n()
const toast = useToast()
const showError = useErrorToast()
const device = useDevice()
const gateway = useGateway()
const unlock = useUnlock()
const admin = useAdminSignIn()
const native = useNative()

const state = device.state
const busy = ref<'qr' | 'save' | 'unpair' | null>(null)

const channels = reactive<SmsDeviceChannels>({ notifySms: false, inboxSms: false, push: false })
const syncChannels = () => Object.assign(channels, state.value.device?.channels ?? {})
watch(() => state.value.device?.channels, syncChannels, { immediate: true })
const changed = computed(() => (Object.keys(channels) as (keyof SmsDeviceChannels)[]).some(key => channels[key] !== state.value.device?.channels[key]))

const channelRows: { key: keyof SmsDeviceChannels, icon: string }[] = [
  { key: 'notifySms', icon: 'i-lucide-bell-ring' },
  { key: 'inboxSms', icon: 'i-lucide-inbox' },
  { key: 'push', icon: 'i-lucide-smartphone' },
]

const unlockErrors: Record<string, string> = {
  wrong_server: t('app.settings.unlock.errors.wrongServer'),
  not_unlock_code: t('app.settings.unlock.errors.notUnlock'),
  invalid_qr: t('app.settings.unlock.errors.invalid'),
  needs_code: t('app.settings.unlock.errors.needsCode'),
}
function fail(error: unknown, title: string) {
  if (error instanceof UnlockFailure) toast.add({ title, description: unlockErrors[error.reason], color: 'error', icon: 'i-lucide-lock' })
  else showError(error, title)
}

function onUnlockScan(text: string) {
  try {
    unlock.fromQr(text)
    toast.add({ title: t('app.settings.unlock.done'), color: 'success', icon: 'i-lucide-lock-open' })
  }
  catch (error) {
    fail(error, t('app.settings.unlock.errors.title'))
  }
}

// "Sign in as admin" to unlock: the sign-in comes back as `?admin=unlock`, gets an unlock code for this phone, and
// the admin is signed out. A closed sheet, a failed sign-in or a timeout shows an error.
const adminSignIn = admin.onReturn('unlock', {
  async finish() {
    try {
      await admin.run((accessToken, server) => unlock.fromAdmin(accessToken, server))
      toast.add({ title: t('app.settings.unlock.done'), color: 'success', icon: 'i-lucide-lock-open' })
    }
    catch (error) {
      fail(error instanceof AdminSignInError ? new Error(t(`app.signIn.${error.reason}`)) : error, t('app.settings.unlock.errors.title'))
    }
    finally {
      await navigateTo('/settings', { replace: true })
    }
  },
  failed: error => toast.add({ title: t('app.settings.unlock.errors.title'), description: t(`app.signIn.${error.reason}`), color: 'error', icon: 'i-lucide-lock' }),
})

function unlockAsAdmin() {
  void adminSignIn.begin('/settings')
}

async function saveChannels() {
  busy.value = 'save'
  try {
    await unlock.saveChannels({ ...channels })
    toast.add({ title: t('app.settings.channels.saved', { name: state.value.device?.name ?? '' }), color: 'success', icon: 'i-lucide-check' })
  }
  catch (error) {
    syncChannels()
    fail(error, t('app.settings.channels.failed'))
  }
  finally {
    busy.value = null
  }
}

async function unpair() {
  const confirmed = await native.confirm({
    title: t('app.settings.unpair.confirmTitle'),
    description: t('app.settings.unpair.confirmDescription'),
    confirmLabel: t('app.settings.unpair.action'),
    destructive: true,
  })
  if (!confirmed) return
  busy.value = 'unpair'
  try {
    await unlock.verify()
    await device.forget()
    unlock.lock()
    await navigateTo('/pair', { replace: true })
  }
  catch (error) {
    fail(error, t('app.settings.unpair.failed'))
  }
  finally {
    busy.value = null
  }
}

async function restartGateway() {
  try {
    await gateway.start()
    toast.add({ title: t('app.settings.gateway.restarted'), color: 'success', icon: 'i-lucide-radio-tower' })
  }
  catch (error) {
    showError(error, t('app.status.gateway.startFailed'))
  }
}

const languages = [{ label: 'Dansk', value: 'da' }, { label: 'English', value: 'en' }]
async function changeLanguage(value: string) {
  if (value !== 'da' && value !== 'en') return
  await setLocale(value)
  await Preferences.set({ key: 'sysgear.locale', value })
}

onMounted(() => void gateway.refreshStatus().catch(() => undefined))
</script>

<template>
  <div class="flex flex-col gap-4">
    <UCard data-settings-lock>
      <div class="flex flex-col gap-3">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="font-semibold">
              {{ unlock.unlocked.value ? t('app.settings.unlock.unlockedTitle') : t('app.settings.unlock.lockedTitle') }}
            </h2>
            <p class="text-sm text-muted">
              {{ unlock.unlocked.value ? t('app.settings.unlock.unlockedDescription') : t('app.settings.unlock.lockedDescription') }}
            </p>
          </div>
          <UIcon
            :name="unlock.unlocked.value ? 'i-lucide-lock-open' : 'i-lucide-lock'"
            class="size-6 shrink-0"
            :class="unlock.unlocked.value ? 'text-success' : 'text-muted'"
          />
        </div>
        <template v-if="!unlock.unlocked.value">
          <QrScanButton
            :label="t('app.settings.unlock.scan')"
            :loading="busy === 'qr'"
            @detect="onUnlockScan"
          />
          <UButton
            :label="t('app.settings.unlock.signIn')"
            icon="i-lucide-shield-check"
            color="neutral"
            variant="outline"
            size="lg"
            block
            :loading="adminSignIn.busy.value"
            @click="unlockAsAdmin"
          />
        </template>
        <UButton
          v-else
          :label="t('app.settings.unlock.lock')"
          icon="i-lucide-lock"
          color="neutral"
          variant="outline"
          block
          @click="unlock.lock()"
        />
      </div>
    </UCard>

    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <template #header>
        <h2 class="font-semibold">
          {{ t('app.settings.channels.title') }}
        </h2>
        <p class="text-sm text-muted">
          {{ t('app.settings.channels.description') }}
        </p>
      </template>
      <div class="divide-y divide-default">
        <label
          v-for="row in channelRows"
          :key="row.key"
          class="flex items-center gap-3 px-4 py-3"
        >
          <UIcon
            :name="row.icon"
            class="size-5 shrink-0 text-muted"
          />
          <span class="min-w-0 flex-1">
            <span class="block font-medium">{{ t(`app.settings.channels.${row.key}.label`) }}</span>
            <span class="block text-sm text-muted">{{ t(`app.settings.channels.${row.key}.hint`) }}</span>
          </span>
          <USwitch
            v-model="channels[row.key]"
            :disabled="!unlock.hasCode.value"
          />
        </label>
      </div>
      <template
        v-if="unlock.unlocked.value"
        #footer
      >
        <p
          v-if="!unlock.hasCode.value"
          class="mb-3 text-sm text-muted"
        >
          {{ t('app.settings.channels.needsUnlock') }}
        </p>
        <TooltipButton
          :kbds="['meta', 'enter']"
          :label="t('app.settings.channels.save')"
          icon="i-lucide-save"
          block
          :disabled="!changed || !unlock.hasCode.value"
          :loading="busy === 'save'"
          @click="saveChannels"
        />
      </template>
    </UCard>

    <UCard
      v-if="gateway.mode === 'native'"
      :ui="{ body: 'flex flex-col gap-3' }"
    >
      <div class="flex items-center justify-between gap-3">
        <div>
          <h2 class="font-semibold">
            {{ t('app.settings.gateway.title') }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('app.settings.gateway.description') }}
          </p>
        </div>
        <StatusBadge
          :status="gateway.status.value?.running ? 'active' : 'inactive'"
          :label="gateway.status.value?.running ? t('app.settings.gateway.running') : t('app.settings.gateway.stopped')"
        />
      </div>
      <UButton
        :label="t('app.settings.gateway.restart')"
        icon="i-lucide-rotate-cw"
        color="neutral"
        variant="outline"
        block
        @click="restartGateway"
      />
    </UCard>

    <UButton
      v-if="gateway.mode !== 'native'"
      :label="t('app.settings.shortcutLink')"
      to="/settings/ios-shortcut"
      icon="i-lucide-workflow"
      color="neutral"
      variant="outline"
      size="lg"
      trailing-icon="i-lucide-chevron-right"
      block
    />

    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <template #header>
        <h2 class="font-semibold">
          {{ t('app.settings.phone.title') }}
        </h2>
      </template>
      <dl class="divide-y divide-default text-sm">
        <div class="flex justify-between gap-3 px-4 py-2.5">
          <dt class="text-muted">
            {{ t('app.settings.phone.name') }}
          </dt>
          <dd class="truncate font-medium">
            {{ state.device?.name ?? '–' }}
          </dd>
        </div>
        <div class="flex justify-between gap-3 px-4 py-2.5">
          <dt class="text-muted">
            {{ t('app.settings.phone.server') }}
          </dt>
          <dd class="truncate font-medium">
            {{ state.server }}
          </dd>
        </div>
        <div class="flex justify-between gap-3 px-4 py-2.5">
          <dt class="text-muted">
            {{ t('app.settings.phone.id') }}
          </dt>
          <dd class="truncate font-mono text-xs">
            {{ state.deviceId }}
          </dd>
        </div>
        <div class="flex items-center justify-between gap-3 px-4 py-2">
          <dt class="text-muted">
            {{ t('app.settings.language') }}
          </dt>
          <dd>
            <USelect
              :model-value="locale"
              :items="languages"
              size="sm"
              class="w-32"
              @update:model-value="changeLanguage"
            />
          </dd>
        </div>
      </dl>
    </UCard>

    <TooltipButton
      :label="t('app.settings.unpair.action')"
      :tooltip="t('app.settings.unpair.tooltip')"
      icon="i-lucide-trash-2"
      color="error"
      variant="soft"
      size="lg"
      block
      :disabled="!unlock.unlocked.value"
      :loading="busy === 'unpair'"
      @click="unpair"
    />
  </div>
</template>
