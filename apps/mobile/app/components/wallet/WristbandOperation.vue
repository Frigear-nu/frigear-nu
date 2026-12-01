<script setup lang="ts">
// The operation a wristband scan mode works for (`useWristbandOperation`): while it loads a skeleton, then one big
// button per operation to pick from (only when there is more than one and none was used on this phone before). The
// default slot is the station itself, with the operation's id; above it the operation's name and, when there are
// more, a button to change it.
defineSlots<{ default: (props: { operationId: string }) => unknown }>()

const { t } = useI18n()
const { operations, status, error, refresh, operationId, operation, name, dates } = useWristbandOperation()
const picking = ref(false)

function pick(id: string) {
  operationId.value = id
  picking.value = false
}
</script>

<template>
  <div
    v-if="status === 'pending' && !operations?.length"
    class="flex flex-col gap-4"
  >
    <USkeleton class="h-16 w-full" />
    <USkeleton class="h-16 w-full" />
  </div>

  <UAlert
    v-else-if="error && !operations?.length"
    color="error"
    variant="solid"
    icon="i-lucide-triangle-alert"
    :title="t('app.wallet.pairing.loadError')"
    :ui="{ title: 'text-xl font-bold', icon: 'size-8' }"
    :actions="[{ label: t('app.wallet.wristbands.retry'), color: 'neutral', variant: 'solid', size: 'xl', onClick: () => refresh() }]"
  />

  <UEmpty
    v-else-if="!operations?.length"
    icon="i-lucide-tent"
    size="xl"
    :title="t('app.wallet.pairing.none.title')"
    :description="t('app.wallet.pairing.none.description')"
    data-wristband-pairing-none
  />

  <div
    v-else-if="!operationId || picking"
    class="flex flex-col gap-4"
    data-wristband-pairing-operation
  >
    <p class="text-2xl font-bold text-highlighted">
      {{ t('app.wallet.pairing.pickOperation') }}
    </p>
    <UButton
      v-for="item in operations"
      :key="item.id"
      :color="item.id === operationId ? 'primary' : 'neutral'"
      :variant="item.id === operationId ? 'solid' : 'outline'"
      size="xl"
      block
      class="min-h-16 flex-col items-start gap-0 text-left"
      @click="pick(item.id)"
    >
      <span class="text-xl font-bold">{{ name(item) }}</span>
      <span class="text-base">{{ dates(item) }}</span>
    </UButton>
  </div>

  <template v-else>
    <div class="flex items-center gap-3">
      <p class="min-w-0 flex-1 truncate text-lg font-semibold text-highlighted">
        {{ operation ? name(operation) : '' }}
      </p>
      <UButton
        v-if="operations.length > 1"
        :label="t('app.wallet.pairing.changeOperation')"
        color="neutral"
        variant="outline"
        size="xl"
        class="min-h-14"
        @click="picking = true"
      />
    </div>
    <slot :operation-id="operationId" />
  </template>
</template>
