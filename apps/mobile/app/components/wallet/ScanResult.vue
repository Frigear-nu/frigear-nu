<script setup lang="ts">
import type { ScanOutcome, ScanTone } from '~/composables/useScanCheck'

// The result of one scan (or of adding or pairing a wristband), made to read at arm's length, at night and in the rain:
// a solid green, amber or red panel with a huge icon and the verdict in very large type, the person's name big, then
// what the website said in smaller type. For a Frigear ID: photo, name, ID number, roles, membership and crew teams.
// The default slot holds the one next action (for example "Scan next"), under the panel. `fill`: the panel fills most of
// the screen (the scanner, where the result replaces the camera).
const props = defineProps<{ outcome: Omit<ScanOutcome, 'mode'>, fill?: boolean }>()

const { t } = useI18n()
const format = useFormat()
const host = useMobileHost()

const tones: Record<ScanTone, { class: string, icon: string }> = {
  success: { class: 'bg-success text-inverted', icon: 'i-lucide-circle-check' },
  warning: { class: 'bg-warning text-inverted', icon: 'i-lucide-triangle-alert' },
  error: { class: 'bg-error text-inverted', icon: 'i-lucide-circle-x' },
}
const tone = computed(() => tones[props.outcome.tone])

const identity = computed(() => props.outcome.identity)
const avatar = computed(() => {
  const value = identity.value?.user.avatar
  return value ? host.url(value) : undefined
})
const roles = computed(() => (identity.value?.roles ?? []).map(role => t(`app.wallet.scan.id.roles.${role.key}`, role.label)).join(' · '))
const membership = computed(() => {
  const value = identity.value?.membership
  if (!value) return null
  if (!value.active) return { title: t('app.wallet.scan.id.noMembershipShort'), description: value.status ? t(`app.wallet.scan.id.subscription.${value.status}`, value.status) : undefined }
  return {
    title: value.planLabel ?? value.planKey ?? t('app.wallet.scan.id.memberShort'),
    description: value.validUntil ? t('app.wallet.scan.id.validUntil', { date: format.date(value.validUntil) }) : undefined,
  }
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <section
      class="flex flex-col gap-6 rounded-2xl p-6"
      :class="[tone.class, fill ? 'min-h-[50vh] justify-center' : '']"
      :data-scan-result="outcome.tone"
      role="status"
      aria-live="assertive"
    >
      <div class="flex flex-col items-center gap-3 text-center">
        <UIcon
          :name="tone.icon"
          class="size-24 shrink-0"
        />
        <p class="text-4xl font-black leading-tight">
          {{ outcome.title }}
        </p>
        <p
          v-if="outcome.description"
          class="text-xl font-semibold"
        >
          {{ outcome.description }}
        </p>
      </div>

      <div
        v-if="identity"
        class="flex flex-col gap-5"
      >
        <div class="flex items-center gap-4">
          <UAvatar
            :src="avatar"
            :alt="identity.user.name ?? ''"
            icon="i-lucide-user"
            class="size-20 shrink-0 text-3xl ring-4 ring-current/30"
          />
          <div class="min-w-0">
            <p class="text-3xl font-bold leading-tight break-words">
              {{ identity.user.name ?? t('app.wallet.scan.id.noName') }}
            </p>
            <p class="text-lg tabular-nums">
              {{ t('app.wallet.id.number', { id: identity.user.id }) }}
            </p>
            <p
              v-if="roles"
              class="text-lg"
            >
              {{ roles }}
            </p>
          </div>
        </div>

        <dl class="flex flex-col gap-3 text-lg">
          <div v-if="membership">
            <dt class="text-base font-semibold uppercase tracking-wide">
              {{ t('app.wallet.scan.id.membership') }}
            </dt>
            <dd class="text-xl font-bold">
              {{ membership.title }}
            </dd>
            <dd v-if="membership.description">
              {{ membership.description }}
            </dd>
          </div>
          <div>
            <dt class="text-base font-semibold uppercase tracking-wide">
              {{ t('app.wallet.scan.id.crew') }}
            </dt>
            <dd v-if="!identity.crew.length">
              {{ t('app.wallet.scan.id.noCrew') }}
            </dd>
            <dd
              v-for="place in identity.crew"
              :key="`${place.operation.id}-${place.team.id}`"
            >
              <span class="font-bold">{{ place.team.name }}</span>
              <span> · {{ place.role.label }} · {{ place.operation.name }}</span>
            </dd>
          </div>
        </dl>
      </div>

      <dl
        v-else-if="outcome.details?.length"
        class="flex flex-col gap-3 text-lg"
      >
        <div
          v-for="detail in outcome.details"
          :key="detail.label"
        >
          <dt class="text-base font-semibold uppercase tracking-wide">
            {{ detail.label }}
          </dt>
          <dd class="text-2xl font-bold break-words">
            {{ detail.value }}
          </dd>
        </div>
      </dl>
    </section>

    <slot />
  </div>
</template>
