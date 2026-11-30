<script setup lang="ts">
import type { SmsNumberDto } from '@frigear-nu/sms'
import { relativeTime } from '~/utils/relative-time'

// Status: is the phone online, how many messages wait for it, and per SIM line what it last sent and received.
// Android's numbers come from the gateway service; the server's view (lines, queue) from a heartbeat every 15 seconds
// while this tab shows.
const { t, locale } = useI18n()
const device = useDevice()
const gateway = useGateway()
const now = useClock()
const showError = useErrorToast()
const refreshing = ref(false)

async function refresh() {
  refreshing.value = true
  try {
    await Promise.allSettled([device.heartbeat(), gateway.refreshStatus(), gateway.checkPermissions()])
  }
  finally {
    refreshing.value = false
  }
}

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void refresh()
  timer = setInterval(() => void refresh(), 15_000)
})
onBeforeUnmount(() => clearInterval(timer))
onTabEnter(() => void refresh())

const state = device.state
const online = computed(() => gateway.mode === 'native' ? !!gateway.status.value?.online : state.value.online)
const queued = computed(() => state.value.queued)
const lastSeen = computed(() => relativeTime(gateway.status.value?.lastClaimAt ?? state.value.lastHeartbeatAt, now.value, locale.value))
const serverHost = computed(() => (state.value.server ? new URL(state.value.server).host : ''))

const lines = computed(() => state.value.numbers.map((line: SmsNumberDto) => {
  const activity = gateway.status.value?.lines.find(item => item.subscriptionId === line.simSubscriptionId)
  return {
    id: line.id,
    title: line.label || (line.simSubscriptionId !== null ? t('app.status.lines.sim', { id: line.simSubscriptionId }) : t('app.status.lines.line')),
    number: line.number,
    enabled: line.enabled,
    canSend: line.canSend,
    canReceive: line.canReceive,
    sent: activity?.lastSentAt ? t('app.status.lines.sentTo', { when: relativeTime(activity.lastSentAt, now.value, locale.value), to: activity.lastSentTo ?? '' }) : null,
    received: activity?.lastReceivedAt ? t('app.status.lines.receivedFrom', { when: relativeTime(activity.lastReceivedAt, now.value, locale.value), from: activity.lastReceivedFrom ?? '' }) : null,
  }
}))

async function allow() {
  try {
    await gateway.start()
  }
  catch (error) {
    showError(error, t('app.status.gateway.startFailed'))
  }
}

