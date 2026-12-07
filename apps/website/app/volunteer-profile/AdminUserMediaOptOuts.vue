<script setup lang="ts">
import type { AdminUserDto } from '@frigear-nu/users'

// A user's photo and tagging choices on the admin user page (`admin.users.overview.aside`, `modules/volunteer-profile.ts`):
// staff see them, only the user changes them (on their profile page).
const props = defineProps<{ user: AdminUserDto }>()
defineEmits<{ refresh: [] }>()
const t = useModuleT('volunteerProfile.media')

const facts = computed(() => [
  { key: 'photoOptOut', label: t('photos', 'Photos'), value: props.user.photoOptOut ? t('photosOptOut', 'Do not photograph as the main subject') : t('allowed', 'No objection') },
  { key: 'tagOptOut', label: t('tagging', 'Tagging online'), value: props.user.tagOptOut ? t('taggingOptOut', 'Do not tag in posts or photos') : t('allowed', 'No objection') },
])
</script>

<template>
  <SectionCard
    :title="t('title', 'Photos and tagging')"
    :description="t('adminDescription', 'The user\'s own choice, changed on their profile.')"
  >
    <!-- Label above value: this column is narrow, and the values are sentences. -->
    <dl class="flex flex-col gap-3 text-sm">
      <div
        v-for="fact in facts"
        :key="fact.key"
      >
        <dt class="text-muted">
          {{ fact.label }}
        </dt>
        <dd class="text-highlighted">
          {{ fact.value }}
        </dd>
      </div>
    </dl>
  </SectionCard>
</template>
