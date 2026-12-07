<script setup lang="ts">
import { usersApi } from '../../utils/api'
import { USER_PHONE_MAX_LENGTH, USER_PHONE_PATTERN } from '../../utils/phone'
import { phoneIssue } from '@frigear-nu/ui/phone'
import { USER_NICKNAME_MAX_LENGTH } from '../../utils/profile'
import { z } from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'
import type { UserDetail } from '../utils/admin-user'
import type { PublicModuleOptions } from '../../../types'
import UsersAdminTerms from '../components/UsersAdminTerms.vue'
import { $fetch, computed, reactive, resolveComponent, useAction, useFormat, useModuleT, useRuntimeConfig, watch } from '#imports'

defineOptions({ name: 'UsersAdminOverviewTab' })

// The built-in "Overview" tab of the `admin.users` area: profile form and account facts (deleting lives in the heading's row menu),
// with an `admin.users.overview` widget area on top for modules' summary cards (e.g. subscription, last payment) and an
// `admin.users.overview.aside` area under the account facts for the host's and modules' cards about the user. Widgets of
// both get `user` and may emit `refresh` to reload the user.
const props = defineProps<{ user: UserDetail }>()
const emit = defineEmits<{ refresh: [] }>()

const t = useModuleT('users')
const format = useFormat()
const { busy: saving, run } = useAction()

// `@frigear-nu/widget` is optional: without it there is no summary area.
const OverviewWidgets = resolveComponent('WidgetArea')
// The terms history (`users.terms`) is personal data: shown to staff with `users:pii`, whose detail has the phone field.
const terms = (useRuntimeConfig().public.users as PublicModuleOptions | undefined)?.terms
const showTerms = computed(() => !!terms && props.user.phone !== undefined)
const overviewWidgets = typeof OverviewWidgets === 'string' ? undefined : OverviewWidgets
const refresh = () => emit('refresh')

const schema = z.object({
  name: z.string().trim().min(1, t('admin.nameRequired', 'Enter a name.')).max(120),
  nickname: z.string().trim().max(USER_NICKNAME_MAX_LENGTH, t('admin.nicknameTooLong', 'Use at most {max} characters.', { max: USER_NICKNAME_MAX_LENGTH })),
  email: z.string().trim().email(t('admin.emailInvalid', 'Enter a valid email address.')),
  emailVerified: z.boolean(),
  // The server's rule (`phoneField`) and a full international number (`PhoneInput` writes `+4512345678`); empty
  // clears it. A number stored before the country selector passes until it is changed.
  phone: z.string().trim().max(USER_PHONE_MAX_LENGTH).regex(USER_PHONE_PATTERN, t('admin.phoneInvalid', 'Enter a valid phone number.'))
    .refine(value => !value || value === (props.user.phone ?? '') || !phoneIssue(value), t('admin.phoneInvalid', 'Enter a valid phone number.')),
})
type Schema = z.output<typeof schema>

const form = reactive<Schema>({ name: '', nickname: '', email: '', emailVerified: false, phone: '' })
function fill(value: UserDetail) {
  Object.assign(form, {
    name: value.name,
    nickname: value.nickname ?? '',
    email: value.email,
    emailVerified: !!value.emailVerifiedAt,
    phone: value.phone ?? '',
  })
}
fill(props.user)
watch(() => props.user, fill)

const accountFacts = computed(() => [
  { key: 'created', label: t('admin.created', 'Created'), value: format.dateTime(props.user.createdAt) },
  { key: 'lastLogin', label: t('admin.lastLogin', 'Last sign-in'), value: format.dateTime(props.user.lastLoginAt) || t('admin.detail.never', 'Never') },
  { key: 'password', label: t('admin.detail.password', 'Password'), value: props.user.hasPassword ? t('admin.detail.set', 'Set') : null },
  { key: 'passkeys', label: t('admin.detail.passkeys', 'Passkeys'), value: props.user.passkeys },
])
const dirty = computed(() => (
  form.name !== props.user.name
  || form.nickname.trim() !== (props.user.nickname ?? '')
  || form.email !== props.user.email
  || form.emailVerified !== !!props.user.emailVerifiedAt
  || (props.user.can.pii && form.phone.trim() !== (props.user.phone ?? ''))
))

