<script setup lang="ts">
import { refDebounced } from '@vueuse/core'
import { teamsApi } from '../../utils/api'
import type { TeamsOwnerOptionDto, TeamsOwnerOptionsDto } from '../../../types'
import { $fetch, computed, onMounted, ref, useModuleT, useTeamsTranslate, watch } from '#imports'

defineOptions({ name: 'OwnerSelect' })

// Picks an owner of `type` (an operation, a team, or a type an app adds) by name, bound to the owner's id (`v-model`).
// It searches `GET /api/admin/teams/owners` (`teams:owner:search`, staff with `teams:manage`) as the user types, and
// loads the current owner's name with `?id=`. When no module can search owners of the type, or the route refuses or
// fails, the id is typed in instead.
const props = defineProps<{ type: string, disabled?: boolean, placeholder?: string }>()
const model = defineModel<string | null>()

const t = useModuleT('teams')
const tr = useTeamsTranslate()

const search = ref('')
// The search term, 250 ms after the last keystroke.
const q = refDebounced(search, 250)

const results = ref<TeamsOwnerOptionDto[]>([])
// The owner the model holds, with its label (from the results or `?id=`).
const current = ref<TeamsOwnerOptionDto | null>(null)
// `null` until the route answers for this type.
const searchable = ref<boolean | null>(null)
const failed = ref(false)
const loading = ref(false)
// Answers of an older type or term are dropped.
let generation = 0

const fallback = computed(() => failed.value || searchable.value === false)

async function fetchOwners(query: Record<string, string>): Promise<TeamsOwnerOptionsDto | null> {
  try {
    return await $fetch<TeamsOwnerOptionsDto>(teamsApi.admin.owners, { query: { type: props.type, ...query } })
  }
  catch {
    failed.value = true
    return null
  }
}

async function runSearch() {
  if (!props.type) return
  const run = ++generation
  loading.value = true
  const answer = await fetchOwners({ q: q.value.trim() })
  if (run !== generation) return
  loading.value = false
  if (!answer) return
  searchable.value = answer.searchable
  results.value = answer.items
}

async function loadCurrent() {
  const id = model.value
  if (!id || !props.type || current.value?.id === id) return
  const known = results.value.find(item => item.id === id)
  if (known) {
    current.value = known
    return
  }
  const type = props.type
  const answer = await fetchOwners({ id })
  if (type !== props.type || id !== model.value || !answer) return
  if (!answer.searchable) searchable.value = false
  // An id nobody knows stays selected, labelled with the id itself.
  current.value = answer.items[0] ?? { id, label: id }
}

watch(q, () => void runSearch())
watch(() => props.type, () => {
  results.value = []
  current.value = null
  searchable.value = null
  failed.value = false
  void runSearch()
  void loadCurrent()
})
watch(model, () => void loadCurrent())
onMounted(() => {
  void runSearch()
  void loadCurrent()
})

type Item = { label: string, value: string }
const toItem = (owner: TeamsOwnerOptionDto): Item => ({ label: tr(owner.label) || owner.id, value: owner.id })
const items = computed<Item[]>(() => {
  const found = results.value.map(toItem)
  const selected = current.value && current.value.id === model.value ? current.value : null
  return selected && !found.some(item => item.value === selected.id) ? [toItem(selected), ...found] : found
})

function select(value: string | null | undefined) {
  const id = value || null
  current.value = (id && results.value.find(item => item.id === id)) || null
  model.value = id
}
</script>

<template>
  <UInput
    v-if="fallback"
    :model-value="model ?? ''"
    class="w-full"
    :disabled="disabled"
    :placeholder="placeholder ?? t('ownerSelect.typed', 'The owner\'s id')"
    @update:model-value="(value: string | number) => model = String(value).trim() || null"
  />
  <USelectMenu
    v-else
    v-model:search-term="search"
    :model-value="model ?? undefined"
    :items="items"
    value-key="value"
    ignore-filter
    class="w-full"
    :loading="loading || searchable === null"
    :disabled="disabled"
    :placeholder="placeholder ?? t('ownerSelect.placeholder', 'Choose an owner')"
    :search-input="{ placeholder: t('ownerSelect.search', 'Search by name') }"
    data-owner-select
    @update:model-value="select"
  >
    <template #empty>
      {{ loading ? t('ownerSelect.searching', 'Searching...') : t('ownerSelect.empty', 'No owner matches') }}
    </template>
  </USelectMenu>
</template>
