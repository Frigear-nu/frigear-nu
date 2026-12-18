<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import ProjectContentSection from '../components/ProjectContentSection.vue'
import type { StaffProject, StaffProjectMember, StaffProjectTeam, StaffTeamLadder } from '../utils/admin-team'
import { teamOwnerText } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import { computed, emptyCell, errorMessage, h, navigateTo, resolveComponent, tableUi, useFetch, useFormat, useModuleT, useProjectActions, useProjectMemberActions, useProjectTeamActions, useRoute, useTeamLinks, useTeamsTranslate, useUserSession } from '#imports'

defineOptions({ name: 'TeamsAdminProjectPage' })

const t = useModuleT('teams')
const route = useRoute()
const tr = useTeamsTranslate()
const format = useFormat()
const links = useTeamLinks()
const actions = useProjectActions()
const id = computed(() => String(route.params.id))
const { user: sessionUser } = useUserSession()
const currentUserId = computed(() => (sessionUser.value?.id === undefined || sessionUser.value?.id === null ? null : Number(sessionUser.value.id)))

const { data: project, error, refresh } = await useFetch<StaffProject>(() => teamsApi.admin.project(id.value))
const notFound = computed(() => error.value?.statusCode === 404)
const forbidden = computed(() => error.value?.statusCode === 401 || error.value?.statusCode === 403)

const { data: teams, status: teamsStatus, refresh: refreshTeams } = await useFetch<StaffProjectTeam[]>(() => teamsApi.admin.projectTeams(id.value), { default: () => [] })
const { data: members, status: membersStatus, refresh: refreshMembers } = await useFetch<StaffProjectMember[]>(() => teamsApi.admin.projectMembers(id.value), { default: () => [] })
// For the teams' kind labels; until it loads a kind shows its key title-cased.
const { data: ladders } = await useFetch<StaffTeamLadder[]>(teamsApi.admin.ladders, { key: 'teams:admin:ladders', default: () => [] })

const teamActions = useProjectTeamActions(() => project.value!, () => teams.value.map(link => link.teamId))
const memberActions = useProjectMemberActions(() => project.value!)
const refreshAll = async () => {
  await Promise.all([refresh(), refreshTeams(), refreshMembers()])
}

const publicPageText = computed(() => {
  if (!project.value?.public) return t('projects.admin.publicOff', 'Not shown')
  if (!project.value.slug) return t('projects.admin.publicNoSlug', 'Public, but without a URL name: not shown')
  return links.publicProject(project.value.slug) ?? project.value.slug
})

const facts = computed(() => project.value
  ? [
      { key: 'dates', label: t('projects.admin.dates', 'Dates'), value: project.value.startsAt || project.value.endsAt ? format.dateRange(project.value.startsAt ?? project.value.endsAt, project.value.startsAt ? project.value.endsAt : null) : null },
      { key: 'owner', label: t('projects.admin.owner', 'Owner'), value: teamOwnerText(project.value, tr, t('admin.ownerTypes.platform', 'Platform')) },
      { key: 'public', label: t('projects.admin.publicPage', 'Public page'), value: publicPageText.value },
      { key: 'contact', label: t('projects.admin.contactEmail', 'Contact email'), value: project.value.contactEmail },
      { key: 'form', label: t('projects.admin.form', 'Application form'), value: project.value.formRef },
      { key: 'description', label: t('projects.admin.description', 'Description'), value: tr(project.value.description) || null },
    ]
  : [])

const TableIdentity = resolveComponent('TableIdentity')
const StatusBadge = resolveComponent('StatusBadge')
const RowMenu = resolveComponent('RowMenu')

const shownBadge = (shown: boolean) => h(StatusBadge, {
  status: shown ? 'shown' : 'hidden',
  label: shown ? t('admin.visibilityShown', 'Shown') : t('admin.visibilityHidden', 'Hidden'),
  colors: { shown: 'success', hidden: 'neutral' },
})