async function save(event: FormSubmitEvent<Schema>) {
  const { name, nickname, email, emailVerified, phone } = event.data
  const emailChanged = email !== props.user.email
  const nicknameChanged = nickname !== (props.user.nickname ?? '')
  // The phone needs `users:pii`, so it is only sent when it changes.
  const phoneChanged = props.user.can.pii && phone !== (props.user.phone ?? '')
  const saved = await run(
    () => $fetch(usersApi.admin.user(props.user.id), {
      method: 'PATCH',
      body: {
        name,
        ...(nicknameChanged ? { nickname: nickname || null } : {}),
        ...(emailChanged ? { email } : {}),
        // An unchanged address keeps its state unless staff toggled it; a changed one is verified by email. Both
        // need `users:manage`, so they are only sent when they change.
        ...(!emailChanged && emailVerified !== !!props.user.emailVerifiedAt ? { emailVerified } : {}),
        ...(phoneChanged ? { phone: phone || null } : {}),
      },
    }).then(() => true),
    { success: emailChanged ? t('admin.detail.savedEmail', 'Saved. A verification email was sent to the new address.') : t('admin.detail.saved', 'Saved.') },
  )
  if (saved) refresh()
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <component
      :is="overviewWidgets"
      v-if="overviewWidgets"
      name="admin.users.overview"
      :context="{ user }"
    >
      <template #item="{ component, widget, context }">
        <div :style="{ '--widget-span': widget.size?.cols ?? widget.span ?? 1 }">
          <component
            :is="component"
            v-bind="{ ...widget.props, ...context }"
            @refresh="refresh"
          />
        </div>
      </template>
    </component>

    <div class="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <SectionCard :title="t('admin.detail.profile', 'Profile')">
        <UForm
          id="user-profile-form"
          :schema="schema"
          :state="form"
          class="flex flex-col divide-y divide-default"
          @submit="save"
        >
          <FormRow
            name="name"
            :label="t('admin.name', 'Name')"
            required
          >
            <UInput
              v-model="form.name"
              class="w-full sm:max-w-sm"
              :disabled="!user.can.update"
            />
          </FormRow>
          <FormRow
            name="nickname"
            :label="t('admin.nickname', 'Nickname')"
            :description="t('admin.detail.nicknameHelp', 'What they like to be called. Leave it empty to remove it.')"
          >
            <UInput
              v-model="form.nickname"
              class="w-full sm:max-w-sm"
              :disabled="!user.can.update"
            />
          </FormRow>
          <FormRow
            name="email"
            :label="t('admin.email', 'Email')"
            required
            :description="t('admin.detail.emailHelp', 'Changing the address marks it unverified and emails a verification link to the new one.')"
          >
            <UInput
              v-model="form.email"
              type="email"
              class="w-full sm:max-w-sm"
              :disabled="!user.can.manage"
            />
          </FormRow>
          <FormRow
            name="emailVerified"
            :label="t('admin.verified', 'Verified')"
          >
            <UCheckbox
              v-model="form.emailVerified"
              :label="t('admin.emailVerified', 'Mark the email address as verified')"
              :disabled="!user.can.manage || form.email !== user.email"
            />
          </FormRow>
          <FormRow
            v-if="user.phone !== undefined"
            name="phone"
            :label="t('admin.phone', 'Phone')"
            :description="t('admin.detail.phoneHelp', 'Used for text messages. Leave it empty to remove it.')"
          >
            <PhoneInput
              :model-value="form.phone"
              :country-label="t('admin.phoneCountry', 'Country')"
              class="sm:max-w-sm"
              :disabled="!user.can.pii"
              @update:model-value="form.phone = $event ?? ''"
            />
          </FormRow>
        </UForm>
        <template #footer>
          <div class="flex justify-end">
            <TooltipButton
              type="submit"
              form="user-profile-form"
              :kbds="['meta', 'enter']"
              :loading="saving"
              :disabled="!dirty || !user.can.update"
              :label="t('admin.detail.saveProfile', 'Save profile')"
            />
          </div>
        </template>
      </SectionCard>

      <!-- self-start: the column takes its content's height, so the cards (h-full) neither stretch nor clip. -->
      <div class="flex flex-col gap-4 self-start">
        <SectionCard :title="t('admin.detail.account', 'Account')">
          <DescriptionList :items="accountFacts" />
        </SectionCard>
        <component
          :is="overviewWidgets"
          v-if="overviewWidgets"
          name="admin.users.overview.aside"
          :context="{ user }"
          grid-class="flex flex-col gap-4"
        >
          <template #item="{ component, widget, context }">
            <component
              :is="component"
              v-bind="{ ...widget.props, ...context }"
              @refresh="refresh"
            />
          </template>
        </component>
      </div>
    </div>

    <UsersAdminTerms
      v-if="showTerms && terms"
      :user-id="user.id"
      :current-version="terms.version"
    />
  </div>
</template>
