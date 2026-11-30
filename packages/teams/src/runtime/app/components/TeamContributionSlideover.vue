<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { refDebounced } from '@vueuse/core'
import { z } from 'zod'
import type { StaffTeam, StaffTeamContribution, StaffTeamLadder } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import type { AdminTeamDto, Translated } from '../../../types'
import { $fetch, computed, reactive, ref, useAction, useFetch, useModuleT, useTeamsTranslate } from '#imports'

defineOptions({ name: 'TeamContributionSlideover' })

// Links a team that works on `project`, or edits the note of a link (`contribution`). Any team may be picked but the
// project itself and the teams in `exclude`. Opened by `useTeamContributionActions()`; closes with the saved link.
const props = defineProps<{ project: StaffTeam, contribution?: StaffTeamContribution, exclude?: string[] }>()
const emit = defineEmits<{ close: [saved: StaffTeamContribution | false] }>()

const t = useModuleT('teams')
const tr = useTeamsTranslate()
const { busy, run } = useAction()

const schema = z.object({
  teamId: z.string().min(1, t('admin.contributionTeamRequired', 'Choose a team.')),
  note: z.custom<Translated | null | undefined>().optional(),
})
type State = z.output<typeof schema>
const state = reactive<State>({ teamId: props.contribution?.teamId ?? '', note: props.contribution?.note ?? undefined })

// Teams are searched on the server (name in any language), so every team can be picked, not only the first page.
const search = ref('')
const q = refDebounced(search, 250)
const { data: teams, status: teamsStatus } = useFetch<{ items: AdminTeamDto[] }>(teamsApi.admin.teams, {
  key: `teams:contribution-teams:${props.project.id}`,
  query: computed(() => ({ pageSize: 50, ...(q.value.trim() ? { q: q.value.trim() } : {}) })),
  server: false,
  lazy: true,
  default: () => ({ items: [] }),
})
const { data: ladders } = useFetch<StaffTeamLadder[]>(teamsApi.admin.ladders, { key: 'teams:contribution-ladders', server: false, lazy: true, default: () => [] })
const excluded = computed(() => new Set([props.project.id, ...(props.exclude ?? [])]))
const teamItems = computed(() => (teams.value?.items ?? [])
  .filter(team => !excluded.value.has(team.id))
  .map(team => ({ label: tr(team.name), description: tr.kindLabel(ladders.value, team.kind), value: team.id })))

async function save(event: FormSubmitEvent<State>) {
  const note = event.data.note ?? null
  const saved = await run(
    () => props.contribution
      ? $fetch<StaffTeamContribution>(teamsApi.admin.contribution(props.project.id, props.contribution.id), { method: 'PATCH', body: { note } })
      : $fetch<StaffTeamContribution>(teamsApi.admin.contributions(props.project.id), { method: 'POST', body: { teamId: event.data.teamId, note } }),
    {
      success: props.contribution
        ? t('admin.contributionSaved', 'Saved the note')
        : t('admin.contributionAdded', 'Added {name}', { name: tr(teams.value?.items.find(team => team.id === event.data.teamId)?.name) }),
    },
  )
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    form-id="team-contribution-form"
    :title="contribution ? t('admin.editContributionNote', 'Edit note') : t('admin.addContribution', 'Add team')"
    :description="contribution
      ? tr(contribution.team.name)
      : t('admin.contributionHelp', 'A team that works on {name}. Both public pages link to each other while both teams are public.', { name: tr(project.name) })"
    :submit-label="contribution ? t('admin.saveContribution', 'Save note') : t('admin.addContribution', 'Add team')"
    :loading="busy"
    @close="emit('close', false)"
  >
    <UForm
      id="team-contribution-form"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        v-if="!contribution"
        name="teamId"
        :label="t('admin.contributionTeam', 'Team')"
        required
      >
        <USelectMenu
          v-model="state.teamId"
          v-model:search-term="search"
          :items="teamItems"
          value-key="value"
          ignore-filter
          :loading="teamsStatus === 'pending'"
          class="w-full"
          :placeholder="t('grants.chooseTeam', 'Choose a team')"
          :search-input="{ placeholder: t('grants.searchTeams', 'Search teams') }"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('admin.contributionNote', 'Note')"
        :description="t('admin.contributionNoteHelp', 'What the team does there. Shown on both public pages.')"
      >
        <TranslatedInput v-model="state.note" />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
