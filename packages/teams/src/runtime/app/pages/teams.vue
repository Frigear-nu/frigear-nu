<script setup lang="ts">
import { teamsApi } from '../../utils/api'
import type { PublicTeamSummaryDto } from '../../../types'
import { computed, errorMessage, surfaceClass, useCachedFetch, useFormat, useModuleT, useSeoMeta, useTeamLinks, useTeamSection, useTeamsTranslate } from '#imports'

defineOptions({ name: 'TeamsPublicPage' })

// The public list of one section (`/teams`, ...; one page per section, see `useTeamSection`): every team
// of the section's kinds that is public and has a URL name, as cards with the image, name, kind and description.
const t = useModuleT('teams')
const tr = useTeamsTranslate()
const format = useFormat()
const links = useTeamLinks()
const { section, label, labelLower } = useTeamSection()

const { data, error, loading, refresh } = await useCachedFetch<PublicTeamSummaryDto[]>(teamsApi.publicTeams, {
  key: `teams:public:${section.value.path}`,
  query: { section: section.value.path },
  ttl: 0,
})
const teams = computed(() => data.value ?? [])

useSeoMeta({ title: () => label.value })

const dates = (team: PublicTeamSummaryDto) => team.startsAt || team.endsAt
  ? format.dateRange(team.startsAt ?? team.endsAt, team.startsAt ? team.endsAt : null)
  : null
</script>

<template>
  <UContainer>
    <UPage>
      <UPageHeader
        :title="label"
        :description="t('public.description', 'The {items} you can join.', { items: labelLower })"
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
          v-else-if="error && !teams.length"
          icon="i-lucide-circle-alert"
          :title="t('public.loadFailed', 'The {items} could not be loaded', { items: labelLower })"
          :description="errorMessage(error, '')"
          :actions="[{ label: t('tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
        />
        <UEmpty
          v-else-if="!teams.length"
          icon="i-lucide-users-round"
          :title="t('public.empty', 'No {items} to show yet', { items: labelLower })"
          :description="t('public.emptyDescription', 'They appear here once they are made public.')"
        />
        <div
          v-else
          class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <ULink
            v-for="team in teams"
            :key="team.slug"
            :to="links.publicTeam(team.section, team.slug)"
            :class="[surfaceClass, 'group flex flex-col overflow-hidden transition hover:ring-2 hover:ring-primary']"
          >
            <img
              v-if="team.image"
              :src="team.image"
              :alt="tr(team.name)"
              class="aspect-video w-full object-cover"
              loading="lazy"
            >
            <div
              v-else
              class="bg-elevated flex aspect-video w-full items-center justify-center"
            >
              <UIcon
                name="i-lucide-users-round"
                class="text-dimmed size-10"
              />
            </div>
            <div class="flex flex-1 flex-col gap-2 p-4">
              <div class="flex flex-wrap items-center gap-2">
                <UBadge
                  color="primary"
                  variant="subtle"
                  :label="tr(team.kindLabel)"
                />
                <span
                  v-if="dates(team)"
                  class="text-muted text-xs"
                >{{ dates(team) }}</span>
              </div>
              <h2 class="text-highlighted text-lg font-semibold group-hover:underline">
                {{ tr(team.name) }}
              </h2>
              <p
                v-if="tr(team.description)"
                class="text-muted line-clamp-3 text-sm"
              >
                {{ tr(team.description) }}
              </p>
            </div>
          </ULink>
        </div>
      </UPageBody>
    </UPage>
  </UContainer>
</template>
