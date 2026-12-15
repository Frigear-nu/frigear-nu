<script setup lang="ts">
defineProps<{ showSummary?: boolean }>()

const t = useModuleT('donations.public')
const format = useFormat()
const translateOperation = useOperationsTranslate()
const { data, status, refresh } = await usePublicDonations()
const summary = computed(() => summarizePublicDonations(data.value ?? []))
const recipients = computed(() => {
  const collator = new Intl.Collator(format.locale.value)
  return summary.value.recipients.toSorted((a, b) => collator.compare(a.name, b.name))
})
</script>

<template>
  <div
    v-if="status === 'idle' || status === 'pending'"
    class="space-y-3"
    aria-busy="true"
  >
    <USkeleton class="h-6 w-40" />
    <USkeleton class="h-20 w-full" />
  </div>
  <div
    v-else-if="status === 'error'"
    class="space-y-3"
  >
    <UAlert
      color="error"
      variant="subtle"
      :title="t('error', 'Donations could not be loaded.')"
    />
    <UButton
      color="neutral"
      variant="outline"
      :label="t('retry', 'Retry loading donations')"
      @click="refresh()"
    />
  </div>
  <div
    v-else
    class="space-y-6"
  >
    <dl
      v-if="showSummary"
      class="rounded-lg bg-elevated p-4"
    >
      <dt class="text-sm font-medium text-muted">
        {{ t('total', 'Total donated') }}
      </dt>
      <dd class="mt-1 text-2xl font-semibold text-highlighted tabular-nums">
        {{ format.money(summary.totalOre, 'DKK') }}
      </dd>
    </dl>
    <p
      v-if="!recipients.length"
      class="text-muted"
    >
      {{ t('empty', 'No donations have been published yet.') }}
    </p>
    <template v-else>
      <section v-if="showSummary">
        <h2 class="mb-2 font-semibold text-highlighted">
          {{ t('byYear', 'By year') }}
        </h2>
        <dl class="divide-y divide-default">
          <div
            v-for="[year, amount] in summary.years"
            :key="year"
            class="flex items-baseline justify-between gap-3 py-2"
          >
            <dt>{{ year }}</dt>
            <dd class="shrink-0 tabular-nums">
              {{ format.money(amount, 'DKK') }}
            </dd>
          </div>
        </dl>
      </section>
      <section>
        <h2 class="mb-2 font-semibold text-highlighted">
          {{ t('recipients', 'Recipients') }}
        </h2>
        <ul
          class="divide-y divide-default"
          role="list"
        >
          <li
            v-for="recipient in recipients"
            :key="recipient.key"
            class="space-y-2 py-3"
          >
            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div class="flex min-w-0 items-center gap-2 font-medium text-highlighted">
                <img
                  v-if="recipient.logoUrl"
                  :src="recipient.logoUrl"
                  alt=""
                  width="32"
                  height="32"
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  class="size-8 shrink-0 rounded object-contain"
                >
                <ULink
                  v-if="recipient.url"
                  :to="recipient.url"
                  external
                  class="wrap-anywhere text-primary underline-offset-4 hover:underline"
                >
                  {{ recipient.name }}
                </ULink>
                <span
                  v-else
                  class="wrap-anywhere"
                >{{ recipient.name }}</span>
              </div>
              <span class="shrink-0 font-medium tabular-nums">{{ format.money(recipient.amountOre, 'DKK') }}</span>
            </div>
            <ul
              class="space-y-1 text-sm text-muted"
              role="list"
            >
              <li
                v-for="(donation, index) in recipient.donations"
                :key="index"
                class="flex items-baseline justify-between gap-3"
              >
                <div class="min-w-0">
                  <time :datetime="donation.donatedOn">{{ format.date(donation.donatedOn, { timeZone: 'UTC' }) }}</time>
                  <span
                    v-if="donation.operation"
                    class="block wrap-anywhere"
                  >{{ translateOperation(donation.operation.name) }}</span>
                </div>
                <span class="shrink-0 tabular-nums">{{ format.money(donation.amountOre, 'DKK') }}</span>
              </li>
            </ul>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
