<script setup lang="ts">
import { parsePairPayload } from '~/utils/pair-payload'
import type { PairPayloadError } from '~/utils/pair-payload'
import { AdminSignInError } from '~/composables/useAdminSignIn'

// An unpaired phone's only screen. Two ways in: scan the pairing QR an admin shows in the website's admin (SMS →
// Phones → Pair), or "Sign in as admin" on the phone, which adds it as a new phone with the name typed here. Either
// way the phone keeps only its own device token; the admin is signed out again right after.
definePageMeta({ mobile: { titleKey: 'app.pair.title', tabBar: false, largeTitle: true, back: false } })

const { t } = useI18n()
const route = useRoute()
const toast = useToast()
const showError = useErrorToast()
const device = useDevice()
const admin = useAdminSignIn()

const name = ref(typeof route.query.name === 'string' ? route.query.name : t('app.pair.defaultName'))
const busy = ref<'code' | null>(null)

const qrErrors: Record<PairPayloadError, string> = {
  not_json: t('app.pair.errors.notPairing'),
  not_pairing: t('app.pair.errors.notPairing'),
  bad_server: t('app.pair.errors.badServer'),
  bad_code: t('app.pair.errors.notPairing'),
  bad_purpose: t('app.pair.errors.notPairing'),
  wrong_purpose: t('app.pair.errors.unlockCode'),
}

async function done(deviceName: string) {
  toast.add({ title: t('app.pair.paired', { name: deviceName }), color: 'success', icon: 'i-lucide-circle-check' })
  await navigateTo('/', { replace: true })
  void useSysgearStart()
}

async function onScan(text: string) {
  const parsed = parsePairPayload(text, 'pair')
  if (!parsed.ok) {
    toast.add({ title: t('app.pair.errors.title'), description: qrErrors[parsed.error], color: 'error', icon: 'i-lucide-triangle-alert' })
    return
  }
  busy.value = 'code'
  try {
    const result = await device.pairWithCode(parsed.payload.server, parsed.payload.code)
    await done(result.device.name)
  }
  catch (error) {
    showError(error, t('app.pair.errors.failed'))
  }
  finally {
    busy.value = null
  }
}

// "Sign in as admin": the sheet opens, and the sign-in comes back here as `?admin=pair&name=…`. Then pair with the
// access token, and the admin is signed out. A closed sheet, a failed sign-in or a timeout shows an error.
const adminSignIn = admin.onReturn('pair', {
  async finish() {
    const phoneName = (typeof route.query.name === 'string' ? route.query.name : '').trim() || t('app.pair.defaultName')
    try {
      const result = await admin.run((accessToken, server) => device.pairAsAdmin(server, accessToken, phoneName))
      await done(result.device.name)
    }
    catch (error) {
      const status = (error as { statusCode?: number }).statusCode
      showError(error, status === 403 ? t('app.pair.errors.notAdmin') : error instanceof AdminSignInError ? t(`app.signIn.${error.reason}`) : t('app.pair.errors.failed'))
      await navigateTo('/pair', { replace: true })
    }
  },
  failed: error => toast.add({ title: t('app.pair.errors.signIn'), description: t(`app.signIn.${error.reason}`), color: 'error', icon: 'i-lucide-triangle-alert' }),
})

function signInAsAdmin() {
  const phoneName = name.value.trim()
  if (phoneName) void adminSignIn.begin('/pair', { name: phoneName })
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-col items-center gap-2 py-4 text-center">
      <div class="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <UIcon
          name="i-lucide-radio-tower"
          class="size-7"
        />
      </div>
      <p class="text-muted">
        {{ t('app.pair.intro') }}
      </p>
    </div>

    <UCard>
      <div class="flex flex-col gap-3">
        <div>
          <h2 class="font-semibold">
            {{ t('app.pair.qr.title') }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('app.pair.qr.description') }}
          </p>
        </div>
        <QrScanButton
          :label="t('app.pair.qr.scan')"
          :loading="busy === 'code'"
          data-pair-scan
          @detect="onScan"
        />
      </div>
    </UCard>

    <UCard>
      <div class="flex flex-col gap-3">
        <div>
          <h2 class="font-semibold">
            {{ t('app.pair.admin.title') }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('app.pair.admin.description') }}
          </p>
        </div>
        <UFormField
          :label="t('app.pair.admin.name')"
          :description="t('app.pair.admin.nameHint')"
          required
        >
          <UInput
            v-model="name"
            class="w-full"
            size="lg"
            maxlength="120"
          />
        </UFormField>
        <UButton
          :label="t('app.pair.admin.signIn')"
          icon="i-lucide-shield-check"
          color="neutral"
          variant="outline"
          size="xl"
          block
          :disabled="!name.trim()"
          :loading="adminSignIn.busy.value"
          data-pair-admin
          @click="signInAsAdmin"
        />
      </div>
    </UCard>

    <p class="px-2 text-center text-xs text-muted">
      {{ t('app.pair.footer') }}
    </p>
  </div>
</template>
