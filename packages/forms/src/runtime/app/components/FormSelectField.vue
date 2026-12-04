<script setup lang="ts">
import type { FormOption, FormStatus, FormSummaryDto, FormsPage } from '../../../types'
import { formsApi } from '../../utils'
import { $fetch, computed, onMounted, ref, useFormsPaths, useModuleT, useRuntimeConfig, watch } from '#imports'

// Picks a form: searches the forms by name (or slug) and holds the picked form's id or slug, so a module can store a
// form reference without its own picker. Works inside `UFormField`.
const props = withDefaults(defineProps<{
  /** What `v-model` holds: the form's `id` (stable) or its `slug` (readable, changes when the form is renamed). */
  valueKey?: 'id' | 'slug'
  /** Which forms are offered: one status, or `all` (drafts and published forms; archived forms only with `archived`). */
  status?: FormStatus | 'all'
  /**
   * The forms to choose from, instead of searching the forms list: for a module that offers only the forms it can use
   * (from its own route, so the caller does not need `forms:manage`). `status` does not apply to them.
   */
  items?: FormOption[]
  placeholder?: string
  /** Shows a button that clears the value. */
  clearable?: boolean
  /** Shows a button that opens the picked form in the admin (when the forms admin pages are installed). */
  adminLink?: boolean
  disabled?: boolean
}>(), { valueKey: 'id', status: 'published', items: undefined, placeholder: undefined, clearable: true, adminLink: true, disabled: false })

const model = defineModel<string | null | undefined>()
const emit = defineEmits<{
  /** The picked form (`undefined` once cleared), for callers that need more than the value. */
  change: [form: FormOption | undefined]
}>()

const t = useModuleT('forms')
const paths = useFormsPaths()
const adminPagesEnabled = !!(useRuntimeConfig().public.forms as { pages?: { adminForm?: string } } | undefined)?.pages?.adminForm

const toOption = ({ id, slug, name, status }: FormSummaryDto | FormOption): FormOption => ({ id, slug, name, status })

// --- Search (when no `items` are given): the admin forms list, searched by name and slug ---------------------------
const searchTerm = ref('')
const found = ref<FormOption[]>([])
const loading = ref(false)
let latest = 0
let timer: ReturnType<typeof setTimeout> | undefined

async function search(term: string) {
  const request = ++latest
  loading.value = true
  try {
    const page = await $fetch<FormsPage<FormSummaryDto>>(formsApi.admin.forms, {
      query: {
        q: term || undefined,
        sort: 'name',
        order: 'asc',
        pageSize: 20,
        // Templates are never public, so no module links to one.
        type: 'form',
        ...(props.status === 'all' ? { archived: 'false' } : { status: props.status }),
      },
    })
    if (request === latest) found.value = page.items.map(toOption)
  }
  catch {
    if (request === latest) found.value = []
  }
  finally {
    if (request === latest) loading.value = false
  }
}

watch(searchTerm, (term) => {
  if (props.items) return
  clearTimeout(timer)
  timer = setTimeout(() => search(term.trim()), 250)
})
watch(() => props.status, () => {
  if (!props.items) search(searchTerm.value.trim())
})
onMounted(() => {
  if (!props.items) search('')
})

// --- The picked form: kept so its name shows even when it is not among the results --------------------------------
const selected = ref<FormOption>()

async function resolve(value: string | null | undefined) {
  if (!value) {
    selected.value = undefined
    return
  }
  if (selected.value?.[props.valueKey] === value) return
  const known = (props.items ?? found.value).find(form => form[props.valueKey] === value)
  if (known) {
    selected.value = known
    return
  }
  // A value set from outside (a saved record): look it up, whatever its status.
  selected.value = undefined
  if (props.items) return
  try {
    const page = await $fetch<FormsPage<FormSummaryDto>>(formsApi.admin.forms, { query: { [props.valueKey]: value, pageSize: 1 } })
    const form = page.items[0]
    if (form && model.value === value) selected.value = toOption(form)
  }
  catch {
    // Unknown or not allowed: the raw value is shown.
  }
}
watch(model, resolve, { immediate: true })
watch(() => props.items, () => resolve(model.value))

// The options: the results (or the given items), with the picked form first when it is not among them.
const options = computed<FormOption[]>(() => {
  const list = props.items ?? found.value
  const current = model.value
  if (!current || list.some(form => form[props.valueKey] === current)) return list
  return [selected.value ?? { id: current, slug: current, name: current }, ...list]
})

const value = computed({
  get: () => model.value ?? undefined,
  set: (next: string | null | undefined) => {
    const form = next ? options.value.find(item => item[props.valueKey] === next) : undefined
    selected.value = form
    model.value = next || undefined
    emit('change', form)
  },
})

// The picked form when it is known (not just the raw value), for the admin link.
const picked = computed(() => {
  const current = model.value
  if (!current) return undefined
  return (props.items ?? found.value).find(form => form[props.valueKey] === current)
    ?? (selected.value?.[props.valueKey] === current ? selected.value : undefined)
})
const adminPath = computed(() => props.adminLink && adminPagesEnabled && picked.value ? paths('adminForm', { id: picked.value.id }) : undefined)

const statusLabel = (status: string) => t(`status.${status}`, status)
</script>

<template>
  <div
    class="flex w-full items-center gap-2"
    data-testid="form-select-field"
  >
    <USelectMenu
      v-model="value"
      v-model:search-term="searchTerm"
      :items="options"
      :value-key="valueKey"
      label-key="name"
      description-key="slug"
      :filter-fields="['name', 'slug']"
      :ignore-filter="!items"
      :loading="loading"
      :clear="clearable"
      :disabled="disabled"
      :placeholder="placeholder ?? t('select.placeholder', 'Choose a form')"
      :search-input="{ placeholder: t('select.search', 'Search forms by name'), icon: 'i-lucide-search' }"
      icon="i-lucide-clipboard-list"
      class="min-w-0 flex-1"
    >
      <template #item-description="{ item }">
        /{{ item.slug }}
      </template>
      <template #item-trailing="{ item }">
        <StatusBadge
          v-if="item.status"
          :status="item.status"
          :label="statusLabel(item.status)"
          :colors="{ archived: 'warning' }"
          size="sm"
        />
      </template>
      <template #empty>
        {{ loading ? t('select.loading', 'Loading forms…') : t('select.noMatches', 'No forms match your search.') }}
      </template>
    </USelectMenu>
    <TooltipButton
      v-if="adminPath"
      :to="adminPath"
      target="_blank"
      color="neutral"
      variant="outline"
      icon="i-lucide-external-link"
      :aria-label="t('select.open', 'Open the form')"
      :tooltip="t('select.openHint', 'Open the form in the editor, in a new tab')"
      data-testid="form-select-field-open"
    />
  </div>
</template>
