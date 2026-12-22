<script setup lang="ts">
import { teamsApi } from '../../utils/api'
import type { PublicProjectSummaryDto } from '../../../types'
import { computed, errorMessage, surfaceClass, useCachedFetch, useFormat, useModuleT, useSeoMeta, useTeamLinks, useTeamsTranslate } from '#imports'

defineOptions({ name: 'ProjectsPublicPage' })

// The public project list (`/projects`): every project that is public and has a URL name, as cards with the image,
// name, dates and description.
const t = useModuleT('teams')
const tr = useTeamsTranslate()
const format = useFormat()
const links = useTeamLinks()

const { data, error, loading, refresh } = await useCachedFetch<PublicProjectSummaryDto[]>(teamsApi.publicProjects, { key: 'teams:public:projects', ttl: 0 })
const projects = computed(() => data.value ?? [])

const title = t('projects.public.title', 'Projects')
useSeoMeta({ title })

const dates = (project: PublicProjectSummaryDto) => project.startsAt || project.endsAt
  ? format.dateRange(project.startsAt ?? project.endsAt, project.startsAt ? project.endsAt : null)
  : null
</script>

<template>
  <UContainer>
    <UPage>
      <UPageHeader
        :title="title"
        :description="t('projects.public.description', 'What we work on together, and the teams behind each project.')"
      />
      <UPageBody>
        <div
          v-if="loading"
          class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          aria-busy="true"
        >
          <USkeleton
            v-for="n in 3"
            :key="n"
            class="h-64"
          />
        </div>
        <UEmpty
          v-else-if="error && !projects.length"
          icon="i-lucide-circle-alert"
          :title="t('projects.public.loadFailed', 'The projects could not be loaded')"
          :description="errorMessage(error, '')"
          :actions="[{ label: t('tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
        />
        <UEmpty
          v-else-if="!projects.length"
          icon="i-lucide-folder-kanban"
          :title="t('projects.public.empty', 'No projects to show yet')"
          :description="t('projects.public.emptyDescription', 'They appear here once they are made public.')"
        />
        <div
          v-else
          class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <ULink
            v-for="project in projects"
            :key="project.slug"
            :to="links.publicProject(project.slug)"
            :class="[surfaceClass, 'group flex flex-col overflow-hidden transition hover:ring-2 hover:ring-primary']"
          >
            <img
              v-if="project.image"
              :src="project.image"
              :alt="tr(project.name)"
              class="aspect-video w-full object-cover"
              loading="lazy"
            >
            <div
              v-else
              class="bg-elevated flex aspect-video w-full items-center justify-center"
            >
              <UIcon
                name="i-lucide-folder-kanban"
                class="text-dimmed size-10"
              />
            </div>
            <div class="flex flex-1 flex-col gap-2 p-4">
              <span
                v-if="dates(project)"
                class="text-muted text-xs"
              >{{ dates(project) }}</span>
              <h2 class="text-highlighted text-lg font-semibold group-hover:underline">
                {{ tr(project.name) }}
              </h2>
              <p
                v-if="tr(project.description)"
                class="text-muted line-clamp-3 text-sm"
              >
                {{ tr(project.description) }}
              </p>
            </div>
          </ULink>
        </div>
      </UPageBody>
    </UPage>
  </UContainer>
</template>
