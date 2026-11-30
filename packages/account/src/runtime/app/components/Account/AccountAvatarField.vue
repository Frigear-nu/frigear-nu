<script setup lang="ts">
import { AVATAR_ACCEPT, AVATAR_MAX_SOURCE_BYTES, avatarUploadProblem, squareAvatar } from '../../utils/avatar-image'
import type { AvatarFileProblem } from '../../utils/avatar-image'
import { computed, ref, useAccount, useAction, useConfirmDialog, useModuleT, useTemplateRef, useUserSession } from '#imports'

// The signed-in user's avatar with Upload / Change photo and Remove photo (`users.avatarUpload`). A chosen or dropped
// photo is cropped to a square in the browser and saved at once; the session then carries the new avatar.
defineOptions({ name: 'AccountAvatarField' })

const t = useModuleT('account.profile.avatar')
const { user } = useUserSession()
const { uploadAvatar, removeAvatar } = useAccount()
const confirm = useConfirmDialog()
const uploadAction = useAction()
const removeAction = useAction()

const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const dragging = ref(false)
// The session carries the stored user (`users` columns), like the account layout reads it.
const sessionUser = computed(() => user.value as { name?: string | null, avatar?: string | null } | null)
const avatar = computed(() => sessionUser.value?.avatar || undefined)
const name = computed(() => sessionUser.value?.name ?? '')
const busy = computed(() => uploadAction.busy.value || removeAction.busy.value)

function problemText(problem: AvatarFileProblem) {
  return problem === 'too_large'
    ? t('tooLarge', 'The image is too large. Choose one under {size}.', { size: `${Math.round(AVATAR_MAX_SOURCE_BYTES / 1024 / 1024)} MB` })
    : t('wrongType', 'Choose an image, such as a PNG, JPEG or WebP file.')
}

async function save(file: File) {
  await uploadAction.run(async () => {
    try {
      return await uploadAvatar(await squareAvatar(file))
    }
    catch (error) {
      // A refused file is told in the user's language; any other error keeps the server's message.
      const problem = avatarUploadProblem(error)
      throw problem ? new Error(problemText(problem)) : error
    }
  }, { success: t('saved', 'Photo saved'), error: t('saveFailed', 'Could not save your photo.') })
}

function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void save(file)
}

function onDrop(event: DragEvent) {
  dragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file && !busy.value) void save(file)
}

async function onRemove() {
  const confirmed = await confirm({
    title: t('removeConfirm.title', 'Remove your photo?'),
    description: t('removeConfirm.description', 'Your photo is removed for everyone. Your initials are shown instead.'),
    confirmText: t('remove', 'Remove photo'),
    destructive: true,
  })
  if (!confirmed) return
  await removeAction.run(() => removeAvatar(), { success: t('removed', 'Photo removed'), error: t('removeFailed', 'Could not remove your photo.') })
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-4">
    <div
      class="relative rounded-full transition"
      :class="dragging ? 'ring-2 ring-primary' : ''"
      data-testid="account-avatar-drop"
      @dragenter.prevent="dragging = true"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false"
      @drop.prevent="onDrop"
    >
      <UAvatar
        :src="avatar"
        :alt="name"
        size="3xl"
      />
      <div
        v-if="busy"
        class="absolute inset-0 flex items-center justify-center rounded-full bg-default/70"
      >
        <UIcon
          name="i-lucide-loader-circle"
          class="size-6 animate-spin text-muted"
        />
      </div>
    </div>
    <input
      ref="fileInput"
      type="file"
      class="hidden"
      :accept="AVATAR_ACCEPT"
      data-testid="account-avatar-input"
      @change="onFile"
    >
    <div class="flex flex-wrap gap-2">
      <UButton
        type="button"
        icon="i-lucide-image-up"
        color="neutral"
        variant="outline"
        :loading="uploadAction.busy.value"
        :disabled="busy"
        :label="avatar ? t('change', 'Change photo') : t('upload', 'Upload photo')"
        @click="fileInput?.click()"
      />
      <TooltipButton
        v-if="avatar"
        type="button"
        icon="i-lucide-trash-2"
        color="neutral"
        variant="outline"
        :loading="removeAction.busy.value"
        :disabled="busy"
        :label="t('remove', 'Remove photo')"
        :tooltip="t('removeHint', 'Your initials are shown instead, for everyone')"
        @click="onRemove"
      />
    </div>
  </div>
</template>
