<script setup lang="ts">
import { usersApi } from '../../utils/api'
import type { UserTermsStatusDto } from '../../../types'
import UsersTermsText from './UsersTermsText.vue'
import { $fetch, reloadNuxtApp, useAction, useAuth, useFormat, useLocaleLink, useModuleT, useNuxtApp } from '#imports'

defineOptions({ name: 'UsersTermsGate' })

// The prompt a signed-in user gets while they have not accepted the current terms (`users.terms`): it cannot be
// dismissed, only answered by accepting the terms or signing out. Opened by the `terms-gate` plugin, which closes it
// while the terms or privacy page is open so they can be read. Closes with the new status once accepted.
const props = defineProps<{ status: UserTermsStatusDto }>()
const emit = defineEmits<{ close: [UserTermsStatusDto | null] }>()

const t = useModuleT('users')
const format = useFormat()
const { localize } = useLocaleLink()
const { busy, run } = useAction()
const signingOut = useAction()
const i18n = useNuxtApp().$i18n as { locale?: { value: string } } | undefined

async function accept() {
  const status = await run(async () => {
    try {
      return await $fetch<UserTermsStatusDto>(usersApi.me.terms, {
        method: 'POST',
        body: { version: props.status.current.version, ...(i18n?.locale?.value ? { locale: i18n.locale.value } : {}) },
      })
    }
    catch (error) {
      // The terms changed since this page was loaded: the new version comes with a reload.
      if ((error as { data?: { data?: { code?: string } } }).data?.data?.code === 'outdated_version') reloadNuxtApp()
      throw error
    }
  }, { success: t('terms.gate.accepted', 'Terms accepted'), error: t('terms.gate.acceptFailed', 'The terms could not be accepted.') })
  if (status) emit('close', status)
}

function signOut() {
  return signingOut.run(() => useAuth().logout(), { error: t('terms.gate.signOutFailed', 'You could not be signed out.') })
}
</script>

<template>
  <UModal
    :title="status.accepted ? t('terms.gate.changedTitle', 'Our terms have changed') : t('terms.gate.title', 'Accept our terms')"
    :description="status.accepted
      ? t('terms.gate.changedDescription', 'You accepted version {version} on {date}. Read and accept the new terms to go on.', { version: status.accepted.version, date: format.date(status.accepted.acceptedAt) })
      : t('terms.gate.description', 'Read and accept the terms to go on using your account.')"
    :dismissible="false"
    :close="false"
  >
    <template #body>
      <div
        class="flex flex-col gap-3 text-sm"
        data-users-terms-gate
      >
        <p class="text-highlighted">
          <UsersTermsText :terms="status.current" />
        </p>
        <p class="text-muted">
          {{ t('terms.gate.version', 'Version {version}', { version: status.current.version }) }}
        </p>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-scroll-text"
          :to="localize(status.current.url)"
          target="_blank"
          :label="t('terms.gate.read', 'Read the terms')"
        />
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-lucide-log-out"
          :loading="signingOut.busy.value"
          :label="t('terms.gate.signOut', 'Sign out')"
          @click="signOut"
        />
        <UButton
          icon="i-lucide-check"
          :loading="busy"
          :label="t('terms.gate.accept', 'Accept terms')"
          @click="accept"
        />
      </div>
    </template>
  </UModal>
</template>
