<script setup lang="ts">
import { teamsApi } from '../../utils/api'
import type { PublicTeamDto } from '../../../types'
import { computed, createError, navigateTo, showError, surfaceClass, useCachedFetch, useFormat, useLocaleLink, useModuleT, useRoute, useRuntimeConfig, useSeoMeta, useTeamLinks, useTeamSection, useTeamsTranslate, watch } from '#imports'

defineOptions({ name: 'TeamPublicPage' })

// The public page of a team in its section (`/teams/:slug`, ...): image, description, dates, the members who chose to
// be shown, the public projects it works on, and "Apply" (the linked form, while it is published) and "Contact" (the
// contact address). Anything the API answers 404 for (unknown, or not public) is a 404 page. Slugs are unique across sections:
// a team asked for under another section's path moves (301) to its own section.
const t = useModuleT('teams')
const tr = useTeamsTranslate()
const format = useFormat()
const links = useTeamLinks()
const { localize } = useLocaleLink()
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { section, label, item, itemLower } = useTeamSection()

const { data: team, error, loading } = await useCachedFetch<PublicTeamDto>(() => teamsApi.publicTeam(slug.value), { key: `teams:public:team:${slug.value}`, ttl: 0 })
const notFound = () => createError({ statusCode: error.value?.statusCode ?? 404, statusMessage: t('notFound', 'Team not found'), fatal: true })
const missing = computed(() => !team.value && !loading.value)
const movedTo = computed(() => team.value && team.value.section !== section.value.path ? links.publicTeam(team.value.section, team.value.slug) : undefined)
if (missing.value) throw notFound()
if (movedTo.value) await navigateTo(movedTo.value, { redirectCode: 301, replace: true })
// The mobile app opens the page before the answer is there.
watch([missing, movedTo], async ([gone, target]) => {
  if (gone) showError(notFound())
  else if (target) await navigateTo(target, { replace: true })
})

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

// The public projects this team works on.
const projects = computed(() => team.value?.projects ?? [])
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
                  :alt="member.name || undefined"
                  :icon="member.avatar || member.name ? undefined : 'i-lucide-user'"
                  size="md"
                  :ui="{ root: 'bg-accented', fallback: 'text-toned', icon: 'text-toned' }"
                />
                <div class="min-w-0">
                  <div class="text-highlighted truncate font-medium">
                    {{ member.name || t('public.unnamed', 'A member') }}
                  </div>
                  <div class="text-muted truncate text-sm">
                    {{ tr(member.roleLabel) }}
                  </div>
                </div>
              </li>
            </ul>
          </section>

          <section
            v-if="projects.length"
            class="flex flex-col gap-3"
          >
            <h2 class="text-highlighted text-lg font-semibold">
              {{ t('public.projects', 'Projects') }}
            </h2>
            <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <li
                v-for="project in projects"
                :key="project.slug"
              >
                <ULink
                  :to="links.publicProject(project.slug)"
                  :class="[surfaceClass, 'group flex h-full items-start gap-3 p-3 transition hover:ring-2 hover:ring-primary']"
                >
                  <img
                    v-if="project.image"
                    :src="project.image"
                    :alt="tr(project.name)"
                    class="size-12 shrink-0 rounded-md object-cover"
                    loading="lazy"
                  >
                  <div
                    v-else
                    class="bg-elevated flex size-12 shrink-0 items-center justify-center rounded-md"
                  >
                    <UIcon
                      name="i-lucide-folder-kanban"
                      class="text-dimmed size-6"
                    />
                  </div>
                  <div class="flex min-w-0 flex-col gap-0.5">
                    <span class="text-highlighted truncate font-medium group-hover:underline">{{ tr(project.name) }}</span>
                    <span
                      v-if="tr(project.note)"
                      class="text-muted line-clamp-2 text-sm"
                    >{{ tr(project.note) }}</span>
                  </div>
                </ULink>
              </li>
            </ul>
          </section>
        </div>
      </UPageBody>
    </UPage>
    <div
      v-else-if="loading"
      class="flex flex-col gap-6 py-8"
      aria-busy="true"
    >
      <USkeleton class="h-9 w-2/3" />
      <USkeleton class="h-5 w-full" />
      <USkeleton class="h-48 w-full" />
      <USkeleton class="h-24 w-full" />
    </div>
  </UContainer>
</template>
