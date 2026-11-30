<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { PublicModuleOptions } from '../../../types'
import UsersTermsText from '../components/UsersTermsText.vue'
import { useNuxtApp, useRuntimeConfig } from '#imports'

defineOptions({ name: 'UsersRegisterTerms' })

// The terms checkbox of the registration form (auth's `auth.register` widget area, with `users.terms`). Until it is
// ticked the form cannot be sent (`setBlocked`); ticked, the registration carries `extras.users` with the version shown
// and the page's language, and the `auth:user:created` listener records the acceptance.
const props = defineProps<{
  /** From the registration form: puts a value under the module's key of the request's `extras`. */
  setExtra: (module: string, value: unknown) => void
  /** From the registration form: keeps it from being sent while `blocked`. Missing in older versions of auth. */
  setBlocked?: (module: string, blocked: boolean) => void
}>()

const terms = (useRuntimeConfig().public.users as PublicModuleOptions | undefined)?.terms
const i18n = useNuxtApp().$i18n as { locale?: { value: string } } | undefined
const accepted = ref(false)
const locale = computed(() => i18n?.locale?.value)

watch([accepted, locale], ([value]) => {
  if (!terms) return
  props.setExtra('users', value ? { termsVersion: terms.version, ...(locale.value ? { locale: locale.value } : {}) } : undefined)
  props.setBlocked?.('users', !value)
}, { immediate: true })
onBeforeUnmount(() => {
  props.setExtra('users', undefined)
  props.setBlocked?.('users', false)
})
</script>

<template>
  <UCheckbox
    v-if="terms"
    v-model="accepted"
    name="users-terms"
    required
    data-users-register-terms
  >
    <template #label>
      <UsersTermsText :terms="terms" />
    </template>
  </UCheckbox>
</template>
