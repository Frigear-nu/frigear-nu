<script setup lang="ts">
import type { CompanyLookupCountry, FieldLookup, FormField } from '../../../types'
import { countryName, setLookup } from '../../utils'
import { useFormsLocale } from '../composables/useForms'
import { useFormBuilderLabels } from '../composables/useFormBuilderLabels'
import { computed, useModuleT, useRuntimeConfig } from '#imports'

// Company register lookup of a selected `text` field: the country whose register is asked, and which other text fields
// the company found fills. Only countries the host gave a driver are offered.
const props = defineProps<{
  field: FormField
  /** The fields the lookup may fill (other text and textarea fields). */
  fillFields: FormField[]
}>()
const emit = defineEmits<{ patch: [patch: Partial<FormField>] }>()

const t = useModuleT('forms')
const locale = useFormsLocale()
const { summary } = useFormBuilderLabels()

const registers: Record<CompanyLookupCountry, string> = { DK: 'CVR', NO: 'Enhetsregisteret' }
const countries = (useRuntimeConfig().public.forms as { companyLookup?: { countries?: CompanyLookupCountry[] } } | undefined)
  ?.companyLookup?.countries ?? []

const OFF = 'off'
const countryItems = computed(() => {
  // A lookup copied from a form of another site keeps its country, marked, instead of silently disappearing.
  const current = props.field.lookup?.country
  const codes = current && !countries.includes(current) ? [...countries, current] : countries
  return [
    { value: OFF, label: t('builder.lookupOff', 'Off') },
    ...codes.map(code => ({
      value: code,
      label: `${countryName(code, locale.value)} (${registers[code] ?? code})`,
      ...(countries.includes(code) ? {} : { suffix: t('builder.lookupNoDriver', 'not set up: a plain text field') }),
    })),
  ]
})
const visible = computed(() => countries.length > 0 || !!props.field.lookup)

type FillPart = keyof NonNullable<FieldLookup['fill']>
const parts = computed<{ part: FillPart, label: string }[]>(() => [
  { part: 'name', label: t('builder.lookupFillName', 'Company name') },
  { part: 'address', label: t('builder.lookupFillAddress', 'Address') },
  { part: 'postalCode', label: t('builder.lookupFillPostalCode', 'Postal code') },
  { part: 'city', label: t('builder.lookupFillCity', 'City') },
])
const fieldItems = computed(() => props.fillFields.map(field => ({ value: field.key, label: summary(field), suffix: field.key })))

function setCountry(value: string) {
  emit('patch', { lookup: setLookup(props.field.lookup, { country: value === OFF ? null : value as CompanyLookupCountry }) })
}
function setFill(part: FillPart, key: string | undefined) {
  emit('patch', { lookup: setLookup(props.field.lookup, { fill: part, key }) })
}
</script>

<template>
  <template v-if="visible">
    <UFormField
      :label="t('builder.lookup', 'Company lookup')"
      :description="t('builder.lookupHint', 'Visitors enter a company number or search by name, and the fields below are filled from the register.')"
    >
      <USelect
        :model-value="field.lookup?.country ?? OFF"
        :items="countryItems"
        class="w-full"
        @update:model-value="setCountry($event as string)"
      >
        <template #item-trailing="{ item }">
          <span class="text-xs text-muted">{{ (item as { suffix?: string }).suffix }}</span>
        </template>
      </USelect>
    </UFormField>
    <div
      v-if="field.lookup"
      class="grid grid-cols-2 gap-2"
    >
      <UFormField
        v-for="{ part, label } in parts"
        :key="part"
        :label="label"
      >
        <USelectMenu
          :model-value="field.lookup.fill?.[part]"
          :items="fieldItems"
          value-key="value"
          :placeholder="t('builder.lookupFillNone', 'Not filled')"
          clear
          :content="{ align: 'start' }"
          :ui="{ content: 'min-w-72' }"
          class="w-full"
          @update:model-value="setFill(part, ($event as string | null | undefined) ?? undefined)"
        >
          <template #item-trailing="{ item }">
            <span class="font-mono text-xs text-muted">{{ item.suffix }}</span>
          </template>
        </USelectMenu>
      </UFormField>
    </div>
  </template>
</template>
