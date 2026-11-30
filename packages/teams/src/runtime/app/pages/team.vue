<script setup lang="ts">
import { teamsApi } from '../../utils/api'
import { DEFAULT_TEAM_SECTION } from '../../utils/sections'
import type { PublicTeamDto } from '../../../types'
import { computed, createError, navigateTo, surfaceClass, useFetch, useFormat, useLocaleLink, useModuleT, useRoute, useRuntimeConfig, useSeoMeta, useTeamLinks, useTeamSection, useTeamsTranslate } from '#imports'

defineOptions({ name: 'TeamPublicPage' })

// The public page of a team in its section (`/teams/:slug`, `/projects/:slug`, ...): image, description, dates, the
// members who chose to be shown, and "Apply" (the linked form, while it is published) and "Contact" (the contact
// address). Anything the API answers 404 for (unknown, or not public) is a 404 page. Slugs are unique across sections:
// a team asked for under another section's path moves (301) to its own section.
const t = useModuleT('teams')
const tr = useTeamsTranslate()
const format = useFormat()
const links = useTeamLinks()
const { localize } = useLocaleLink()
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { section, label, item, itemLower } = useTeamSection()

const { data: team, error } = await useFetch<PublicTeamDto>(() => teamsApi.publicTeam(slug.value), { key: `teams:public:${slug.value}` })
if (!team.value) {
  throw createError({ statusCode: error.value?.statusCode ?? 404, statusMessage: t('notFound', 'Team not found'), fatal: true })
}
if (team.value.section !== section.value.path) {
  const target = links.publicTeam(team.value.section, team.value.slug)
  if (target) await navigateTo(target, { redirectCode: 301, replace: true })
}

useSeoMeta({
  title: () => (team.value ? tr(team.value.name) : label.value),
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
const listLink = links.publicList(section.value.path)

// The linked public teams: those working on this one ("Teams on this project"; "Related teams" in the default
// section), and those this one works on.
const contributorsTitle = computed(() => section.value.path === DEFAULT_TEAM_SECTION.path
  ? t('public.relatedTeams', 'Related teams')
  : t('public.teamsOnThis', 'Teams on this {item}', { item: itemLower.value }))
const linkGroups = computed(() => team.value
  ? [
      { key: 'contributors', title: contributorsTitle.value, items: team.value.contributors },
      { key: 'workingOn', title: t('public.workingOn', 'Working on'), items: team.value.workingOn },
    ].filter(group => group.items.length)
  : [])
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
            {{ label }}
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
            :label="t('public.apply', 'Apply to the {item}', { item: itemLower })"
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
              {{ t('public.members', '{item} members', { item }) }}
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

          <section
            v-for="group in linkGroups"
            :key="group.key"
            class="flex flex-col gap-3"
          >
            <h2 class="text-highlighted text-lg font-semibold">
              {{ group.title }}
            </h2>
            <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <li
                v-for="link in group.items"
                :key="link.slug"
              >
                <ULink
                  :to="links.publicTeam(link.section, link.slug)"
                  :class="[surfaceClass, 'group flex h-full items-start gap-3 p-3 transition hover:ring-2 hover:ring-primary']"
                >
                  <img
                    v-if="link.image"
                    :src="link.image"
                    :alt="tr(link.name)"
                    class="size-12 shrink-0 rounded-md object-cover"
                    loading="lazy"
                  >
                  <div
                    v-else
                    class="bg-elevated flex size-12 shrink-0 items-center justify-center rounded-md"
                  >
                    <UIcon
                      name="i-lucide-users-round"
                      class="text-dimmed size-6"
                    />
                  </div>
                  <div class="flex min-w-0 flex-col gap-0.5">
                    <span class="text-highlighted truncate font-medium group-hover:underline">{{ tr(link.name) }}</span>
                    <span class="text-muted text-xs">{{ tr(link.kindLabel) }}</span>
                    <span
                      v-if="tr(link.note)"
                      class="text-muted line-clamp-2 text-sm"
                    >{{ tr(link.note) }}</span>
                  </div>
                </ULink>
              </li>
            </ul>
          </section>
        </div>
      </UPageBody>
    </UPage>
  </UContainer>
</template>
