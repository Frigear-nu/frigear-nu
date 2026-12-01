<script setup lang="ts">
import type { PhoneConfig } from '../../../types'
import { defaultPhoneCountry } from '../../utils'
import { computed } from '#imports'

const props = defineProps<{
  config?: PhoneConfig
  locale: string
  placeholder?: string
  /** Name of the country selector for assistive technology. */
  countryLabel: string
}>()
/** The single merged value, e.g. `+4512345678`. */
const model = defineModel<string | undefined>()

// `PhoneInput` (`@frigear-nu/ui`) with the field's countries; forms keep their own default country chain.
const defaultCountry = computed(() => defaultPhoneCountry(props.config))
</script>

<template>
  <PhoneInput
    v-model="model"
    :countries="config?.countries"
    :default-country="defaultCountry"
    :locale="locale"
    :placeholder="placeholder"
    :country-label="countryLabel"
  />
</template>
