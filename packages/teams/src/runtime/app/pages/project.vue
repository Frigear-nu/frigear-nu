<script setup lang="ts">
import { teamsApi } from '../../utils/api'
import type { PublicProjectDto } from '../../../types'
import { renderMarkdown } from '@frigear-nu/ui/markdown'
import { computed, createError, resolveComponent, showError, surfaceClass, useCachedFetch, useFormat, useLocaleLink, useModuleT, useRoute, useRuntimeConfig, useSeoMeta, useTeamLinks, useTeamsTranslate, watch } from '#imports'

defineOptions({ name: 'ProjectPublicPage' })

// The public page of a project (`/projects/:slug`): image, description, dates, the public teams working on it (with
// what each does there), the leads and members who chose to be shown, and "Apply" (the linked form, while it is
// published) and "Contact" (the contact address). Anything the API answers 404 for is a 404 page.
const t = useModuleT('teams')
const tr = useTeamsTranslate()
const format = useFormat()
const links = useTeamLinks()
const { localize } = useLocaleLink()
const route = useRoute()
const slug = computed(() => String(route.params.slug))

const { data: project, error, loading } = await useCachedFetch<PublicProjectDto>(() => teamsApi.publicProject(slug.value), { key: `teams:public:project:${slug.value}`, ttl: 0 })
const notFound = () => createError({ statusCode: error.value?.statusCode ?? 404, statusMessage: t('projects.notFound', 'Project not found'), fatal: true })
const missing = computed(() => !project.value && !loading.value)
if (missing.value) throw notFound()
// The mobile app opens the page before the answer is there.
watch(missing, (value) => {
  if (value) showError(notFound())
})

useSeoMeta({
  title: () => (project.value ? tr(project.value.name) : t('projects.public.title', 'Projects')),
  description: () => (project.value ? tr(project.value.description) || undefined : undefined),
})

// The form page of `@frigear-nu/forms` (`forms.settings.pages.form`, `/forms/:slug` by default).
const formsPages = (useRuntimeConfig().public as { forms?: { pages?: { form?: string } } }).forms?.pages
const applyLink = computed(() => project.value?.form
  ? localize((formsPages?.form || '/forms/:slug').replace(':slug', encodeURIComponent(project.value.form.slug)))
  : undefined)
const dates = computed(() => project.value && (project.value.startsAt || project.value.endsAt)
  ? format.dateRange(project.value.startsAt ?? project.value.endsAt, project.value.startsAt ? project.value.endsAt : null, { dateStyle: 'long' })
  : null)
const listLink = links.publicProjects()

// The page body in the visitor's language: Markdown with the app's content components through `<MDC>` (Nuxt Content or
// `@nuxtjs/mdc`, provided by the host app); without it, the safe plain renderer (components then show as text).
const content = computed(() => (project.value ? tr(project.value.content) : ''))
const MdcComponent = resolveComponent('MDC')
const hasMdc = typeof MdcComponent !== 'string'
const contentHtml = computed(() => (hasMdc || !content.value ? '' : renderMarkdown(content.value)))
const roleLabel = (role: string) => role === 'lead' ? t('projects.roles.lead', 'Project lead') : t('projects.roles.member', 'Project member')
</script>

<template>
  <UContainer>
    <UPage v-if="project">
      <UPageHeader
        :title="tr(project.name)"
        :description="tr(project.description) || undefined"
      >
        <template #headline>
          <ULink
            v-if="listLink"
            :to="listLink"
            class="text-muted hover:text-default"
          >
            {{ t('projects.public.title', 'Projects') }}
          </ULink>
        </template>
        <template
          v-if="applyLink || project.contactEmail"
          #links
        >
          <UButton
            v-if="applyLink"
            :to="applyLink"
            icon="i-lucide-send"
            :label="t('projects.public.apply', 'Apply to the project')"
          />
          <UButton
            v-if="project.contactEmail"
            :to="`mailto:${project.contactEmail}`"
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
            v-if="project.image"
            :src="project.image"
            :alt="tr(project.name)"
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

          <!-- eslint-disable vue/no-v-html -- renderMarkdown escapes all input -->
          <div
            v-if="content.trim()"
            class="prose dark:prose-invert max-w-none"
          >
            <component
              :is="MdcComponent"
              v-if="hasMdc"
              :value="content"
            />
            <div
              v-else
              v-html="contentHtml"
            />
          </div>
          <!-- eslint-enable vue/no-v-html -->

          <section
            v-if="project.teams.length"
            class="flex flex-col gap-3"
          >
            <h2 class="text-highlighted text-lg font-semibold">
              {{ t('projects.public.teams', 'Teams on this project') }}
            </h2>
            <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <li
                v-for="team in project.teams"
                :key="team.slug"
              >
                <ULink
                  :to="links.publicTeam(team.section, team.slug)"
                  :class="[surfaceClass, 'group flex h-full items-start gap-3 p-3 transition hover:ring-2 hover:ring-primary']"
                >
                  <img
                    v-if="team.image"
                    :src="team.image"
                    :alt="tr(team.name)"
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
                    <span class="text-highlighted truncate font-medium group-hover:underline">{{ tr(team.name) }}</span>
                    <span class="text-muted text-xs">{{ tr(team.kindLabel) }}</span>
                    <span
                      v-if="tr(team.note)"
                      class="text-muted line-clamp-2 text-sm"
                    >{{ tr(team.note) }}</span>
                  </div>
                </ULink>
              </li>
            </ul>
          </section>

          <section
            v-if="project.members.length"
            class="flex flex-col gap-3"
          >
            <h2 class="text-highlighted text-lg font-semibold">
              {{ t('projects.public.members', 'Project leads and members') }}
            </h2>
            <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <li
                v-for="(member, index) in project.members"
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
                    {{ member.name || t('projects.public.unnamed', 'Someone on the project') }}
                  </div>
                  <div class="text-muted truncate text-sm">
                    {{ roleLabel(member.role) }}
                  </div>
                </div>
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
