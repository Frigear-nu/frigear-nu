<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { z } from 'zod'
import type { StaffTeam, StaffTeamLadder } from '../utils/admin-team'
import { TEAM_OWNER_TYPES } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import { DEFAULT_TEAM_KIND } from '../../utils/ladders'
import { TEAM_SLUG_PATTERN, isReservedTeamSlug, slugifyTeamName } from '../../utils/slug'
import type { TeamOwner, Translated } from '../../../types'
import { $fetch, computed, reactive, ref, resolveComponent, useAction, useLazyFetch, useModuleT, useRuntimeConfig, useTeamsTranslate, watch } from '#imports'

defineOptions({ name: 'TeamFormSlideover' })

// Create and edit form of a team, opened with `useOverlay()` by `useTeamActions()`: it closes with the saved team, or
// `false` when cancelled. `owner` fixes the owner (the Teams tab of an operation). The owner and kind are fixed once
// the team exists. The public page fields: a URL name (suggested from the name until edited), the public switch, an
// image (`teams.imageUpload`), a contact address, the dates and the form people apply with.
const props = defineProps<{ team?: StaffTeam, owner?: TeamOwner }>()
const emit = defineEmits<{ close: [saved: StaffTeam | false] }>()

const t = useModuleT('teams')
const tr = useTeamsTranslate()
const { busy, run } = useAction()
const config = useRuntimeConfig().public.teams
const { data: ladders } = useLazyFetch<StaffTeamLadder[]>(teamsApi.admin.ladders, { default: () => [] })

// The form picker of `@frigear-nu/forms` (`FormSelectField`, `value-key="id"`), when forms is installed and ships it;
// otherwise a text input for the form's id (a slug works too). Stored by id: a slug can be renamed. `resolveComponent` answers the name itself for a component nobody registered.
const FormSelectField = config?.forms ? resolveComponent('FormSelectField') : 'FormSelectField'
const hasFormSelect = typeof FormSelectField !== 'string'

const ownerFixed = computed(() => !!props.team || !!props.owner)
const kindOptions = computed(() => tr.kindItems(ladders.value))
const ownerTypeOptions = computed(() => TEAM_OWNER_TYPES.map(value => ({ label: t(`admin.ownerTypes.${value}`, value === 'platform' ? 'Platform' : 'Operation'), value })))

const schema = z.object({
  name: z.custom<Translated | undefined>().refine(value => !!tr(value).trim(), t('admin.nameRequired', 'Enter a name.')),
  description: z.custom<Translated | undefined>().optional(),
  kind: z.string().min(1, t('admin.kindRequired', 'Choose a kind.')),
  ownerType: z.string().min(1),
  ownerId: z.string().trim().optional(),
  capacity: z.number().int().min(0).optional(),
  sort: z.number().int().optional(),
  slug: z.string().trim().optional()
    .refine(slug => !slug || TEAM_SLUG_PATTERN.test(slug), t('admin.slugInvalid', 'Use lowercase letters, numbers and dashes.'))
    .refine(slug => !slug || !isReservedTeamSlug(slug), t('admin.slugReserved', 'This URL name is reserved.')),
  public: z.boolean(),
  contactEmail: z.string().trim().optional().refine(value => !value || z.email().safeParse(value).success, t('admin.contactEmailInvalid', 'Enter an email address.')),
  formRef: z.string().trim().max(128).optional(),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
})
  .refine(value => value.ownerType === 'platform' || !!value.ownerId, { message: t('admin.ownerIdRequired', 'Choose the owner.'), path: ['ownerId'] })
  .refine(value => !value.public || !!value.slug, { message: t('admin.slugRequiredPublic', 'A public team needs a URL name.'), path: ['slug'] })
  .refine(value => !value.startsAt || !value.endsAt || new Date(value.endsAt) >= new Date(value.startsAt), { message: t('admin.endsBeforeStart', 'The end cannot be before the start.'), path: ['endsAt'] })

type State = z.output<typeof schema>

const team = props.team
const state = reactive<State>(team
  ? {
      name: team.name, description: team.description ?? undefined, kind: team.kind, ownerType: team.ownerType, ownerId: team.ownerId ?? '',
      capacity: team.capacity ?? undefined, sort: team.sort, slug: team.slug ?? '', public: team.public, contactEmail: team.contactEmail ?? '',
      formRef: team.formRef ?? '', startsAt: team.startsAt ?? '', endsAt: team.endsAt ?? '',
    }
  : {
      name: undefined, description: undefined, kind: DEFAULT_TEAM_KIND, ownerType: props.owner?.ownerType ?? 'platform', ownerId: props.owner?.ownerId ?? '',
      capacity: undefined, sort: 0, slug: '', public: false, contactEmail: '', formRef: '', startsAt: '', endsAt: '',
    })

// An owner id belongs to one owner type.
watch(() => state.ownerType, () => {
  state.ownerId = ''
})

// The URL name follows the name until someone edits it (or the team had one already).
const slugTouched = ref(!!team?.slug)
watch(() => tr(state.name), (name) => {
  if (!slugTouched.value) state.slug = slugifyTeamName(name)
})
const onSlugInput = () => {
  slugTouched.value = true
}

// The image: a new file to upload after saving, or the stored one to keep or remove.
const imageFile = ref<File | null>(null)
const removeImage = ref(false)
const currentImage = computed(() => (removeImage.value ? null : team?.image ?? null))

