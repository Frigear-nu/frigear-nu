<script setup lang="ts">
import { teamsApi } from '../../utils/api'
import type { PublicTeamSummaryDto } from '../../../types'
import { errorMessage, surfaceClass, useFetch, useFormat, useModuleT, useSeoMeta, useTeamLinks, useTeamsTranslate } from '#imports'

defineOptions({ name: 'TeamsPublicPage' })

// The public team list (`teams.settings.pages.public`, `/teams` by default): every team that is public and has a URL
// name, as cards with the image, name, kind and description.
const t = useModuleT('teams')
const tr = useTeamsTranslate()
const format = useFormat()
const links = useTeamLinks()

const { data: teams, error, refresh } = await useFetch<PublicTeamSummaryDto[]>(teamsApi.publicTeams, { key: 'teams:public', default: () => [] })

useSeoMeta({ title: () => t('public.title', 'Teams') })

const dates = (team: PublicTeamSummaryDto) => team.startsAt || team.endsAt
  ? format.dateRange(team.startsAt ?? team.endsAt, team.startsAt ? team.endsAt : null)
  : null
</script>

<template>
  <UContainer>
    <UPage>
      <UPageHeader
        :title="t('public.title', 'Teams')"
        :description="t('public.description', 'The teams and projects you can join.')"
      />
      <UPageBody>
        <UEmpty
          v-if="error"
          icon="i-lucide-circle-alert"
          :title="t('public.loadFailed', 'The teams could not be loaded')"
          :description="errorMessage(error, '')"
          :actions="[{ label: t('tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
        />
        <UEmpty
          v-else-if="!teams.length"
          icon="i-lucide-users-round"
          :title="t('public.empty', 'No teams to show yet')"
          :description="t('public.emptyDescription', 'Teams appear here once they are made public.')"
        />
        <div
          v-else
          class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <ULink
            v-for="team in teams"
            :key="team.slug"
            :to="links.publicTeam(team.slug)"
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
