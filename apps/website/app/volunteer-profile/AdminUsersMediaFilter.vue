<script setup lang="ts">
import type { LocationQuery } from 'vue-router'
import { MEDIA_OPT_OUTS } from '#shared/volunteer-profile'
import type { MediaOptOut } from '#shared/volunteer-profile'

// The users list's photo choice filter (`admin.users.filters`, `modules/volunteer-profile.ts`): sets `?mediaOptOut=`,
// which the list forwards to its API, read there by `server/plugins/volunteer-profile.ts`. `all` stands for no filter
// (a select cannot hold an empty value).
const props = defineProps<{ query: LocationQuery }>()
const t = useModuleT('volunteerProfile.media')
const router = useRouter()

const value = computed<MediaOptOut | 'all'>({
  get: () => {
    const current = props.query.mediaOptOut
    return typeof current === 'string' && (MEDIA_OPT_OUTS as readonly string[]).includes(current) ? current as MediaOptOut : 'all'
  },
  set: (next) => {
    const { mediaOptOut: _current, ...rest } = props.query
    router.replace({ query: next === 'all' ? rest : { ...rest, mediaOptOut: next } })
  },
})
const items = computed(() => [
  { label: t('all', 'Any photo choice'), value: 'all' },
  { label: t('noPhotos', 'No photos'), value: 'photo' },
  { label: t('noTagging', 'No tagging'), value: 'tag' },
])
</script>

<template>
  <USelect
    v-model="value"
    :items="items"
    :aria-label="t('filter', 'Photo choices')"
    class="w-44"
    icon="i-lucide-camera-off"
  />
</template>
