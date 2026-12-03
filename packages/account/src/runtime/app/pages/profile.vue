<script setup lang="ts">
import { z } from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'
import { USER_NICKNAME_MAX_LENGTH, USER_PEOPLE_NUMBER_MAX_LENGTH, USER_PHONE_MAX_LENGTH, USER_PHONE_PATTERN } from '@frigear-nu/users/api'
import { phoneIssue } from '@frigear-nu/ui/phone'
import AccountChangeEmailSlideover from '../components/Account/AccountChangeEmailSlideover.vue'
import { PROFILE_NO_LOCALE as NO_LOCALE, profileChanges } from '../utils/profile'
import { computed, reactive, ref, resolveComponent, useAccount, useAction, useModuleT, useNuxtApp, useOverlay, useRoute, useRuntimeConfig, useToast, useUserSession, watch } from '#imports'

defineOptions({ name: 'AccountProfilePage' })

const t = useModuleT('account.profile')
// Other modules add sections below the profile through the `account.profile` widget area (`@frigear-nu/widget`,
// optional: the area only renders when it is installed), such as the terms the user accepted.
const WidgetArea = resolveComponent('WidgetArea')
const widgetArea = typeof WidgetArea === 'string' ? undefined : WidgetArea
const toast = useToast()
const route = useRoute()
const { user } = useUserSession()
const { updateProfileDetails } = useAccount()
// With `users.avatarUpload` the avatar is a photo saved on its own (`AccountAvatarField`), not a URL in the form.
const avatarUpload = (useRuntimeConfig().public as { users?: { avatarUpload?: boolean } }).users?.avatarUpload === true
const { $i18n } = useNuxtApp() as unknown as { $i18n?: { locales: { value: Array<string | { code: string, name?: string }> } } }

// The app's languages (`@nuxtjs/i18n`): the only ones the server accepts for `locale`. Without i18n the row is hidden.
const localeItems = computed(() => {
  const locales = ($i18n?.locales.value ?? []).map(locale => typeof locale === 'string' ? { value: locale, label: locale } : { value: locale.code, label: locale.name || locale.code })
  return locales.length ? [{ value: NO_LOCALE, label: t('locale.none', 'Not set') }, ...locales] : []
})

const baseSchema = z.object({
  name: z.string().trim().min(1, t('name.required', 'Please enter your name.')),
  nickname: z.string().trim().max(USER_NICKNAME_MAX_LENGTH, t('nickname.tooLong', 'Use at most {max} characters.', { max: USER_NICKNAME_MAX_LENGTH })).optional(),
  // The server's rule, imported from `@frigear-nu/users`, and a full international number (`PhoneInput` writes
  // `+4512345678`); empty clears it. A number stored before the country selector passes until it is changed.
  phone: z.string().trim().max(USER_PHONE_MAX_LENGTH).regex(USER_PHONE_PATTERN, t('phone.invalid', 'Enter a valid phone number.'))
    .refine(value => !value || value === saved.value.phone || !phoneIssue(value), t('phone.invalid', 'Enter a valid phone number.')).optional(),
  peopleNumber: z.string().trim().max(USER_PEOPLE_NUMBER_MAX_LENGTH, t('peopleNumber.tooLong', 'Use at most {max} characters.', { max: USER_PEOPLE_NUMBER_MAX_LENGTH })).optional(),
})
// The server's rule: an http(s) URL of at most 2048 characters (empty clears the avatar). Only without uploads.
const schema = avatarUpload
  ? baseSchema
  : baseSchema.extend({
      avatar: z.union([
        z.literal(''),
        z.url({ protocol: /^https?$/, message: t('avatar.invalid', 'Enter a valid URL.') }).max(2048, t('avatar.invalid', 'Enter a valid URL.')),
      ]).optional(),
    })
type Schema = z.output<typeof baseSchema> & { avatar?: string }

// The session carries the stored user, so the nickname, phone number, people number, language and media choices
// (`users` columns) are read from it like the avatar.
const sessionField = (key: string) => (user.value as Record<string, unknown> | null)?.[key]
const sessionText = (key: 'nickname' | 'phone' | 'peopleNumber' | 'locale') => {
  const value = sessionField(key)
  return typeof value === 'string' ? value : ''
}
type ProfileState = { name: string, nickname: string, avatar: string, phone: string, peopleNumber: string, locale: string }
const ALL_FIELDS = ['name', 'nickname', 'avatar', 'phone', 'peopleNumber', 'locale'] as const
// An uploaded avatar saves on its own, so it is no part of the form's edits.
const FIELDS = avatarUpload ? ALL_FIELDS.filter(key => key !== 'avatar') : ALL_FIELDS

