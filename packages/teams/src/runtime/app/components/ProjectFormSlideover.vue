<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { z } from 'zod'
import type { StaffProject } from '../utils/admin-team'
import { TEAM_OWNER_TYPES } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import { TEAM_SLUG_PATTERN, isReservedTeamSlug, slugifyTeamName } from '../../utils/slug'
import type { TeamOwner, Translated } from '../../../types'
import { $fetch, computed, reactive, ref, resolveComponent, useAction, useModuleT, useRuntimeConfig, useTeamsTranslate, watch } from '#imports'

defineOptions({ name: 'ProjectFormSlideover' })

// Create and edit form of a project, opened with `useOverlay()` by `useProjectActions()`: it closes with the saved
// project, or `false` when cancelled. `owner` fixes the owner. The owner is fixed once the project exists. The public
// page fields: a URL name (suggested from the name until edited), the public switch, an image (`teams.imageUpload`), a
// contact address and the form people apply with.
const props = defineProps<{ project?: StaffProject, owner?: TeamOwner }>()
const emit = defineEmits<{ close: [saved: StaffProject | false] }>()

const t = useModuleT('teams')
const tr = useTeamsTranslate()
const { busy, run } = useAction()
const config = useRuntimeConfig().public.teams

// The form picker of `@frigear-nu/forms` when it is installed; otherwise a text input for the form's id.
const FormSelectField = config?.forms ? resolveComponent('FormSelectField') : 'FormSelectField'
const hasFormSelect = typeof FormSelectField !== 'string'

const ownerFixed = computed(() => !!props.project || !!props.owner)
const ownerTypeOptions = computed(() => TEAM_OWNER_TYPES.map(value => ({ label: t(`admin.ownerTypes.${value}`, value === 'platform' ? 'Platform' : 'Operation'), value })))

const schema = z.object({
  name: z.custom<Translated | undefined>().refine(value => !!tr(value).trim(), t('projects.admin.nameRequired', 'Enter a name.')),
  description: z.custom<Translated | undefined>().optional(),
  ownerType: z.string().min(1),
  ownerId: z.string().trim().optional(),
  sort: z.number().int().optional(),
  slug: z.string().trim().optional()
    .refine(slug => !slug || TEAM_SLUG_PATTERN.test(slug), t('projects.admin.slugInvalid', 'Use lowercase letters, numbers and dashes.'))
    .refine(slug => !slug || !isReservedTeamSlug(slug), t('projects.admin.slugReserved', 'This URL name is reserved.')),
  public: z.boolean(),
  contactEmail: z.string().trim().optional().refine(value => !value || z.email().safeParse(value).success, t('projects.admin.contactEmailInvalid', 'Enter an email address.')),
  formRef: z.string().trim().max(128).optional(),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
})
  .refine(value => value.ownerType === 'platform' || !!value.ownerId, { message: t('projects.admin.ownerIdRequired', 'Choose the owner.'), path: ['ownerId'] })
  .refine(value => !value.public || !!value.slug, { message: t('projects.admin.slugRequiredPublic', 'A public project needs a URL name.'), path: ['slug'] })
  .refine(value => !value.startsAt || !value.endsAt || new Date(value.endsAt) >= new Date(value.startsAt), { message: t('projects.admin.endsBeforeStart', 'The end cannot be before the start.'), path: ['endsAt'] })

type State = z.output<typeof schema>

const project = props.project
const state = reactive<State>(project
  ? {
      name: project.name, description: project.description ?? undefined, ownerType: project.ownerType, ownerId: project.ownerId ?? '',
      sort: project.sort, slug: project.slug ?? '', public: project.public, contactEmail: project.contactEmail ?? '',
      formRef: project.formRef ?? '', startsAt: project.startsAt ?? '', endsAt: project.endsAt ?? '',
    }
  : {
      name: undefined, description: undefined, ownerType: props.owner?.ownerType ?? 'platform', ownerId: props.owner?.ownerId ?? '',
      sort: 0, slug: '', public: false, contactEmail: '', formRef: '', startsAt: '', endsAt: '',
    })

// An owner id belongs to one owner type.
watch(() => state.ownerType, () => {
  state.ownerId = ''
})

// The URL name follows the name until someone edits it (or the project had one already).
const slugTouched = ref(!!project?.slug)
watch(() => tr(state.name), (name) => {
  if (!slugTouched.value) state.slug = slugifyTeamName(name)
})
const onSlugInput = () => {
  slugTouched.value = true
}

// The image: a new file to upload after saving, or the stored one to keep or remove.
const imageFile = ref<File | null>(null)
const removeImage = ref(false)
const currentImage = computed(() => (removeImage.value ? null : project?.image ?? null))

const isEmpty = (value: Translated | null | undefined) =>
  value === undefined || value === null || (typeof value === 'string' ? !value.trim() : !Object.values(value).some(text => text.trim()))
const orNull = (value: string | undefined) => value?.trim() ? value.trim() : null
const isoOrNull = (value: string | undefined) => value ? new Date(value).toISOString() : null

async function saveImage(saved: StaffProject): Promise<StaffProject> {
  if (!config?.imageUpload) return saved
  if (imageFile.value) {
    const body = new FormData()
    body.append('file', imageFile.value)
    return $fetch<StaffProject>(teamsApi.admin.projectImage(saved.id), { method: 'PUT', body })
  }
  if (removeImage.value && saved.image) return $fetch<StaffProject>(teamsApi.admin.projectImage(saved.id), { method: 'DELETE' })
  return saved
}