const isEmpty = (value: Translated | null | undefined) =>
  value === undefined || value === null || (typeof value === 'string' ? !value.trim() : !Object.values(value).some(text => text.trim()))
const orNull = (value: string | undefined) => value?.trim() ? value.trim() : null
const isoOrNull = (value: string | undefined) => value ? new Date(value).toISOString() : null

async function saveImage(saved: StaffTeam): Promise<StaffTeam> {
  if (!config?.imageUpload) return saved
  if (imageFile.value) {
    const body = new FormData()
    body.append('file', imageFile.value)
    return $fetch<StaffTeam>(teamsApi.admin.image(saved.id), { method: 'PUT', body })
  }
  if (removeImage.value && saved.image) return $fetch<StaffTeam>(teamsApi.admin.image(saved.id), { method: 'DELETE' })
  return saved
}

async function save(event: FormSubmitEvent<State>) {
  const data = event.data
  const fields = {
    name: data.name,
    description: isEmpty(data.description) ? null : data.description,
    capacity: data.capacity ?? null,
    sort: data.sort ?? 0,
    slug: orNull(data.slug),
    public: data.public,
    contactEmail: orNull(data.contactEmail),
    formRef: orNull(data.formRef),
    startsAt: isoOrNull(data.startsAt),
    endsAt: isoOrNull(data.endsAt),
  }
  const saved = await run(
    async () => saveImage(props.team
      ? await $fetch<StaffTeam>(teamsApi.admin.team(props.team.id), { method: 'PATCH', body: fields })
      : await $fetch<StaffTeam>(teamsApi.admin.teams, { method: 'POST', body: { ...fields, kind: data.kind, ownerType: data.ownerType, ownerId: data.ownerType === 'platform' ? null : data.ownerId } })),
    { success: props.team
      ? t('admin.saved', 'Saved {name}', { name: tr(data.name) })
      : t('admin.created', 'Created {name}', { name: tr(data.name) }) },
  )
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    form-id="team-form"
    :title="team ? t('admin.editTitle', 'Edit team') : t('admin.create', 'Add team')"
    :submit-label="team ? t('admin.saveTeam', 'Save team') : t('admin.createAction', 'Create team')"
    :loading="busy"
    @close="emit('close', false)"
  >
    <UForm
      id="team-form"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        name="name"
        :label="t('admin.name', 'Name')"
        required
      >
        <TranslatedInput v-model="state.name" />
      </UFormField>
      <UFormField
        name="kind"
        :label="t('admin.kind', 'Kind')"
        :description="t('admin.kindHelp', 'The kind decides the role ladder of its members.')"
        required
      >
        <USelect
          v-model="state.kind"
          :items="kindOptions"
          :disabled="!!team"
          class="w-full"
        />
      </UFormField>
      <template v-if="!ownerFixed">
        <UFormField
          name="ownerType"
          :label="t('admin.ownerType', 'Owner')"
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
          :label="t('admin.ownerId', 'Owner')"
          :description="t('admin.ownerIdHelp', 'The operation the team works at.')"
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
        name="capacity"
        :label="t('admin.capacity', 'Capacity')"
        :description="t('admin.capacityHelp', 'How many people the team needs.')"
      >
        <UInputNumber
          v-model="state.capacity"
          :min="0"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="description"
        :label="t('admin.description', 'Description')"
      >
        <TranslatedInput v-model="state.description" />
      </UFormField>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField
          name="startsAt"
          :label="t('admin.startsAt', 'Starts')"
        >
          <DateInput
            v-model="state.startsAt"
            type="string"
          />
        </UFormField>
        <UFormField
          name="endsAt"
          :label="t('admin.endsAt', 'Ends')"
        >
          <DateInput
            v-model="state.endsAt"
            type="string"
          />
        </UFormField>
      </div>

      <USeparator :label="t('admin.publicPage', 'Public page')" />
      <UFormField
        name="public"
        :description="t('admin.publicHelp', 'Lists the team on the public team pages. Members choose themselves whether they are shown.')"
      >
        <USwitch
          v-model="state.public"
          :label="t('admin.public', 'Show on the public pages')"
        />
      </UFormField>
      <UFormField
        name="slug"
        :label="t('admin.slug', 'URL name')"
        :description="t('admin.slugHelp', 'The address of the team\'s public page. Suggested from the name.')"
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
        :label="t('admin.image', 'Image')"
        :description="t('admin.imageHelp', 'A PNG, JPEG or WebP image, shown on the public pages.')"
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
              :label="t('admin.removeImage', 'Remove image')"
              :tooltip="t('admin.removeImageHint', 'The image is deleted when you save')"
              @click="removeImage = true"
            />
          </div>
          <UFileUpload
            v-model="imageFile"
            accept="image/png,image/jpeg,image/webp"
            :label="t('admin.imageDrop', 'Drop an image here')"
            class="min-h-32 w-full"
          />
        </div>
      </UFormField>
      <UFormField
        name="contactEmail"
        :label="t('admin.contactEmail', 'Contact email')"
        :description="t('admin.contactEmailHelp', 'Shown on the public page as a Contact button.')"
      >
        <UInput
          v-model="state.contactEmail"
          type="email"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="formRef"
        :label="t('admin.form', 'Application form')"
        :description="t('admin.formHelp', 'People apply through this form from the public page, while it is published.')"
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
          :placeholder="t('admin.formIdPlaceholder', 'The form\'s id (frm_...)')"
          class="w-full"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