const teamColumns = computed<TableColumn<StaffProjectTeam>[]>(() => [
  {
    id: 'team',
    header: t('projects.admin.team', 'Team'),
    cell: ({ row }) => h(TableIdentity, { title: tr(row.original.team.name), description: tr.kindLabel(ladders.value, row.original.team.kind) }),
  },
  {
    id: 'note',
    header: t('projects.admin.teamNote', 'Note'),
    cell: ({ row }) => tr(row.original.note) || emptyCell(),
  },
  {
    id: 'public',
    header: t('projects.admin.publicPage', 'Public page'),
    cell: ({ row }) => shownBadge(row.original.team.public && !!row.original.team.slug),
  },
  {
    id: 'actions',
    meta: { class: { th: 'w-0', td: 'w-0' } },
    cell: ({ row }) => h(RowMenu, { items: teamActions.menu(row.original, { onChanged: refreshAll }), subject: tr(row.original.team.name) }),
  },
])

// Who listed a person on the public page: they themselves, or staff (with the date).
const visibilityText = (member: StaffProjectMember) => {
  const setter = member.showPubliclySetBy
  if (!setter) return null
  if (setter.self) return t('admin.visibilitySelf', 'Their own choice')
  if (currentUserId.value !== null && setter.userId === currentUserId.value) {
    return member.showPubliclySetAt ? t('admin.visibilityYouOn', 'Set by you on {date}', { date: format.date(member.showPubliclySetAt) }) : t('admin.visibilityYou', 'Set by you')
  }
  const name = setter.name ?? `#${setter.userId}`
  return member.showPubliclySetAt
    ? t('admin.visibilitySetBy', 'Set by {name} on {date}', { name, date: format.date(member.showPubliclySetAt) })
    : t('admin.visibilitySetByName', 'Set by {name}', { name })
}

const memberColumns = computed<TableColumn<StaffProjectMember>[]>(() => [
  {
    id: 'member',
    header: t('projects.admin.person', 'Person'),
    cell: ({ row }) => h(TableIdentity, {
      // A member without a name goes by their email, with a person icon for an avatar.
      title: row.original.name || row.original.email || `#${row.original.userId}`,
      description: row.original.name ? row.original.email ?? null : null,
      avatar: { src: row.original.avatar ?? undefined, alt: row.original.name || undefined },
    }),
  },
  {
    accessorKey: 'role',
    header: t('projects.admin.role', 'Role'),
    cell: ({ row }) => h(StatusBadge, {
      status: row.original.role,
      label: row.original.role === 'lead' ? t('projects.roles.lead', 'Project lead') : t('projects.roles.member', 'Project member'),
      colors: { lead: 'primary', member: 'neutral' },
    }),
  },
  {
    id: 'visibility',
    header: t('projects.admin.publicPage', 'Public page'),
    cell: ({ row }) => h('div', { class: 'flex flex-col gap-0.5' }, [
      shownBadge(row.original.showPublicly),
      visibilityText(row.original) ? h('span', { class: 'text-muted text-xs' }, visibilityText(row.original)!) : null,
    ]),
  },
  {
    accessorKey: 'addedAt',
    header: t('projects.admin.addedAt', 'Added'),
    cell: ({ row }) => h('span', { class: 'tabular-nums' }, format.date(row.original.addedAt)),
  },
  {
    id: 'actions',
    meta: { class: { th: 'w-0', td: 'w-0' } },
    cell: ({ row }) => h(RowMenu, { items: memberActions.menu(row.original, { onChanged: refreshAll }), subject: row.original.name ?? '' }),
  },
])

