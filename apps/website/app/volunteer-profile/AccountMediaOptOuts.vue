<script setup lang="ts">
import { volunteerProfileApi } from '#shared/volunteer-profile'

// The signed-in user's photo and tagging choices, on their profile page (`account.profile`,
// `modules/volunteer-profile.ts`). They save as soon as they are switched, like notification settings.
defineProps<{ user?: unknown }>()
const t = useModuleT('volunteerProfile.media')
const session = useUserSession()

type MediaKey = 'photoOptOut' | 'tagOptOut'
const sessionFlag = (key: MediaKey) => (session.user.value as Record<string, unknown> | null)?.[key] === true
const media = reactive({ photoOptOut: sessionFlag('photoOptOut'), tagOptOut: sessionFlag('tagOptOut') })
watch(() => [sessionFlag('photoOptOut'), sessionFlag('tagOptOut')] as const, ([photo, tag]) => {
  media.photoOptOut = photo
  media.tagOptOut = tag
})

const action = useAction()
async function change(key: MediaKey, value: boolean) {
  const before = media[key]
  media[key] = value
  const result = await action.run(async () => {
    await $fetch(volunteerProfileApi.account, { method: 'PATCH', body: { [key]: value } })
    await session.fetch()
    return true
  }, { success: t('saved', 'Photo choices saved'), error: t('saveFailed', 'Could not save your photo choices.') })
  if (result === undefined) media[key] = before
}
</script>

<template>
  <SectionCard
    :title="t('title', 'Photos and tagging')"
    :description="t('description', 'Tell photographers and the people who post about us what you prefer. You can still appear in photos where you are not the main focus, such as crowd shots.')"
  >
    <div class="flex flex-col divide-y divide-default">
      <FormRow
        name="photoOptOut"
        :label="t('photo.label', 'No photos of me')"
        :description="t('photo.description', 'Do not take photos with me as the main subject.')"
      >
        <SwitchToggle
          :model-value="media.photoOptOut"
          :disabled="action.busy.value"
          :aria-label="t('photo.label', 'No photos of me')"
          @update:model-value="(value?: boolean) => change('photoOptOut', !!value)"
        />
      </FormRow>
      <FormRow
        name="tagOptOut"
        :label="t('tag.label', 'No tagging')"
        :description="t('tag.description', 'Do not tag or name me in posts and photos online.')"
      >
        <SwitchToggle
          :model-value="media.tagOptOut"
          :disabled="action.busy.value"
          :aria-label="t('tag.label', 'No tagging')"
          @update:model-value="(value?: boolean) => change('tagOptOut', !!value)"
        />
      </FormRow>
    </div>
  </SectionCard>
</template>
