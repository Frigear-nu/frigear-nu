<script setup lang="ts">
import { computed } from 'vue'
import type { AvatarProps } from '@nuxt/ui'
import { resolveComponent } from '#imports'

/**
 * The first cell of a list row: the record's name with a muted second line (an email, a slug, a client id) and an
 * optional avatar. Badges that belong to the name (Admin, Draft) go in `#badges`. With `to` the name is a link (a row
 * of a list card, where the row itself does not open anything).
 *
 * The avatar sits on `bg-accented`, so it shows on a card (`surfaceClass`) in light and dark mode alike. Without an
 * image, icon or text to show (no `alt`, as for a user with no name) it shows a person icon instead of a blank circle.
 */
const props = defineProps<{
  title: string
  description?: string | null
  /** Shows an avatar; `alt` alone renders initials. */
  avatar?: AvatarProps
  /** Makes the name a link. */
  to?: string
}>()

defineSlots<{
  badges?: () => unknown
}>()

const NuxtLink = resolveComponent('NuxtLink')

const avatarProps = computed<AvatarProps | undefined>(() => {
  const avatar = props.avatar
  if (!avatar) return undefined
  const blank = !avatar.src && !avatar.icon && !avatar.text && !avatar.alt?.trim()
  return {
    size: 'sm',
    ...avatar,
    ...(blank ? { icon: 'i-lucide-user' } : {}),
    ui: { root: 'bg-accented', fallback: 'text-toned', icon: 'text-toned', ...avatar.ui },
  }
})
</script>

<template>
  <div class="flex min-w-0 items-center gap-3">
    <UAvatar
      v-if="avatarProps"
      v-bind="avatarProps"
    />
    <div class="flex min-w-0 flex-col">
      <div class="flex min-w-0 items-center gap-2">
        <component
          :is="NuxtLink"
          v-if="to"
          :to="to"
          class="text-highlighted truncate font-medium hover:underline"
        >
          {{ title }}
        </component>
        <span
          v-else
          class="text-highlighted truncate font-medium"
        >{{ title }}</span>
        <slot name="badges" />
      </div>
      <span
        v-if="description"
        class="text-muted truncate text-xs"
      >{{ description }}</span>
    </div>
  </div>
</template>