async function sendWaiting() {
  try {
    const tick = await gateway.sendWaiting()
    if (tick?.error) showError(tick.error, t('app.status.assisted.failed'))
  }
  catch (error) {
    showError(error, t('app.status.assisted.failed'))
  }
}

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

    <UCard data-status-overview>
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="truncate text-lg font-semibold">
            {{ state.device?.name ?? t('app.status.thisPhone') }}
          </p>
          <p class="truncate text-sm text-muted">
            {{ serverHost }}
          </p>
        </div>
        <StatusBadge
          :status="online === null ? 'pending' : online ? 'active' : 'failed'"
          :label="online === null ? t('app.status.checking') : online ? t('app.status.online') : t('app.status.offline')"
          :icon="online ? 'i-lucide-wifi' : 'i-lucide-wifi-off'"
          size="lg"
        />
      </div>

      <dl class="mt-4 grid grid-cols-2 gap-3">
        <div class="rounded-lg bg-elevated/60 p-3">
          <dt class="text-xs text-muted">
            {{ t('app.status.queue') }}
          </dt>
          <dd class="text-2xl font-semibold tabular-nums">
            {{ queued }}
          </dd>
        </div>
        <div class="rounded-lg bg-elevated/60 p-3">
          <dt class="text-xs text-muted">
            {{ t('app.status.lastContact') }}
          </dt>
          <dd class="truncate pt-1.5 font-medium">
            {{ lastSeen ?? '–' }}
          </dd>
        </div>
      </dl>

      <template
        v-if="gateway.mode === 'native' && gateway.status.value?.pendingInbound"
        #footer
      >
        <p class="text-sm text-muted">
          {{ t('app.status.pendingInbound', { count: gateway.status.value.pendingInbound }) }}
        </p>
      </template>
    </UCard>

    <UAlert
      v-if="gateway.mode === 'native' && !gateway.allowed.value"
      color="warning"
      variant="subtle"
      icon="i-lucide-shield-alert"
      :title="t('app.status.gateway.permissionsTitle')"
      :description="t('app.status.gateway.permissionsDescription')"
      :actions="[{ label: t('app.status.gateway.allow'), color: 'warning', variant: 'solid', onClick: allow }]"
    />
    <UAlert
      v-else-if="gateway.mode === 'native' && gateway.status.value && !gateway.status.value.running"
      color="warning"
      variant="subtle"
      icon="i-lucide-circle-pause"
      :title="t('app.status.gateway.stoppedTitle')"
      :description="gateway.status.value.lastError ?? t('app.status.gateway.stoppedDescription')"
      :actions="[{ label: t('app.status.gateway.start'), color: 'warning', variant: 'solid', onClick: allow }]"
    />
    <UAlert
      v-else-if="gateway.mode === 'none'"
      color="neutral"
      variant="subtle"
      icon="i-lucide-monitor-smartphone"
      :title="t('app.status.browser.title')"
      :description="t('app.status.browser.description')"
    />

    <UCard v-if="gateway.mode === 'assisted'">
      <div class="flex flex-col gap-3">
        <p class="text-sm text-muted">
          {{ t('app.status.assisted.description') }}
        </p>
        <TooltipButton
          :label="t('app.status.sendWaiting')"
          :tooltip="t('app.status.assisted.tooltip')"
          icon="i-lucide-send"
          size="xl"
          block
          :disabled="!queued"
          :loading="gateway.sending.value"
          @click="sendWaiting"
        />
        <UButton
          :label="t('app.status.assisted.shortcut')"
          to="/settings/ios-shortcut"
          color="neutral"
          variant="outline"
          trailing-icon="i-lucide-chevron-right"
          block
        />
      </div>
    </UCard>

    <UCard
      :ui="{ body: 'p-0 sm:p-0' }"
      data-status-lines
    >
      <template #header>
        <div class="flex items-center justify-between gap-3">
          <h2 class="font-semibold">
            {{ t('app.status.lines.title') }}
          </h2>
          <TooltipButton
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t('app.status.refresh')"
            :tooltip="t('app.status.refreshTooltip')"
            :loading="refreshing"
            @click="refresh"
          />
        </div>
      </template>
      <UEmpty
        v-if="!lines.length"
        icon="i-lucide-sim-card"
        :title="t('app.status.lines.emptyTitle')"
        :description="gateway.mode === 'native' ? t('app.status.lines.emptyAndroid') : t('app.status.lines.empty')"
        variant="naked"
      />
      <ul
        v-else
        class="divide-y divide-default"
      >
        <li
          v-for="line in lines"
          :key="line.id"
          class="flex flex-col gap-1 px-4 py-3"
        >
          <div class="flex items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="truncate font-medium">
                {{ line.title }}
              </p>
              <p class="truncate text-sm text-muted tabular-nums">
                {{ line.number ?? t('app.status.lines.noNumber') }}
              </p>
            </div>
            <StatusBadge
              :status="line.enabled ? 'active' : 'inactive'"
              :label="line.enabled ? t('app.status.lines.on') : t('app.status.lines.off')"
            />
          </div>
          <p
            v-if="!line.enabled"
            class="text-xs text-muted"
          >
            {{ t('app.status.lines.offHint') }}
          </p>
          <p
            v-if="line.sent"
            class="flex items-center gap-1.5 text-xs text-muted"
          >
            <UIcon
              name="i-lucide-arrow-up-right"
              class="size-3.5 shrink-0"
            />
            {{ line.sent }}
          </p>
          <p
            v-if="line.received"
            class="flex items-center gap-1.5 text-xs text-muted"
          >
            <UIcon
              name="i-lucide-arrow-down-left"
              class="size-3.5 shrink-0"
            />
            {{ line.received }}
          </p>
        </li>
      </ul>
    </UCard>
  </div>
</template>