async function addTeam() {
  if (await teamActions.add()) await refreshAll()
}
async function addMember() {
  if (await memberActions.add()) await refreshAll()
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <template v-if="project">
      <PageHeading
        :title="tr(project.name)"
        :breadcrumb="[{ label: t('projects.admin.title', 'Projects'), to: links.adminProjects() }, { label: tr(project.name) }]"
      >
        <template #actions>
          <TooltipButton
            icon="i-lucide-plus"
            :label="t('projects.admin.addTeam', 'Add team to project')"
            :tooltip="t('projects.admin.addTeamHint', 'Link a team that works on this project, with a note on what it does')"
            @click="addTeam"
          />
          <RowMenu
            variant="outline"
            :subject="tr(project.name)"
            :items="actions.menu(project, { open: false, onChanged: refresh, onRemoved: () => navigateTo(links.adminProjects()) })"
          />
        </template>
      </PageHeading>

      <SectionCard :title="t('projects.admin.keyFacts', 'Project')">
        <DescriptionList :items="facts" />
      </SectionCard>

      <ProjectContentSection
        :project="project"
        @saved="refresh()"
      />

      <TableCard
        :title="t('projects.admin.teamsOnProject', 'Teams on this project')"
        :description="t('projects.admin.teamsOnProjectDescription', 'The teams that work on {name}. The volunteers belong to these teams. Public teams are listed on the project\'s public page, and the project on theirs.', { name: tr(project.name) })"
        :loading="teamsStatus === 'pending' && !teams.length"
      >
        <UTable
          :data="teams"
          :columns="teamColumns"
          :ui="tableUi()"
          @select="(_: Event, row: { original: StaffProjectTeam }) => navigateTo(links.adminTeam(row.original.teamId))"
        >
          <template #empty>
            <UEmpty
              variant="naked"
              icon="i-lucide-link"
              :title="t('projects.admin.noTeams', 'No teams on this project yet')"
              :description="t('projects.admin.noTeamsDescription', 'Add the teams that work on the project, such as the bar and the build crew.')"
              :actions="[{ label: t('projects.admin.addTeam', 'Add team to project'), icon: 'i-lucide-plus', onClick: addTeam }]"
            />
          </template>
        </UTable>
      </TableCard>

      <TableCard
        :title="t('projects.admin.leadsAndMembersTitle', 'Project leads and members')"
        :description="t('projects.admin.leadsAndMembersDescription', 'The people of the project itself. Being a project lead gives no extra rights in the admin.')"
        :loading="membersStatus === 'pending' && !members.length"
      >
        <template #actions>
          <TooltipButton
            icon="i-lucide-user-plus"
            color="neutral"
            variant="outline"
            size="sm"
            :label="t('projects.admin.addMember', 'Add project lead or member')"
            :tooltip="t('projects.admin.addMemberHint', 'Pick a person and make them a lead or member of this project')"
            @click="addMember"
          />
        </template>
        <UTable
          :data="members"
          :columns="memberColumns"
          :ui="tableUi({ tr: '' })"
        >
          <template #empty>
            <UEmpty
              variant="naked"
              icon="i-lucide-user-round"
              :title="t('projects.admin.noMembers', 'No project leads yet')"
              :description="t('projects.admin.noMembersDescription', 'Add the project lead, and anyone else who works on the project itself.')"
              :actions="[{ label: t('projects.admin.addMember', 'Add project lead or member'), icon: 'i-lucide-user-plus', onClick: addMember }]"
            />
          </template>
        </UTable>
      </TableCard>
    </template>

    <UEmpty
      v-else-if="forbidden"
      icon="i-lucide-lock"
      :title="t('projects.admin.forbidden', 'You do not have access to projects')"
      :actions="[{ label: t('projects.admin.allProjects', 'All projects'), to: links.adminProjects(), color: 'neutral', variant: 'outline' }]"
    />
    <UEmpty
      v-else-if="notFound || !error"
      icon="i-lucide-folder-kanban"
      :title="t('projects.notFound', 'Project not found')"
      :actions="[{ label: t('projects.admin.allProjects', 'All projects'), to: links.adminProjects(), color: 'neutral', variant: 'outline' }]"
    />
    <UEmpty
      v-else
      icon="i-lucide-circle-alert"
      :title="t('projects.admin.projectLoadFailed', 'The project could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="[{ label: t('tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />
  </div>
</template>
