<script setup lang="ts">
// One Shortcuts automation to build by hand: a picture of the finished automation, drawn the way the Shortcuts editor
// shows it (trigger, then action blocks with blue variable pills), each block marked with the step that adds it, and
// the numbered steps under it.

export interface ShortcutBlock {
  /** The step (or steps, "2–3") that adds this block: the badge on it matches the numbered list. */
  step?: number | string
  icon: string
  tone: 'sysgear' | 'mail' | 'message' | 'control'
  /** The block's line, with `{name}` where a variable pill goes. */
  text: string
  /** The pills: name in `text` → what the pill says, with the small icon Shortcuts puts in front of a variable. */
  tokens?: Record<string, string | ShortcutToken>
  /** Inside a Repeat. */
  indent?: boolean
  /** Rows under the block's line: a switch (`on`) or a value. */
  settings?: { label: string, on?: boolean, value?: string }[]
}

export interface ShortcutToken {
  label: string
  icon?: string
  /** A tile behind the icon (an action's output), else the bare icon (a Repeat Item property, Shortcut Input). */
  tone?: ShortcutBlock['tone']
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

const tones: Record<ShortcutBlock['tone'], string> = {
  sysgear: 'bg-emerald-500 text-white',
  mail: 'bg-sky-500 text-white',
  message: 'bg-green-500 text-white',
  control: 'bg-neutral-500 text-white',
}

function parts(block: ShortcutBlock): { text?: string, token?: ShortcutToken }[] {
  return block.text.split(/(\{\w+\})/).filter(Boolean).map((part) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1]
    const token = name ? block.tokens?.[name] : undefined
    if (!token) return { text: part }
    return { token: typeof token === 'string' ? { label: token } : token }
  })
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
              <template
                v-for="(part, partIndex) in parts(block)"
                :key="partIndex"
              >
                <span
                  v-if="part.token"
                  class="mx-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-info/15 px-1.5 align-middle leading-6 text-info"
                ><span
                  v-if="part.token.icon && part.token.tone"
                  class="flex size-4 items-center justify-center rounded"
                  :class="tones[part.token.tone]"
                ><UIcon
                  :name="part.token.icon"
                  class="size-3"
                /></span><UIcon
                  v-else-if="part.token.icon"
                  :name="part.token.icon"
                  class="size-3.5"
                />{{ part.token.label }}</span>
                <template v-else>
                  {{ part.text }}
                </template>
              </template>
            </p>
          </div>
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
              <span
                v-if="setting.value"
                class="text-muted"
              >{{ setting.value }}</span>
              <span
                v-else
                class="flex h-5 w-8 shrink-0 items-center rounded-full p-0.5 transition-colors"
                :class="setting.on ? 'justify-end bg-green-500' : 'justify-start bg-accented'"
                aria-hidden="true"
              >
                <span class="size-4 rounded-full bg-white shadow-sm" />
              </span>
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
