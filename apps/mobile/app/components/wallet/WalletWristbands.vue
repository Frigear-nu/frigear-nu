<script setup lang="ts">
import { operationsApi } from '@frigear-nu/operations/api'
import type { MyOperationWristbandDto, OperationWristbandRegisterOption } from '@frigear-nu/operations/utils'
import { translate } from '@frigear-nu/ui/translated'

// The user's festival wristbands (`GET /api/operations/me/wristbands` on the website), and "Add wristband" while a
// current operation they take part in has none of theirs yet (`GET .../me/wristbands/register`). Shown only to people
// with a band or an operation to add one for: most users have neither. A token from before the `wristbands` scope gets
// 403 `insufficient_scope`: the card then asks them to sign in again, which requests the scope.
const { t, locale } = useI18n()
const { login, signingIn } = useAuth()
const route = useRoute()
const format = useFormat()
const localePath = useLocalePath()

const [bands, options] = await Promise.all([
  useFetch<MyOperationWristbandDto[]>(operationsApi.me.wristbands, { key: 'wallet-wristbands', default: () => [] }),
  useFetch<OperationWristbandRegisterOption[]>(operationsApi.me.wristbandRegister, { key: 'wallet-wristband-register', default: () => [] }),
])

const forbidden = (error: unknown) => {
  const value = error as { statusCode?: number } | null
  return value?.statusCode === 401 || value?.statusCode === 403
}
const missingScope = (error: unknown) =>
  (error as { data?: { data?: { code?: unknown } } } | null)?.data?.data?.code === 'insufficient_scope'
const needsSignIn = computed(() => [bands.error.value, options.error.value].some(missingScope))
const error = computed(() => [bands.error.value, options.error.value].find(item => item && !forbidden(item)) ?? null)
const canAdd = computed(() => (options.data.value ?? []).some(option => !option.myWristband))
const rows = computed(() => (bands.data.value ?? []).map(band => ({
  id: band.id,
  operation: translate(band.operation.name, locale.value),
  number: band.number,
  chip: band.nfcUidLast4,
  when: band.operation.endsAt
    ? `${format.date(band.operation.startsAt)} – ${format.date(band.operation.endsAt)}`
    : format.date(band.operation.startsAt),
})))
const visible = computed(() => needsSignIn.value || !!error.value || rows.value.length > 0 || canAdd.value)
const loading = computed(() => (bands.status.value === 'pending' || options.status.value === 'pending') && !rows.value.length)

const refresh = () => Promise.all([bands.refresh(), options.refresh()])
const signInAgain = () => login({ returnTo: route.fullPath })
</script>

<template>
  <div
    v-if="visible"
    class="flex flex-col gap-3"
  >
    <UAlert
      v-if="needsSignIn"
      color="info"
      variant="subtle"
      icon="i-lucide-log-in"
      :title="t('app.wallet.wristbands.signInTitle')"
      :description="t('app.wallet.wristbands.signInDescription')"
      :actions="[{ label: t('app.wallet.wristbands.signIn'), color: 'neutral', variant: 'outline', loading: signingIn, onClick: () => signInAgain() }]"
      data-wallet-wristbands-sign-in
    />
    <UAlert
      v-else-if="error && !rows.length"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :title="t('app.wallet.wristbands.error')"
      :actions="[{ label: t('app.wallet.wristbands.retry'), color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />
    <ListCard
      v-else
      :title="t('app.wallet.wristbands.title')"
      :loading="loading"
      :is-empty="!rows.length"
      :empty="t('app.wallet.wristbands.empty')"
      data-wallet-wristbands
    >
      <template
        v-if="canAdd"
        #actions
      >
        <TooltipButton
          :to="localePath('/wallet/wristband')"
          :label="t('app.wallet.wristbands.add')"
          :tooltip="t('app.wallet.wristbands.addTooltip')"
          icon="i-lucide-plus"
          color="neutral"
          variant="ghost"
          size="xs"
          data-wallet-wristband-add
        />
      </template>
      <li
        v-for="band in rows"
        :key="band.id"
        class="flex items-center gap-3"
      >
        <div class="flex size-10 shrink-0 items-center justify-center rounded-md bg-elevated">
          <UIcon
            name="i-lucide-watch"
            class="size-5 text-muted"
          />
        </div>
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium text-highlighted">
            {{ band.operation }}
          </p>
          <p class="truncate text-muted">
            {{ t('app.wallet.wristbands.number', { number: band.number }) }} · {{ band.when }}
          </p>
        </div>
        <UBadge
          v-if="band.chip"
          color="neutral"
          variant="subtle"
          icon="i-lucide-nfc"
          :label="t('app.wallet.wristband.chipLast4', { last4: band.chip })"
        />
      </li>
    </ListCard>
  </div>
</template>