async function save(event: FormSubmitEvent<State>) {
  const data = event.data
  const fields = {
    name: data.name,
    description: isEmpty(data.description) ? null : data.description,
    sort: data.sort ?? 0,
    slug: orNull(data.slug),
    public: data.public,
    contactEmail: orNull(data.contactEmail),
    formRef: orNull(data.formRef),
    startsAt: isoOrNull(data.startsAt),
    endsAt: isoOrNull(data.endsAt),
  }
  const saved = await run(
    async () => saveImage(props.project
      ? await $fetch<StaffProject>(teamsApi.admin.project(props.project.id), { method: 'PATCH', body: fields })
      : await $fetch<StaffProject>(teamsApi.admin.projects, { method: 'POST', body: { ...fields, ownerType: data.ownerType, ownerId: data.ownerType === 'platform' ? null : data.ownerId } })),
    { success: props.project
      ? t('projects.admin.saved', 'Saved {name}', { name: tr(data.name) })
      : t('projects.admin.created', 'Created {name}', { name: tr(data.name) }) },
  )
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    form-id="project-form"
    :title="project ? t('projects.admin.editTitle', 'Edit project') : t('projects.admin.create', 'Add project')"
    :submit-label="project ? t('projects.admin.saveProject', 'Save project') : t('projects.admin.createAction', 'Create project')"
    :loading="busy"
    @close="emit('close', false)"
  >
    <UForm
      id="project-form"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        name="name"
        :label="t('projects.admin.name', 'Name')"
        required
      >
        <TranslatedInput v-model="state.name" />
      </UFormField>
      <template v-if="!ownerFixed">
        <UFormField
          name="ownerType"
          :label="t('projects.admin.owner', 'Owner')"
          required
        >
          <USelect
            v-model="state.ownerType"
            :items="ownerTypeOptions"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="state.ownerType !== 'platform'"
          name="ownerId"
          :label="t('projects.admin.owner', 'Owner')"
          :description="t('projects.admin.ownerIdHelp', 'The operation the project belongs to.')"
          required
        >
          <OwnerSelect
            :model-value="state.ownerId || null"
            :type="state.ownerType"
            @update:model-value="(value: string | null | undefined) => state.ownerId = value ?? ''"
          />
        </UFormField>
      </template>
      <UFormField
        name="description"
        :label="t('projects.admin.description', 'Description')"
      >
        <TranslatedInput v-model="state.description" />
      </UFormField>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField
          name="startsAt"
          :label="t('projects.admin.startsAt', 'Starts')"
        >
          <DateInput
            v-model="state.startsAt"
            type="string"
          />
        </UFormField>
        <UFormField
          name="endsAt"
          :label="t('projects.admin.endsAt', 'Ends')"
        >
          <DateInput
            v-model="state.endsAt"
            type="string"
          />
        </UFormField>
      </div>

      <USeparator :label="t('projects.admin.publicPage', 'Public page')" />
      <UFormField
        name="public"
        :description="t('projects.admin.publicHelp', 'Lists the project on the public project pages. Leads and members choose themselves whether they are shown.')"
      >
        <USwitch
          v-model="state.public"
          :label="t('projects.admin.public', 'Show on the public pages')"
        />
      </UFormField>
      <UFormField
        name="slug"
        :label="t('projects.admin.slug', 'URL name')"
        :description="t('projects.admin.slugHelp', 'The address of the project\'s public page. Suggested from the name.')"
        :required="state.public"
      >
        <UInput
          v-model="state.slug"
          class="w-full"
          @update:model-value="onSlugInput"
        />
      </UFormField>
      <UFormField
        v-if="config?.imageUpload"
        name="image"
        :label="t('projects.admin.image', 'Image')"
        :description="t('projects.admin.imageHelp', 'A PNG, JPEG or WebP image, shown on the public pages.')"
      >
        <div class="flex flex-col gap-2">
          <div
            v-if="currentImage && !imageFile"
            class="flex items-center gap-3"
          >
            <img
              :src="currentImage"
              :alt="tr(state.name)"
              class="h-16 w-24 rounded-md object-cover"
            >
            <TooltipButton
              icon="i-lucide-trash-2"
              color="error"
              variant="ghost"
              :label="t('projects.admin.removeImage', 'Remove image')"
              :tooltip="t('projects.admin.removeImageHint', 'The image is deleted when you save')"
              @click="removeImage = true"
            />
          </div>
          <UFileUpload
            v-model="imageFile"
            accept="image/png,image/jpeg,image/webp"
            :label="t('projects.admin.imageDrop', 'Drop an image here')"
            class="min-h-32 w-full"
          />
        </div>
      </UFormField>
      <UFormField
        name="contactEmail"
        :label="t('projects.admin.contactEmail', 'Contact email')"
        :description="t('projects.admin.contactEmailHelp', 'Shown on the public page as a Contact button.')"
      >
        <UInput
          v-model="state.contactEmail"
          type="email"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="formRef"
        :label="t('projects.admin.form', 'Application form')"
        :description="t('projects.admin.formHelp', 'People apply through this form from the public page, while it is published.')"
      >
        <component
          :is="FormSelectField"
          v-if="hasFormSelect"
          v-model="state.formRef"
          value-key="id"
          class="w-full"
        />
        <UInput
          v-else
          v-model="state.formRef"
          :placeholder="t('projects.admin.formIdPlaceholder', 'The form\'s id (frm_...)')"
          class="w-full"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
