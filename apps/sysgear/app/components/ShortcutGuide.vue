<script setup lang="ts">
// One Shortcuts automation to build by hand: a picture of the finished automation, drawn the way the Shortcuts editor
// shows it (trigger, then action blocks with blue variable pills), each block marked with the step that adds it, and
// the numbered steps under it.

export type ShortcutTone = 'sysgear' | 'trigger' | 'message' | 'control'

export interface ShortcutBlock {
  /** The step (or steps, "2–3") that adds this block: the badge on it matches the numbered list. */
  step?: number | string
  icon: string
  tone: ShortcutTone
  /** The block's line, with `{name}` where a variable pill goes. */
  text: string
  /** The pills: name in `text` → what the pill says, with the small icon Shortcuts puts in front of a variable. */
  tokens?: Record<string, string | ShortcutToken>
  /** The round › after the line (more options). */
  more?: boolean
  /** A trigger's filters ("Subject contains …"), then its "Add Filter" row when `addFilter` is set. */
  filters?: { text: string, tokens?: Record<string, string | ShortcutToken> }[]
  addFilter?: string
  /** Inside a Repeat. */
  indent?: boolean
  /** Rows under the block's line: a label and its value. */
  settings?: { label: string, value: string }[]
}

export interface ShortcutToken {
  label: string
  icon?: string
  /** A tile behind the icon (an action's output), else the bare icon (a Repeat Item property, Shortcut Input). */
  tone?: ShortcutTone
}

defineProps<{
  title: string
  description: string
  icon: string
  steps: { title: string, text: string }[]
  blocks: ShortcutBlock[]
  pictureLabel: string
  pictureTip?: string
}>()

const tones: Record<ShortcutTone, string> = {
  sysgear: 'bg-emerald-500 text-white',
  // A trigger's icon has no tile.
  trigger: 'text-sky-500',
  message: 'bg-green-500 text-white',
  control: 'bg-neutral-500 text-white',
}
</script>

<template>
  <UCard :ui="{ body: 'flex flex-col gap-4' }">
    <template #header>
      <div class="flex items-start gap-3">
        <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <UIcon
            :name="icon"
            class="size-5"
          />
        </div>
        <div>
          <h2 class="font-semibold">
            {{ title }}
          </h2>
          <p class="text-sm text-muted">
            {{ description }}
          </p>
        </div>
      </div>
    </template>

    <figure
      class="flex flex-col gap-2"
      data-shortcut-picture
    >
      <figcaption class="text-xs font-medium uppercase tracking-wide text-muted">
        {{ pictureLabel }}
      </figcaption>
      <div class="flex flex-col gap-3 rounded-2xl bg-neutral-100 p-3 pl-5 dark:bg-black">
        <div
          v-for="(block, index) in blocks"
          :key="index"
          class="relative rounded-3xl bg-white p-3.5 shadow-xs dark:bg-neutral-800"
          :class="block.indent ? 'ml-5' : ''"
        >
          <span
            v-if="block.step"
            class="absolute -left-3 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-inverted px-1 text-[0.65rem] font-bold text-inverted ring-2 ring-neutral-100 dark:ring-black"
          >
            {{ block.step }}
          </span>
          <div class="flex items-start gap-2.5">
            <div
              class="flex size-7 shrink-0 items-center justify-center rounded-lg"
              :class="tones[block.tone]"
            >
              <UIcon
                :name="block.icon"
                class="size-4"
              />
            </div>
            <p class="min-w-0 pt-0.5 text-sm leading-6">
              <ShortcutLine
                :text="block.text"
                :tokens="block.tokens"
                :tones="tones"
              />
              <UIcon
                v-if="block.more"
                name="i-lucide-circle-chevron-right"
                class="ml-1 size-5 align-middle text-info"
              />
            </p>
          </div>
          <ul
            v-if="block.filters?.length || block.addFilter"
            class="mt-3 divide-y divide-default border-t border-default text-sm leading-6"
          >
            <li
              v-for="(filter, filterIndex) in block.filters"
              :key="filterIndex"
              class="py-2"
            >
              <ShortcutLine
                :text="filter.text"
                :tokens="filter.tokens"
                :tones="tones"
              />
            </li>
            <li
              v-if="block.addFilter"
              class="flex items-center gap-2 pt-2 text-info"
            >
              <UIcon
                name="i-lucide-circle-plus"
                class="size-5"
              />
              {{ block.addFilter }}
            </li>
          </ul>
          <ul
            v-if="block.settings?.length"
            class="mt-3 divide-y divide-default border-t border-default"
          >
            <li
              v-for="setting in block.settings"
              :key="setting.label"
              class="flex items-center justify-between gap-3 pt-2 text-sm [&:not(:last-child)]:pb-2"
            >
              <span>{{ setting.label }}</span>
              <span class="text-muted">{{ setting.value }}</span>
            </li>
          </ul>
        </div>
      </div>
      <p
        v-if="pictureTip"
        class="flex items-start gap-2 text-sm text-muted"
      >
        <UIcon
          name="i-lucide-pointer"
          class="mt-0.5 size-4 shrink-0 text-info"
        />
        {{ pictureTip }}
      </p>
    </figure>

    <ol class="flex flex-col gap-3">
      <li
        v-for="(step, index) in steps"
        :key="step.title"
        class="flex gap-3"
      >
        <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-inverted text-xs font-semibold text-inverted">
          {{ index + 1 }}
        </span>
        <div class="min-w-0">
          <p class="text-sm font-medium">
            {{ step.title }}
          </p>
          <p class="text-sm text-muted">
            {{ step.text }}
          </p>
        </div>
      </li>
    </ol>
    <slot />
  </UCard>
</template>
