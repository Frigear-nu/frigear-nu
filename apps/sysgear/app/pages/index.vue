<script setup lang="ts">
// Home: the BA phone itself (which phone, is it connected) and what runs on it. SMS is the first feature; a new one
// adds an entry to `features` (and its own tab when crew use it often).
const { t } = useI18n()
const device = useDevice()
const gateway = useGateway()
const format = useFormat()
const { state, online, lastSeen, serverHost, smsBlocked } = usePhoneStatus()

const pairedSince = computed(() => state.value.device?.createdAt ? format.date(state.value.device.createdAt) : null)
const sendLines = computed(() => state.value.numbers.filter(line => line.enabled && line.canSend))
const activeLines = computed(() => state.value.numbers.filter(line => line.enabled).length)

interface Feature {
  id: string
  to: string
  icon: string
  title: string
  summary: string
  status: string
  statusLabel: string
}

const features = computed<Feature[]>(() => [
  {
    id: 'sms',
    to: '/sms',
    icon: 'i-lucide-message-square',
    title: t('app.home.sms.title'),
    summary: t('app.home.sms.summary', { queued: state.value.queued, lines: activeLines.value }),
    ...(smsBlocked.value
      ? { status: 'failed', statusLabel: t('app.home.needsAttention') }
      : gateway.mode === 'native'
        ? { status: 'active', statusLabel: t('app.home.sms.running') }
        : gateway.mode === 'assisted'
          ? { status: 'active', statusLabel: t('app.home.sms.assisted') }
          : { status: 'inactive', statusLabel: t('app.home.sms.notOnPhone') }),
  },
])

async function pairAgain() {
  await device.forget()
  await navigateTo('/pair', { replace: true })
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <UAlert
      v-if="state.revoked"
      color="error"
      variant="subtle"
      icon="i-lucide-unplug"
      :title="t('app.status.revoked.title')"
      :description="t('app.status.revoked.description')"
      :actions="[{ label: t('app.status.revoked.pairAgain'), color: 'error', variant: 'solid', onClick: pairAgain }]"
    />

    <UCard data-home-phone>
      <div class="flex items-start gap-3">
        <div class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <UIcon
            name="i-lucide-smartphone"
            class="size-6"
          />
        </div>
        <div class="min-w-0 flex-1">
          <p class="truncate text-lg font-semibold">
            {{ state.device?.name ?? t('app.status.thisPhone') }}
          </p>
          <p class="truncate text-sm text-muted">
            {{ t('app.home.baPhone') }} · {{ serverHost }}
          </p>
        </div>
        <StatusBadge
          :status="online === null ? 'pending' : online ? 'active' : 'failed'"
          :label="online === null ? t('app.status.checking') : online ? t('app.status.online') : t('app.status.offline')"
          :icon="online ? 'i-lucide-wifi' : 'i-lucide-wifi-off'"
        />
      </div>

      <dl class="mt-4 grid grid-cols-2 gap-3">
        <div class="rounded-lg bg-elevated/60 p-3">
          <dt class="text-xs text-muted">
            {{ t('app.status.lastContact') }}
          </dt>
          <dd class="truncate pt-1 font-medium">
            {{ lastSeen ?? '–' }}
          </dd>
        </div>
        <div class="rounded-lg bg-elevated/60 p-3">
          <dt class="text-xs text-muted">
            {{ t('app.home.pairedSince') }}
          </dt>
          <dd class="truncate pt-1 font-medium">
            {{ pairedSince ?? '–' }}
          </dd>
        </div>
      </dl>
    </UCard>

    <TooltipButton
      v-if="sendLines.length"
      :label="t('app.sms.write')"
      :tooltip="t('app.sms.writeTooltip')"
      icon="i-lucide-message-square-plus"
      to="/sms/compose"
      size="lg"
      block
    />

    <UCard
      :ui="{ body: 'p-0 sm:p-0' }"
      data-home-features
    >
      <template #header>
        <h2 class="font-semibold">
          {{ t('app.home.features') }}
        </h2>
      </template>
      <ul class="divide-y divide-default">
        <li
          v-for="feature in features"
          :key="feature.id"
        >
          <NuxtLink
            :to="feature.to"
            class="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-elevated/50"
          >
            <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-elevated">
              <UIcon
                :name="feature.icon"
                class="size-5"
              />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-2">
                <p class="truncate font-medium">
                  {{ feature.title }}
                </p>
                <StatusBadge
                  :status="feature.status"
                  :label="feature.statusLabel"
                />
              </div>
              <p class="text-sm text-muted">
                {{ feature.summary }}
              </p>
            </div>
            <UIcon
              name="i-lucide-chevron-right"
              class="size-4 shrink-0 text-dimmed"
            />
          </NuxtLink>
        </li>
      </ul>
    </UCard>
  </div>
</template>
