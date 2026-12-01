<script setup lang="ts">
import { appPhoneCountryOf, composePhone, countryName, defaultPhoneCountry, localeRegion, parsePhone, phoneCountries } from '../../shared/phone'
import { computed, ref, useAppConfig, useNuxtApp, useUiT, watch } from '#imports'

const props = defineProps<{
  /** ISO 3166-1 alpha-2 codes of the countries offered, in this order. Every country when empty. */
  countries?: string[]
  /**
   * The country preselected for an empty value or a number without `+`. Defaults to `appConfig.frigearUi.phoneCountry`,
   * then the region of the current language, then the first country offered.
   */
  defaultCountry?: string
  placeholder?: string
  /** Language of the country names. Defaults to the app's current language. */
  locale?: string
  /** Name of the country selector for assistive technology. Defaults to "Country". */
  countryLabel?: string
  disabled?: boolean
}>()
/** The single merged value, e.g. `+4512345678`; `undefined` without digits. */
const model = defineModel<string | null | undefined>()

const t = useUiT('phone')
const appConfig = useAppConfig()
const nuxtApp = useNuxtApp() as { $i18n?: { locale?: { value?: string } } }
const locale = computed(() => props.locale ?? nuxtApp.$i18n?.locale?.value)

const fallbackCountry = () => defaultPhoneCountry(props.countries, [props.defaultCountry, appPhoneCountryOf(appConfig), localeRegion(locale.value)])

const initial = parsePhone(model.value ?? '', props.countries, fallbackCountry())
const country = ref(initial.country)
const national = ref(initial.national)

const countries = computed(() => phoneCountries(props.countries))
const items = computed(() => countries.value.map(({ code, dial, flag }) => ({
  value: code,
  label: `${flag} ${countryName(code, locale.value)} (+${dial})`,
  short: `${flag} +${dial}`,
})))
const current = computed(() => items.value.find(item => item.value === country.value))
const label = computed(() => props.countryLabel ?? t('country', 'Country'))

// Keep country and number in step with a value set from outside (a reset form, preset answers).
watch(model, (value) => {
  if ((value ?? '') === composePhone(country.value, national.value)) return
  const parsed = parsePhone(value ?? '', props.countries, fallbackCountry(), country.value)
  country.value = parsed.country
  national.value = parsed.national
})

// The offered countries can change while the input is shown (the form builder).
watch(() => props.countries, () => {
  if (!countries.value.some(item => item.code === country.value)) country.value = fallbackCountry()
}, { deep: true })

watch([country, national], () => {
  model.value = composePhone(country.value, national.value) || undefined
})
</script>

<template>
  <UFieldGroup class="w-full">
    <USelectMenu
      v-model="country"
      :items="items"
      value-key="value"
      :disabled="disabled"
      :search-input="{ placeholder: label }"
      :aria-label="label"
      :ui="{ base: 'w-28 shrink-0', content: 'min-w-72' }"
    >
      <template #default>
        <span class="truncate">{{ current?.short }}</span>
      </template>
    </USelectMenu>
    <UInput
      v-model="national"
      type="tel"
      inputmode="tel"
      autocomplete="tel-national"
      :placeholder="placeholder"
      :disabled="disabled"
      class="w-full"
    />
  </UFieldGroup>
</template>
