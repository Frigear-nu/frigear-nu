<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { refDebounced } from '@vueuse/core'
import { z } from 'zod'
import type { StaffProject, StaffProjectTeam, StaffTeamLadder } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import type { AdminTeamDto, Translated } from '../../../types'
import { $fetch, computed, reactive, ref, useAction, useFetch, useModuleT, useTeamsTranslate } from '#imports'

defineOptions({ name: 'ProjectTeamSlideover' })

// Puts a team on `project`, or edits the note of a team on it (`link`). Any team may be picked but those in `exclude`.
// Opened by `useProjectTeamActions()`; closes with the saved link.
const props = defineProps<{ project: StaffProject, link?: StaffProjectTeam, exclude?: string[] }>()
const emit = defineEmits<{ close: [saved: StaffProjectTeam | false] }>()

const t = useModuleT('teams')
const tr = useTeamsTranslate()
const { busy, run } = useAction()

const schema = z.object({
  teamId: z.string().min(1, t('projects.admin.teamRequired', 'Choose a team.')),
  note: z.custom<Translated | null | undefined>().optional(),
})
type State = z.output<typeof schema>
const state = reactive<State>({ teamId: props.link?.teamId ?? '', note: props.link?.note ?? undefined })

// Teams are searched on the server (name in any language), so every team can be picked, not only the first page.
const search = ref('')
const q = refDebounced(search, 250)
const { data: teams, status: teamsStatus } = useFetch<{ items: AdminTeamDto[] }>(teamsApi.admin.teams, {
  key: `teams:project-teams:${props.project.id}`,
  query: computed(() => ({ pageSize: 50, ...(q.value.trim() ? { q: q.value.trim() } : {}) })),
  server: false,
  lazy: true,
  default: () => ({ items: [] }),
})
const { data: ladders } = useFetch<StaffTeamLadder[]>(teamsApi.admin.ladders, { key: 'teams:project-team-ladders', server: false, lazy: true, default: () => [] })
const excluded = computed(() => new Set(props.exclude ?? []))
const teamItems = computed(() => (teams.value?.items ?? [])
  .filter(team => !excluded.value.has(team.id))
  .map(team => ({ label: tr(team.name), description: tr.kindLabel(ladders.value, team.kind), value: team.id })))

async function save(event: FormSubmitEvent<State>) {
  const note = event.data.note ?? null
  const saved = await run(
    () => props.link
      ? $fetch<StaffProjectTeam>(teamsApi.admin.projectTeam(props.project.id, props.link.id), { method: 'PATCH', body: { note } })
      : $fetch<StaffProjectTeam>(teamsApi.admin.projectTeams(props.project.id), { method: 'POST', body: { teamId: event.data.teamId, note } }),
    {
      success: props.link
        ? t('projects.admin.teamNoteSaved', 'Saved the note')
        : t('projects.admin.teamAdded', 'Added {name} to the project', { name: tr(teams.value?.items.find(team => team.id === event.data.teamId)?.name) }),
    },
  )
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    form-id="project-team-form"
    :title="link ? t('projects.admin.editTeamNote', 'Edit note') : t('projects.admin.addTeam', 'Add team to project')"
    :description="link
      ? tr(link.team.name)
      : t('projects.admin.addTeamHelp', 'A team that works on {name}. The project page and the team page link to each other while both are public.', { name: tr(project.name) })"
    :submit-label="link ? t('projects.admin.saveTeamNote', 'Save note') : t('projects.admin.addTeam', 'Add team to project')"
    :loading="busy"
    @close="emit('close', false)"
  >
    <UForm
      id="project-team-form"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        v-if="!link"
        name="teamId"
        :label="t('projects.admin.team', 'Team')"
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
          :placeholder="t('projects.admin.chooseTeam', 'Choose a team')"
          :search-input="{ placeholder: t('admin.search', 'Search teams') }"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('projects.admin.teamNote', 'Note')"
        :description="t('projects.admin.teamNoteHelp', 'What the team does on the project. Shown on both public pages.')"
      >
        <TranslatedInput v-model="state.note" />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