// Only sync from the session when the user has no unsaved edits, so a background refresh never clobbers typing.
const saved = computed<ProfileState>(() => ({
  name: user.value?.name ?? '',
  nickname: sessionText('nickname'),
  avatar: user.value?.avatar ?? '',
  phone: sessionText('phone'),
  peopleNumber: sessionText('peopleNumber'),
  locale: sessionText('locale') || NO_LOCALE,
}))
const state = reactive<ProfileState>({ ...saved.value })
let lastSynced = { ...saved.value }
watch(saved, (next) => {
  const pristine = FIELDS.every(key => state[key] === lastSynced[key])
  lastSynced = { ...next }
  if (pristine) Object.assign(state, next)
})
// The text fields are saved trimmed, so whitespace alone is no change.
const dirty = computed(() => FIELDS.some(key => (key === 'name' || key === 'locale' || key === 'avatar' ? state[key] : state[key].trim()) !== saved.value[key]))

const profileAction = useAction()
function onSubmitProfile(event: FormSubmitEvent<Schema>) {
  // The language is only sent when the app offers a choice and the user changed it (`profileChanges`).
  const body = profileChanges({
    ...event.data,
    nickname: event.data.nickname ?? '',
    avatar: avatarUpload ? undefined : event.data.avatar ?? '',
    phone: event.data.phone ?? '',
    peopleNumber: event.data.peopleNumber ?? '',
    locale: state.locale,
  }, saved.value, { localeChoice: localeItems.value.length > 0 })
  return profileAction.run(
    () => updateProfileDetails(body),
    { success: t('saved', 'Profile updated'), error: t('saveFailed', 'Could not update your profile.') },
  )
}

// The media choices save as soon as they are switched, like notification settings.
const media = reactive({ photoOptOut: sessionField('photoOptOut') === true, tagOptOut: sessionField('tagOptOut') === true })
watch(() => [sessionField('photoOptOut'), sessionField('tagOptOut')], ([photo, tag]) => {
  media.photoOptOut = photo === true
  media.tagOptOut = tag === true
})
const mediaAction = useAction()
async function onMediaChange(key: 'photoOptOut' | 'tagOptOut', value: boolean) {
  const before = media[key]
  media[key] = value
  const result = await mediaAction.run(
    () => updateProfileDetails({ [key]: value }),
    { success: t('media.saved', 'Photo choices saved'), error: t('media.saveFailed', 'Could not save your photo choices.') },
  )
  if (result === undefined) media[key] = before
}

// With `verifyEmailChange` the address only changes after the emailed link was followed.
const emailVerificationSent = ref(false)
const emailChanged = computed(() => route.query['email-changed'] === '1')
const emailChangeFailed = computed(() => route.query.error === 'email-change')

const overlay = useOverlay()
const emailSlideover = overlay.create(AccountChangeEmailSlideover, { destroyOnClose: true })

