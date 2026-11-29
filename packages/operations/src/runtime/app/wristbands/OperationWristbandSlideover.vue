<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { z } from 'zod'
import type { UserPickerOption } from '@frigear-nu/users/api'
import { operationsApi } from '../../utils/api'
import {
  OPERATION_WRISTBAND_NOTE_MAX_LENGTH,
  OPERATION_WRISTBAND_NUMBER_MAX_LENGTH,
  isOperationWristbandNfcUid,
  normalizeOperationWristbandNfcUid,
} from '../../utils/wristbands'
import type { OperationWristbandDto } from '../../../types'
import { $fetch, computed, reactive, ref, useErrorToast, useModuleT, useToast } from '#imports'

defineOptions({ name: 'OperationWristbandSlideover' })

// Adds, edits or replaces a wristband (`useOperationWristbandActions`). Add: a person (the shared `UserPicker` of
// `@frigear-nu/users`, on the operation's own people search), the number, the NFC UID and a note. Edit (`wristband`):
// the number, UID and note; the person stays. Replace (`replaceFor`): a new band for the person of that band, which
// becomes lost. Closes with the saved band, or `false`.
const props = defineProps<{
  operationId: string
  wristband?: OperationWristbandDto
  replaceFor?: OperationWristbandDto
}>()
const emit = defineEmits<{ close: [saved: OperationWristbandDto | false] }>()

const t = useModuleT('operations')
const toast = useToast()
const showError = useErrorToast()
const busy = ref(false)

const editing = computed(() => !!props.wristband)
const fixedPerson = props.wristband?.user ?? props.replaceFor?.user ?? null
const personName = (person: { name: string | null, email?: string | null } | null, id?: number) => person?.name || person?.email || (id ? `#${id}` : '')
const picked = ref<UserPickerOption | null>(fixedPerson ? { id: fixedPerson.id, name: fixedPerson.name, email: fixedPerson.email, avatar: fixedPerson.avatar } : null)
// The person wears a band here already (409 `wristband_active_exists`): offer to replace it.
const activeExists = ref(false)

type State = { userId: number | undefined, number: string, nfcUid: string, note: string }
const state = reactive<State>({
  userId: props.wristband?.userId ?? props.replaceFor?.userId,
  number: props.wristband?.number ?? '',
  nfcUid: props.wristband?.nfcUid ?? '',
  note: props.wristband?.note ?? '',
})

const schema = z.object({
  userId: z.number({ error: t('wristbands.personRequired', 'Choose a person.') }).int().positive(),
  number: z.string().trim()
    .min(1, t('wristbands.numberRequired', 'Enter the wristband number.'))
    .max(OPERATION_WRISTBAND_NUMBER_MAX_LENGTH),
  nfcUid: z.string().refine(
    value => !value.trim() || isOperationWristbandNfcUid(normalizeOperationWristbandNfcUid(value)),
    t('wristbands.nfcInvalid', 'An NFC UID is 8, 14 or 20 hexadecimal characters (0-9, A-F).'),
  ),
  note: z.string().max(OPERATION_WRISTBAND_NOTE_MAX_LENGTH),
})

/** Writes the UID the way it is stored, so the person sees what is saved. */
function normalizeNfc() {
  if (state.nfcUid.trim()) state.nfcUid = normalizeOperationWristbandNfcUid(state.nfcUid)
}

const title = computed(() => {
  if (props.replaceFor) return t('wristbands.replaceTitle', 'Replace wristband')
  return editing.value ? t('wristbands.editTitle', 'Edit wristband') : t('wristbands.addTitle', 'Add wristband')
})
const description = computed(() => {
  if (props.replaceFor) {
    return t('wristbands.replaceDescription', '{name}\'s wristband {number} is marked lost, and the new one becomes their active band.', {
      name: personName(fixedPerson, props.replaceFor.userId),
      number: props.replaceFor.number,
    })
  }
  return editing.value
    ? t('wristbands.editDescription', 'Fix the number, the NFC UID or the note. To give the person another band, replace it.')
    : t('wristbands.addDescription', 'Link a wristband to a person. Each person wears one active band per operation.')
})
const submitLabel = computed(() => {
  if (props.replaceFor) return t('wristbands.replaceAction', 'Replace wristband')
  return editing.value ? t('wristbands.saveAction', 'Save wristband') : t('wristbands.addAction', 'Add wristband')
})

