<script setup lang="ts">
import { teamsApi } from '../../utils/api'
import type { PublicTeamDto } from '../../../types'
import { computed, createError, surfaceClass, useFetch, useFormat, useLocaleLink, useModuleT, useRoute, useRuntimeConfig, useSeoMeta, useTeamLinks, useTeamsTranslate } from '#imports'

defineOptions({ name: 'TeamPublicPage' })

// The public page of a team (`<public list>/:slug`): image, description, dates, the members who chose to be shown, and
// "Apply" (the linked form, while it is published) and "Contact" (the contact address). Anything the API answers 404
// for (unknown, or not public) is a 404 page.
const t = useModuleT('teams')
const tr = useTeamsTranslate()
const format = useFormat()
const links = useTeamLinks()
const { localize } = useLocaleLink()
const route = useRoute()
const slug = computed(() => String(route.params.slug))

const { data: team, error } = await useFetch<PublicTeamDto>(() => teamsApi.publicTeam(slug.value), { key: `teams:public:${slug.value}` })
if (!team.value) {
  throw createError({ statusCode: error.value?.statusCode ?? 404, statusMessage: t('notFound', 'Team not found'), fatal: true })
}

useSeoMeta({
  title: () => (team.value ? tr(team.value.name) : t('public.title', 'Teams')),
  description: () => (team.value ? tr(team.value.description) || undefined : undefined),
})

// The form page of `@frigear-nu/forms` (`forms.settings.pages.form`, `/forms/:slug` by default).
const formsPages = (useRuntimeConfig().public as { forms?: { pages?: { form?: string } } }).forms?.pages
const applyLink = computed(() => team.value?.form
  ? localize((formsPages?.form || '/forms/:slug').replace(':slug', encodeURIComponent(team.value.form.slug)))
  : undefined)
const dates = computed(() => team.value && (team.value.startsAt || team.value.endsAt)
  ? format.dateRange(team.value.startsAt ?? team.value.endsAt, team.value.startsAt ? team.value.endsAt : null, { dateStyle: 'long' })
  : null)
const listLink = links.publicList()
</script>

<template>
  <UContainer>
    <UPage v-if="team">
      <UPageHeader
        :title="tr(team.name)"
        :description="tr(team.description) || undefined"
      >
        <template #headline>
          <ULink
            v-if="listLink"
            :to="listLink"
            class="text-muted hover:text-default"
          >
            {{ t('public.title', 'Teams') }}
          </ULink>
          <UBadge
            color="primary"
            variant="subtle"
            :label="tr(team.kindLabel)"
          />
        </template>
        <template
          v-if="applyLink || team.contactEmail"
          #links
        >
          <UButton
            v-if="applyLink"
            :to="applyLink"
            icon="i-lucide-send"
            :label="t('public.apply', 'Apply')"
          />
          <UButton
            v-if="team.contactEmail"
            :to="`mailto:${team.contactEmail}`"
            icon="i-lucide-mail"
            color="neutral"
            variant="outline"
            :label="t('public.contact', 'Contact')"
          />
        </template>
      </UPageHeader>

      <UPageBody>
        <div class="flex flex-col gap-6">
          <img
            v-if="team.image"
            :src="team.image"
            :alt="tr(team.name)"
            class="max-h-96 w-full rounded-lg object-cover"
          >

          <div
            v-if="dates"
            :class="[surfaceClass, 'flex items-start gap-3 p-4']"
          >
            <UIcon
              name="i-lucide-calendar"
              class="text-primary mt-0.5 size-5 shrink-0"
            />
            <div class="min-w-0">
              <div class="text-muted text-xs font-semibold uppercase tracking-wide">
                {{ t('public.when', 'When?') }}
              </div>
              <div class="text-highlighted font-medium">
                {{ dates }}
              </div>
            </div>
          </div>

          <section
            v-if="team.members.length"
            class="flex flex-col gap-3"
          >
            <h2 class="text-highlighted text-lg font-semibold">
              {{ t('public.members', 'Who is on the team') }}
            </h2>
            <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <li
                v-for="(member, index) in team.members"
                :key="index"
                :class="[surfaceClass, 'flex items-center gap-3 p-3']"
              >
                <UAvatar
                  :src="member.avatar ?? undefined"
                  :alt="member.name ?? undefined"
                  size="md"
                />
                <div class="min-w-0">
                  <div class="text-highlighted truncate font-medium">
                    {{ member.name ?? t('public.unnamed', 'A member') }}
                  </div>
                  <div class="text-muted truncate text-sm">
                    {{ tr(member.roleLabel) }}
                  </div>
                </div>
              </li>
            </ul>
          </section>
        </div>
      </UPageBody>
    </UPage>
  </UContainer>
</template>