async function onChangeEmail() {
  const result = await emailSlideover.open({ email: user.value?.email ?? undefined })
  if (!result) return
  emailVerificationSent.value = result.verificationRequired
  toast.add({
    title: result.verificationRequired ? t('email.change.sent.title', 'Check your inbox') : t('email.change.done', 'Your email address was changed.'),
    description: result.verificationRequired ? undefined : user.value?.email ?? undefined,
    color: 'success',
    icon: 'i-lucide-check',
  })
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <AccountHeader />

    <UAlert
      v-if="emailChanged"
      color="success"
      variant="subtle"
      :title="t('email.change.done', 'Your email address was changed.')"
    />
    <UAlert
      v-if="emailChangeFailed"
      color="error"
      variant="subtle"
      :title="t('email.change.failed', 'This confirmation link is invalid or has expired.')"
    />
    <UAlert
      v-if="emailVerificationSent"
      variant="subtle"
      :title="t('email.change.sent.title', 'Check your inbox')"
      :description="t('email.change.sent.description', 'We sent a link to your new address. It takes effect once you confirm it.')"
    />

    <SectionCard
      :title="t('details.title', 'Your details')"
      :description="t('details.description', 'How you appear to others and how we reach you.')"
    >
      <UForm
        id="account-profile"
        :schema="schema"
        :state="state"
        class="flex flex-col divide-y divide-default"
        @submit="onSubmitProfile"
      >
        <FormRow
          v-if="avatarUpload"
          :label="t('avatar.label', 'Avatar')"
          :description="t('avatar.hint', 'Saved as soon as you choose a photo.')"
        >
          <AccountAvatarField />
        </FormRow>
        <FormRow
          name="name"
          :label="t('name.label', 'Name')"
          :description="t('name.description', 'Your full name.')"
          required
        >
          <UInput
            v-model="state.name"
            autocomplete="name"
            class="w-full"
          />
        </FormRow>
        <FormRow
          name="nickname"
          :label="t('nickname.label', 'Nickname')"
          :description="t('nickname.description', 'What you like to be called. Shown next to your name.')"
        >
          <UInput
            v-model="state.nickname"
            autocomplete="nickname"
            class="w-full"
          />
        </FormRow>
        <FormRow
          v-if="!avatarUpload"
          name="avatar"
          :label="t('avatar.label', 'Avatar')"
          :description="t('avatar.description', 'Link to a square image.')"
        >
          <UInput
            v-model="state.avatar"
            type="url"
            placeholder="https://"
            :aria-label="t('avatar.url', 'Avatar URL')"
            class="w-full"
          >
            <template #leading>
              <UAvatar
                :src="state.avatar || undefined"
                :alt="state.name"
                size="3xs"
              />
            </template>
          </UInput>
        </FormRow>
        <FormRow
          name="phone"
          :label="t('phone.label', 'Phone')"
          :description="t('phone.description', 'For text messages. Only staff who need it can see it.')"
        >
          <PhoneInput
            :model-value="state.phone"
            :country-label="t('phone.country', 'Country')"
            @update:model-value="state.phone = $event ?? ''"
          />
        </FormRow>
        <FormRow
          name="peopleNumber"
          :label="t('peopleNumber.label', 'People number')"
          :description="t('peopleNumber.description', 'Your number in the volunteer system we use, if you have one. Only staff who need it can see it.')"
        >
          <UInput
            v-model="state.peopleNumber"
            autocomplete="off"
            class="w-full"
          />
        </FormRow>
        <FormRow
          v-if="localeItems.length"
          name="locale"
          :label="t('locale.label', 'Language')"
          :description="t('locale.description', 'The language we write to you in: emails, texts and notifications.')"
        >
          <USelect
            v-model="state.locale"
            :items="localeItems"
            class="w-full"
          />
        </FormRow>
      </UForm>
      <template #footer>
        <div class="flex justify-end gap-2">
          <TooltipButton
            type="submit"
            form="account-profile"
            :kbds="['meta', 'enter']"
            :loading="profileAction.busy.value"
            :disabled="!dirty"
            :label="t('save', 'Save profile')"
          />
        </div>
      </template>
    </SectionCard>

    <SectionCard
      :title="t('media.title', 'Photos and tagging')"
      :description="t('media.description', 'Tell photographers and the people who post about us what you prefer. You can still appear in photos where you are not the main focus, such as crowd shots.')"
    >
      <div class="flex flex-col divide-y divide-default">
        <FormRow
          name="photoOptOut"
          :label="t('media.photo.label', 'No photos of me')"
          :description="t('media.photo.description', 'Do not take photos with me as the main subject.')"
        >
          <SwitchToggle
            :model-value="media.photoOptOut"
            :disabled="mediaAction.busy.value"
            :aria-label="t('media.photo.label', 'No photos of me')"
            @update:model-value="(value: boolean) => onMediaChange('photoOptOut', value)"
          />
        </FormRow>
        <FormRow
          name="tagOptOut"
          :label="t('media.tag.label', 'No tagging')"
          :description="t('media.tag.description', 'Do not tag or name me in posts and photos online.')"
        >
          <SwitchToggle
            :model-value="media.tagOptOut"
            :disabled="mediaAction.busy.value"
            :aria-label="t('media.tag.label', 'No tagging')"
            @update:model-value="(value: boolean) => onMediaChange('tagOptOut', value)"
          />
        </FormRow>
      </div>
    </SectionCard>

    <SectionCard
      :title="t('email.label', 'Email')"
      :description="t('email.description', 'Where we send messages and how you sign in.')"
    >
      <FormRow :label="t('email.address', 'Address')">
        <UInput
          :model-value="user?.email ?? ''"
          type="email"
          readonly
          class="w-full"
        />
      </FormRow>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-pencil"
            :label="t('email.change.title', 'Change email')"
            @click="onChangeEmail"
          />
        </div>
      </template>
    </SectionCard>

    <component
      :is="widgetArea"
      v-if="widgetArea"
      name="account.profile"
      :context="{ user }"
      grid-class="flex flex-col gap-4"
    />
  </div>
</template>
