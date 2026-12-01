<script setup lang="ts">
import { computed } from 'vue'
import type { UsersPublicTerms } from '../../../types'
import { splitUsersTermsText, usersTermsLinkParams } from '../utils/terms'
import { useLocaleLink, useModuleT } from '#imports'

defineOptions({ name: 'UsersTermsText' })

// "I accept the terms and have read the privacy policy.", with links to both (the privacy policy only when the host
// names one). The links open in a new tab, so the form or prompt stays where it is.
const props = defineProps<{ terms: UsersPublicTerms }>()

const t = useModuleT('users')
const { localize } = useLocaleLink()

const parts = computed(() => {
  const links = usersTermsLinkParams('terms', 'privacy')
  const sentence = props.terms.privacyUrl
    ? t('terms.acceptWithPrivacy', 'I accept the {terms} and have read the {privacy}.', links)
    : t('terms.accept', 'I accept the {terms}.', links)
  return splitUsersTermsText(sentence)
})
const linkOf = (name: string) => name === 'privacy'
  ? { to: localize(props.terms.privacyUrl ?? ''), label: t('terms.privacyLink', 'privacy policy') }
  : { to: localize(props.terms.url), label: t('terms.termsLink', 'terms') }
</script>

<template>
  <span>
    <template
      v-for="(part, index) in parts"
      :key="index"
    >
      <ULink
        v-if="'link' in part"
        :to="linkOf(part.link).to"
        target="_blank"
        class="text-primary font-medium underline-offset-2 hover:underline"
      >{{ linkOf(part.link).label }}</ULink>
      <template v-else>{{ part.text }}</template>
    </template>
  </span>
</template>
