<script setup lang="ts">
import { formsApi } from '../../utils'
import { $fetch, FORM_PASSWORD_HEADER, computed, createError, navigateTo, ref, showError, useAuthPages, useFormAccess, useFormat, useHead, useModuleT, useRoute, watch } from '#imports'

const route = useRoute()
const t = useModuleT('forms')
const format = useFormat()
const slug = computed(() => String(route.params.slug))
const { data: access, loading } = await useFormAccess(slug)

// API-only forms have no public page, and a bearer token cannot be typed into one.
const noPage = computed(() => !!access.value && (access.value.access.availability === 'api' || access.value.access.auth === 'token'))
const notFound = () => createError({ statusCode: 404, statusMessage: 'Form not found.', fatal: true })
if (noPage.value) throw notFound()

const needsSignIn = computed(() => access.value?.access.auth === 'user' && !access.value.signedIn)
const toLogin = () => navigateTo({ path: useAuthPages().login, query: { redirect: route.path } })
if (needsSignIn.value) await toLogin()
// The mobile app opens the page before the answer is there.
watch([noPage, needsSignIn], async ([hidden, signIn]) => {
  if (hidden) showError(notFound())
  else if (signIn) await toLogin()
})

// Password forms: the password is checked by loading the definition with it.
const gated = computed(() => access.value?.access.auth === 'password')
const password = ref('')
const unlocked = ref('')
const checking = ref(false)
const wrong = ref(false)

async function unlock() {
  checking.value = true
  wrong.value = false
  try {
    await $fetch(formsApi.form(slug.value), { headers: { [FORM_PASSWORD_HEADER]: password.value } })
    unlocked.value = password.value
  }
  catch {
    wrong.value = true
  }
  finally {
    checking.value = false
  }
}

useHead({ title: computed(() => access.value?.name ?? '') })
</script>

<template>
  <UContainer>
    <UPage>
      <UPageHeader
        v-if="access"
        :title="access.name"
        class="mx-auto w-full max-w-2xl"
      />
      <UPageBody class="mx-auto w-full max-w-2xl">
        <SectionCard v-if="loading">
          <FormSkeleton />
        </SectionCard>
        <UAlert
          v-else-if="access && !access.open"
          icon="i-lucide-calendar-x"
          color="neutral"
          variant="subtle"
          :title="t('schedule.closed', 'This form is closed.')"
          :description="access.opensAt
            ? t('schedule.opensAt', 'It opens again {date}.', { date: format.dateTime(access.opensAt) })
            : undefined"
        />

        <SectionCard v-else-if="gated && !unlocked">
          <form
            class="space-y-4"
            @submit.prevent="unlock"
          >
            <UFormField
              :label="t('access.passwordLabel', 'Password')"
              :description="t('access.passwordHint', 'This form is protected. Enter the password you were given.')"
              :error="wrong ? t('access.passwordWrong', 'Wrong password.') : undefined"
            >
              <UInput
                v-model="password"
                type="password"
                autocomplete="off"
                class="w-full"
              />
            </UFormField>
            <UButton
              type="submit"
              :loading="checking"
              :disabled="!password"
              :label="t('access.unlock', 'Continue')"
            />
          </form>
        </SectionCard>

        <SectionCard v-else-if="!needsSignIn">
          <Suspense>
            <FormRenderer
              :slug="slug"
              :password="unlocked || undefined"
              framed
            />
            <template #fallback>
              <FormSkeleton />
            </template>
          </Suspense>
        </SectionCard>
      </UPageBody>
    </UPage>
  </UContainer>
</template>