type ApiError = { statusCode?: number, data?: { data?: { code?: string } } }

async function submit(data: State, replace: boolean) {
  busy.value = true
  activeExists.value = false
  try {
    const nfcUid = data.nfcUid.trim() ? normalizeOperationWristbandNfcUid(data.nfcUid) : null
    const note = data.note.trim() || null
    const saved = props.wristband
      ? await $fetch<OperationWristbandDto>(operationsApi.admin.wristband(props.operationId, props.wristband.id), {
          method: 'PATCH',
          body: { number: data.number.trim(), nfcUid, note },
        })
      : await $fetch<OperationWristbandDto>(operationsApi.admin.wristbands(props.operationId), {
          method: 'POST',
          body: { userId: data.userId, number: data.number.trim(), nfcUid, note, ...(replace ? { replace: true } : {}) },
        })
    const name = personName(saved.user, saved.userId)
    toast.add({
      title: props.wristband
        ? t('wristbands.saved', 'Saved wristband {number} of {name}', { number: saved.number, name })
        : t('wristbands.addedToast', 'Gave {name} wristband {number}', { number: saved.number, name }),
      color: 'success',
      icon: 'i-lucide-check',
    })
    emit('close', saved)
  }
  catch (e) {
    const error = e as ApiError
    if (error.statusCode === 409 && error.data?.data?.code === 'wristband_active_exists') activeExists.value = true
    else showError(e, t('wristbands.saveFailed', 'The wristband could not be saved'))
  }
  finally {
    busy.value = false
  }
}

const save = (event: FormSubmitEvent<State>) => submit(event.data, !!props.replaceFor)
const replaceInstead = () => submit(state, true)
</script>

<template>
  <FormSlideover
    form-id="operation-wristband-form"
    :title="title"
    :description="description"
    :submit-label="submitLabel"
    :loading="busy"
    @close="emit('close', false)"
  >
    <UForm
      id="operation-wristband-form"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UAlert
        v-if="activeExists"
        color="warning"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="t('wristbands.activeExistsTitle', 'This person has a wristband already')"
        :description="t('wristbands.activeExistsDescription', 'Replace it: their current band is marked lost and this one becomes active.')"
        :actions="[{ label: t('wristbands.replaceAction', 'Replace wristband'), icon: 'i-lucide-replace', color: 'warning', onClick: replaceInstead }]"
        data-wristband-active-exists
      />
      <UFormField
        name="userId"
        :label="t('wristbands.person', 'Person')"
        :description="fixedPerson || editing ? undefined : t('wristbands.personHelp', 'Search by name or email.')"
        required
      >
        <UserPicker
          v-model="state.userId"
          :endpoint="operationsApi.admin.wristbandPeople(operationId)"
          :selected="picked ? [picked] : []"
          :disabled="editing || !!replaceFor"
          :create="false"
          :placeholder="t('wristbands.searchPeople', 'Search people')"
          @picked="(user: UserPickerOption) => picked = user"
        />
      </UFormField>
      <UFormField
        name="number"
        :label="t('wristbands.number', 'Wristband number')"
        :description="t('wristbands.numberHelp', 'The number printed on the band (its barcode).')"
        required
      >
        <UInput
          v-model="state.number"
          autocomplete="off"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="nfcUid"
        :label="t('wristbands.nfcUid', 'NFC UID')"
        :description="t('wristbands.nfcUidHelp', 'Optional. The chip\'s UID as a reader shows it: 8, 14 or 20 hex characters; colons and spaces are dropped.')"
      >
        <UInput
          v-model="state.nfcUid"
          autocomplete="off"
          class="w-full font-mono"
          @blur="normalizeNfc"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('wristbands.note', 'Note')"
      >
        <UTextarea
          v-model="state.note"
          :rows="2"
          autoresize
          class="w-full"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
