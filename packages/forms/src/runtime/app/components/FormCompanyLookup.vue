<script setup lang="ts">
import type { Company, FieldLookup } from '../../../types'
import { formsApi, isValidCompanyNumber, normalizeCompanyNumber } from '../../utils'
import { $fetch, computed, ref, useModuleT, watch } from '#imports'

const props = defineProps<{
  lookup: FieldLookup
  placeholder?: string
}>()
const model = defineModel<string | undefined>()
const emit = defineEmits<{
  /** Answers for other fields, keyed by field key. `overwrite`: the visitor picked the company, so replace answers. */
  fill: [values: Record<string, string>, overwrite: boolean]
}>()

const t = useModuleT('forms')

type Notice = 'invalid' | 'notFound' | 'inactive' | 'unavailable'
const notice = ref<Notice>()
const found = ref<Company>()
const checking = ref(false)
let checked = ''

const fetchCompanies = (query: { number: string } | { name: string }) =>
  $fetch<Company[]>(formsApi.lookupCompany, { query: { country: props.lookup.country, ...query } })

function fillFrom(company: Company, overwrite: boolean) {
  const values: Record<string, string> = {}
  for (const [part, key] of Object.entries(props.lookup.fill ?? {}) as [keyof NonNullable<FieldLookup['fill']>, string | undefined][]) {
    if (key && company[part]) values[key] = company[part]
  }
  if (Object.keys(values).length) emit('fill', values, overwrite)
}

/** Checks the typed number once it is complete; warns, never blocks. */
async function check() {
  const value = normalizeCompanyNumber(props.lookup.country, model.value)
  if (value === checked) return
  checked = value
  found.value = undefined
  notice.value = undefined
  if (!value) return
  if (!isValidCompanyNumber(props.lookup.country, value)) {
    notice.value = 'invalid'
    return
  }
  checking.value = true
  try {
    const [company] = await fetchCompanies({ number: value })
    if (checked !== value) return
    if (!company) notice.value = 'notFound'
    else {
      found.value = company
      if (!company.active) notice.value = 'inactive'
      fillFrom(company, false)
    }
  }
  catch {
    if (checked === value) notice.value = 'unavailable'
  }
  finally {
    checking.value = false
  }
}

// Name search: the visitor does not know the number.
const searchOpen = ref(false)
const searchTerm = ref('')
const results = ref<Company[]>([])
const searching = ref(false)
const searched = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(searchTerm, (term) => {
  clearTimeout(timer)
  const name = term.trim()
  if (name.length < 2) {
    results.value = []
    searched.value = false
    return
  }
  timer = setTimeout(async () => {
    searching.value = true
    try {
      const companies = await fetchCompanies({ name })
      if (searchTerm.value.trim() === name) results.value = companies
    }
    catch {
      results.value = []
    }
    finally {
      searching.value = false
      searched.value = true
    }
  }, 300)
})

function pick(company: Company) {
  model.value = company.number
  checked = company.number
  found.value = company
  notice.value = company.active ? undefined : 'inactive'
  fillFrom(company, true)
  searchOpen.value = false
}

// What the country's number is called, for the format warning.
const numberNames: Record<FieldLookup['country'], string> = { DK: 'CVR number (8 digits)', NO: 'organisation number (9 digits)' }
const numberName = computed(() => t(`companyLookup.numberName.${props.lookup.country}`, numberNames[props.lookup.country]))

const noticeText = computed(() => {
  switch (notice.value) {
    case 'invalid': return t('companyLookup.invalid', 'This does not look like a {number}. You can still send the form.', { number: numberName.value })
    case 'notFound': return t('companyLookup.notFound', 'We could not find a company with this number. Check the number; you can still send the form.')
    case 'inactive': return t('companyLookup.inactive', 'This company is registered as no longer active. Check the number; you can still send the form.')
    case 'unavailable': return t('companyLookup.unavailable', 'The company register could not be checked right now. You can still send the form.')
    default: return undefined
  }
})
</script>

<template>
  <div class="space-y-2">
    <UInput
      v-model="model"
      inputmode="numeric"
      autocomplete="off"
      :placeholder="placeholder"
      :loading="checking"
      class="w-full"
      :ui="{ trailing: 'pe-1' }"
      @blur="check"
    >
      <template #trailing>
        <UPopover
          v-model:open="searchOpen"
          :content="{ align: 'end' }"
        >
          <TooltipButton
            color="neutral"
            variant="link"
            size="sm"
            icon="i-lucide-search"
            :aria-label="t('companyLookup.search', 'Find the company by name')"
            :tooltip="t('companyLookup.searchHint', 'Search the company register by name and fill in the number')"
          />
          <template #content>
            <div
              class="w-80 max-w-[calc(100vw-2rem)] space-y-2 p-2"
              data-testid="company-lookup-search"
            >
              <UInput
                v-model="searchTerm"
                icon="i-lucide-building-2"
                :loading="searching"
                :placeholder="t('companyLookup.searchPlaceholder', 'Company name')"
                autofocus
                class="w-full"
              />
              <ul
                v-if="results.length"
                class="max-h-64 overflow-y-auto"
              >
                <li
                  v-for="company in results"
                  :key="company.number"
                >
                  <button
                    type="button"
                    class="w-full rounded-md px-2 py-1.5 text-start text-sm hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none"
                    @click="pick(company)"
                  >
                    <span class="block font-medium">{{ company.name }}</span>
                    <span class="block text-xs text-muted">
                      {{ company.number }}<template v-if="company.city"> · {{ company.city }}</template>
                      <template v-if="!company.active"> · {{ t('companyLookup.ceased', 'Not active') }}</template>
                    </span>
                  </button>
                </li>
              </ul>
              <p
                v-else-if="searched && !searching"
                class="px-2 py-1 text-sm text-muted"
              >
                {{ t('companyLookup.noMatches', 'No companies found.') }}
              </p>
            </div>
          </template>
        </UPopover>
      </template>
    </UInput>
    <p
      v-if="found && found.active"
      class="text-sm text-muted"
      data-testid="company-lookup-found"
    >
      {{ [found.name, found.city].filter(Boolean).join(', ') }}
    </p>
    <UAlert
      v-if="noticeText"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :title="noticeText"
      data-testid="company-lookup-notice"
    />
  </div>
</template>
