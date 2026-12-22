<script setup lang="ts">
import { teamsApi } from '../../utils/api'
import type { MyTeamDto } from '../../../types'
import { $fetch, computed, ref, surfaceClass, useAction, useCachedFetch, useModuleT, useTeamLinks, useTeamsTranslate } from '#imports'

defineOptions({ name: 'TeamsMineItem' })

// The `teams.mine` item of the `crew.home` dashboard: the teams the person is on, with their role. `GET /api/teams/me`
// lists explicit memberships first, then roles a mapping rule gives them (`source: 'mapped'`). On a team with a public
// page, a member of their own (explicit) membership chooses whether they are shown there ("Show me on the public page").
const t = useModuleT('teams')
const tr = useTeamsTranslate()
const links = useTeamLinks()
const { run } = useAction()

// The last response shows at once; every mount asks again, through the dashboard's one request when it is running.
const { data, error, loading } = useCachedFetch<MyTeamDto[]>(teamsApi.me.teams, {
  key: 'teams:dashboard:mine',
  ttl: 0,
  lazy: true,
  onResponseError: () => {},
})
const teams = computed(() => (data.value ?? []).slice(0, 6))
const more = computed(() => Math.max(0, (data.value?.length ?? 0) - teams.value.length))

// The ladder's label of the role, in the reader's language; the key as a word when there is none.
// The switch of one team while its change is saved.
const saving = ref<string | null>(null)
async function setShown(team: MyTeamDto, showPublicly: boolean) {
  saving.value = team.teamId
  const saved = await run(
    () => $fetch(teamsApi.me.visibility(team.teamId), { method: 'PUT', body: { showPublicly } }),
    { success: showPublicly
      ? t('dashboard.shownOn', 'You are shown on the page of {team}', { team: tr(team.name) })
      : t('dashboard.hiddenFrom', 'You are no longer shown on the page of {team}', { team: tr(team.name) }) },
  )
  if (saved) team.showPublicly = showPublicly
  saving.value = null
}

const roleName = (team: MyTeamDto) => {
  const label = team.roleLabel ? tr(team.roleLabel) : ''
  return label && label !== team.role ? label : team.role.replace(/[-_]+/g, ' ').replace(/^./, letter => letter.toUpperCase())
}
</script>

<template>
  <div
    v-if="loading"
    :class="[surfaceClass, 'flex h-full flex-col gap-4 p-4']"
    aria-busy="true"
  >
    <div
      v-for="index in 2"
      :key="index"
      class="flex items-center gap-3"
    >
      <USkeleton class="size-9 shrink-0 rounded-lg" />
      <USkeleton class="h-4 flex-1" />
      <USkeleton class="h-5 w-16" />
    </div>
  </div>
  <div
    v-else-if="error && !data?.length"
    :class="[surfaceClass, 'text-error h-full p-4 text-sm']"
  >
    {{ t('dashboard.mineFailed', 'Could not load your teams.') }}
  </div>
  <EmptyCard
    v-else-if="!teams.length"
    icon="i-lucide-users-round"
    :title="t('dashboard.mineEmpty', 'You are not on a team yet')"
    :description="t('dashboard.mineEmptyDescription', 'The teams you work in show here, with your role.')"
  />
  <div
    v-else
    :class="[surfaceClass, 'h-full']"
  >
    <ul class="divide-default divide-y px-4 text-sm [&>li]:py-2.5">
      <li
        v-for="team in teams"
        :key="team.teamId"
        class="flex flex-col gap-1.5"
      >
        <div class="flex items-center gap-3">
          <UAvatar
            :alt="tr(team.name)"
            size="md"
            class="bg-primary/10 text-primary shrink-0 rounded-lg"
            :ui="{ fallback: 'text-primary font-semibold' }"
          />
          <ULink
            v-if="team.public && team.slug && links.publicTeam(team.section, team.slug)"
            :to="links.publicTeam(team.section, team.slug)"
            class="text-highlighted min-w-0 flex-1 truncate font-medium hover:underline"
          >
            {{ tr(team.name) }}
          </ULink>
          <span
            v-else
            class="text-highlighted min-w-0 flex-1 truncate font-medium"
          >{{ tr(team.name) }}</span>
          <span class="flex shrink-0 items-center gap-2">
            <UBadge
              v-if="team.source === 'mapped'"
              color="neutral"
              variant="outline"
              :label="t('dashboard.mapped', 'By role')"
            />
            <UBadge
              color="primary"
              variant="subtle"
              :label="roleName(team)"
            />
          </span>
        </div>
        <USwitch
          v-if="team.public && team.showPublicly !== null"
          :model-value="team.showPublicly"
          :loading="saving === team.teamId"
          :disabled="saving === team.teamId"
          size="sm"
          class="ps-11"
          :label="t('dashboard.showMe', 'Show me on the public page')"
          @update:model-value="(value: boolean) => setShown(team, value)"
        />
      </li>
    </ul>
    <p
      v-if="more"
      class="text-muted border-default border-t px-4 py-2.5 text-xs"
    >
      {{ t('dashboard.mineMore', '{count} more teams', { count: more }) }}
    </p>
  </div>
</template>
