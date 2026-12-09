import type { H3Event } from 'h3'
import type { Translated } from '@frigear-nu/ui/translated'
import type { UserRef } from '@frigear-nu/users'

export type { Translated }

/**
 * Who owns a team, or any record a module keeps per owner (a help-center category, a mailbox): `platform`, `operation`, `team`,
 * or a type an app adds through `teams:owner:resolve`. Teams owns this type; other modules import it from
 * `@frigear-nu/teams`. There is no global list of owner types.
 */
export type OwnerType = 'platform' | 'operation' | 'team' | (string & {})

/**
 * A reference to a record's owner, stored as the `ownerType` / `ownerId` columns. `type` is never null: a record with
 * no other owner is `{ type: 'platform', id: null }`. `id` is text, and `null` for `platform`.
 */
export type OwnerRef = {
  type: OwnerType
  id: string | null
}

/** A team role a user holds, on one team of one owner. */
export type TeamRoleGrant = {
  ownerType: OwnerType
  /** `null` for a team owned by the platform, as in {@link OwnerRef}. */
  ownerId: string | null
  teamId: string
  kind: string
  role: string
  /** `explicit`: a stored membership. `mapped`: resolved at read time from a role mapping rule. */
  source: 'explicit' | 'mapped'
}

/** A `team` grant on one team: the users holding `minRole` or a higher role on that team. */
export type TeamIdGrant = { kind: 'team', teamId: string, minRole: string }

/** A `team` grant on every team of a kind: the users holding `minRole` or a higher role on any team of `teamKind`. */
export type TeamKindGrant = { kind: 'team', teamKind: string, minRole: string }

/**
 * The `team` grant of `@frigear-nu/auth`: one team (`teamId`) or every team of a kind (`teamKind`), at `minRole` or
 * above on the kind's ladder.
 */
export type TeamGrant = TeamIdGrant | TeamKindGrant

/**
 * Context of `teams:owner:resolve`: the module that knows `owner.type` sets `label` and `exists`. Teams answers
 * `platform`, `team` and `operation` (when `@frigear-nu/operations` is installed) itself; both stay `null` when nobody
 * answers.
 */
export type TeamsOwnerResolveContext = {
  event: H3Event | undefined
  owner: OwnerRef
  label: Translated | null
  exists: boolean | null
}

/** One owner found by `teams:owner:search`: its id (stored as `ownerId`) and its label. */
export type TeamsOwnerSearchResult = {
  id: string
  label: Translated
}

/**
 * Context of `teams:owner:search`: the module that knows `type` sets `searchable` and pushes at most `limit` owners
 * whose name contains `q` (case-insensitive; an empty `q` lists the first ones), ordered by name. Teams answers `team`
 * and `operation` (when `@frigear-nu/operations` is installed) itself. `searchable` stays `false` when nobody answers,
 * and pickers then fall back to typing the id.
 */
export type TeamsOwnerSearchContext = {
  event: H3Event | undefined
  type: OwnerType
  q: string
  limit: number
  results: TeamsOwnerSearchResult[]
  /** Set to `true` by the listener that knows `type`, even when nothing matches. */
  searchable: boolean
}

/** One role of a ladder: a lower-case `key` (stored on members and mapping rules) and its label. */
export type TeamLadderRole = {
  key: string
  label: Translated
}

/** The roles of a team kind, lowest first, and the lowest role that leads the team (`teams:lead`). */
export type TeamLadder = {
  /** The kind's name in the admin selects and on the public pages. Unset: the key, title-cased (`first-aid` -> `First aid`). */
  label?: Translated
  /** One line about the kind, shown under it in the kind selects. */
  description?: Translated
  /** The public section the kind's teams are listed in. Unset: the default `teams` section (`/teams`). */
  section?: TeamSection
  roles: TeamLadderRole[]
  /** The lowest role that counts as a lead of the team. Unset: nobody leads a team of this kind. */
  leadFrom?: string | null
}

/**
 * A section of the public pages: its teams are listed at `/<path>` and shown at `/<path>/:slug`. `label` is the plural
 * ("Crews"), `itemLabel` the singular ("Crew"), used in the page wording.
 */
export type TeamSection = {
  path: string
  label: Translated
  itemLabel?: Translated
}

/** A section with its page paths (`public.teams.sections`). */
export type TeamPublicSection = TeamSection & {
  /** The list page, e.g. `/teams`. */
  list: string
  /** The team page, e.g. `/teams/:slug`. */
  team: string
}

/**
 * What a mapping rule matches: a global role (with inheritance), or an active subscription to a plan. A role match can
 * leave out the holders of other roles (`except`, inheritance included): `{ role: 'barmanager', except: ['eventmanager'] }`
 * matches the barmanagers but not the roles above them that inherit it.
 */
export type TeamRoleMatch = { role: string, except?: string[] } | { plan: string }

export type ModuleOptions = {
  /**
   * The built-in ladders, by team kind. They are stored in `team_role_ladders` on the first request when the kind has
   * no row yet, and admins may edit the row later. Merged over the one generic ladder the module ships, the `default`
   * kind (`member`, `lead`; `lead` leads). The app defines its own kinds and roles here. Projects are not a team kind:
   * they are their own records (`seed.projects`, `/admin/projects`).
   *
   * Seed only: once a kind's row is stored, the stored row wins, whether or not an admin edited it. Changing a kind
   * here later (a new role, another `leadFrom`) does not change the stored ladder: edit it in the admin
   * (`PUT /api/admin/teams/ladders/:kind`). A new kind is still stored on the next start.
   */
  ladders?: Record<string, TeamLadder>
  /**
   * Image uploads in the staff team and project forms, stored in NuxtHub Blob (`teams/<id>/`) and served publicly by
   * `GET /api/teams/images/:teamId/:file` and `GET /api/projects/images/:projectId/:file`. Off by default; turns NuxtHub
   * Blob on.
   */
  imageUpload?: boolean
  /** The largest image upload in bytes (2 MB by default). */
  maxImageBytes?: number
  /**
   * Teams and projects to create when their slug does not exist yet (never updated afterwards, so staff edits are
   * safe). Only runs when `enabled` is true, e.g. through `NUXT_TEAMS_SEED_ENABLED=true`. The package ships none.
   */
  seed?: {
    enabled?: boolean
    teams?: TeamSeed[]
    projects?: ProjectSeed[]
  }
  settings?: {
    pages?: {
      /**
       * The public pages: one list and one team page per section (`/teams`, `/teams/:slug`, ...; a kind picks its
       * section with its ladder's `section`), and the projects (`/projects`, `/projects/:slug`). On by default; a string
       * puts every page under that prefix (`/crew` -> `/crew/teams`, `/crew/projects`); `false` turns them off. Only
       * teams and projects that are `public` and have a slug are shown.
       */
      public?: string | boolean
      /** Staff team list (needs `teams:manage`). `true` = `/admin/teams`. Off by default. */
      admin?: string | boolean
      /** Staff team page (members, mapping rules, ladder); must contain an `:id` param. `true` = `/admin/teams/:id`. Off by default. */
      adminTeam?: string | boolean
      /** Staff project list (needs `teams:manage`). `true` = `/admin/projects`. Off by default. */
      adminProjects?: string | boolean
      /** Staff project page (teams on it, leads and members); must contain an `:id` param. `true` = `/admin/projects/:id`. Off by default. */
      adminProject?: string | boolean
    }
    /**
     * Add a "Teams" tab to the `admin.operations` tab area (when `@frigear-nu/widget` is installed). Defaults to `true`;
     * harmless when nothing renders the area.
     */
    operationsTab?: boolean
  }
}

export type PublicModuleOptions = {
  pages: { admin?: string, adminTeam?: string, adminProjects?: string, adminProject?: string }
  /** The public sections and their pages; empty when the public pages are off. */
  sections: TeamPublicSection[]
  /** The public project pages (`/projects`, `/projects/:slug`); `null` when the public pages are off. */
  projects: ProjectPublicPages | null
  /** `teams.imageUpload`: the staff form offers an image upload. */
  imageUpload: boolean
  /** The largest image upload in bytes, as built (`teams.maxImageBytes`); the project page editor checks it first. */
  maxImageBytes: number
  /** `@frigear-nu/forms` is installed: the staff form offers a form picker and the public page an "Apply" link. */
  forms: boolean
  /** `@frigear-nu/authorization` is installed: a mapping rule picks the global role with its `RoleSelect`. */
  roles: boolean
  /** `@frigear-nu/subscriptions` is installed: a mapping rule picks the plan with its `PlanSelect`. */
  plans: boolean
}

/** One team of the `teams.seed` option, created when no team has its slug. Platform-owned unless `ownerType` says otherwise. */
export type TeamSeed = {
  slug: string
  kind?: string
  ownerType?: OwnerType
  ownerId?: string | null
  name: Translated
  description?: Translated | null
  public?: boolean
  contactEmail?: string | null
  /** A form id or slug of `@frigear-nu/forms`. */
  formRef?: string | null
  /** ISO dates. */
  startsAt?: string | null
  endsAt?: string | null
}

/** The paths of the public project pages. */
export type ProjectPublicPages = {
  /** The list page, e.g. `/projects`. */
  list: string
  /** The project page, e.g. `/projects/:slug`. */
  project: string
}

/** One project of the `teams.seed` option, created when no project has its slug. Platform-owned unless `ownerType` says otherwise. */
export type ProjectSeed = {
  slug: string
  ownerType?: OwnerType
  ownerId?: string | null
  name: Translated
  description?: Translated | null
  public?: boolean
  contactEmail?: string | null
  /** A form id or slug of `@frigear-nu/forms`. */
  formRef?: string | null
  /** ISO dates. */
  startsAt?: string | null
  endsAt?: string | null
}

/** Where a team (or a mapping rule) belongs: `ownerId` is `null` for the platform. */
export type TeamOwner = {
  ownerType: OwnerType
  ownerId: string | null
}

/** A team as anybody who may read it sees it (`GET /api/teams/:id`). */
export type TeamDto = TeamOwner & {
  id: string
  parentId: string | null
  kind: string
  name: Translated
  description: Translated | null
  capacity: number | null
  sort: number
  /** The URL name of the public page; `null` without one. */
  slug: string | null
  /** Listed on the public pages (when it has a slug). */
  public: boolean
  /** The URL of the uploaded image (`/api/teams/images/<id>/<file>`), or `null`. */
  image: string | null
  contactEmail: string | null
  /** A form id or slug of `@frigear-nu/forms`, or `null`. */
  formRef: string | null
  startsAt: string | null
  endsAt: string | null
}

/** A team on the public pages (`GET /api/teams/public`): an allowlist, no ids of people, no owner. */
export type PublicTeamSummaryDto = {
  slug: string
  /** The path of the section the team is listed in (`teams`, `projects`, ...): build its links from it. */
  section: string
  kind: string
  /** The kind's label (`TeamLadder.label`), or the key title-cased. */
  kindLabel: Translated
  name: Translated
  description: Translated | null
  image: string | null
  startsAt: string | null
  endsAt: string | null
}

/** A member listed on a public team page: only members who turned `showPublicly` on. */
export type PublicTeamMemberDto = {
  name: string | null
  avatar: string | null
  roleLabel: Translated
}

/** A published form people apply to the team with. */
export type PublicTeamFormDto = {
  slug: string
  name: string
}

/** A public project a team works on, on the team's public page. */
export type PublicTeamProjectDto = {
  slug: string
  name: Translated
  image: string | null
  /** What the team does on the project. */
  note: Translated | null
}

/** One public team (`GET /api/teams/public/:slug`). */
export type PublicTeamDto = PublicTeamSummaryDto & {
  contactEmail: string | null
  /** Only when `@frigear-nu/forms` is installed and the linked form is published. */
  form: PublicTeamFormDto | null
  members: PublicTeamMemberDto[]
  /** The public projects this team works on. Projects that are not public are never listed. */
  projects: PublicTeamProjectDto[]
}

/** The staff view (`/api/admin/teams`): the same fields plus the audit dates, the owner's label and the member count. */
export type AdminTeamDto = TeamDto & {
  /** The owner's label from `teams:owner:resolve`, `null` for the platform or an owner nobody answers for. */
  ownerLabel: Translated | null
  /** Explicit members only: mapped members are resolved on demand. */
  memberCount: number
  createdAt: string
  updatedAt: string
}

/** One member of a team: an explicit membership (a row) or a mapped one (resolved from a rule, never stored). */
export type TeamMemberDto = {
  /** The membership row's id (`tmm_...`); `null` for a mapped member. */
  id: string | null
  teamId: string
  userId: number
  name: string | null
  avatar: string | null
  /** Only with `teams:pii`; otherwise left out. */
  email?: string | null
  role: string
  /**
   * Owned by consumers such as crew. Only `null` and `'active'` grant the role; any other value (`pending`,
   * `inactive`, ...) keeps the member listed without a grant. Always `null` for a mapped member. Left out unless the
   * caller manages (`teams:manage`) or leads (`teams:lead`) the team.
   */
  status?: string | null
  source: 'explicit' | 'mapped'
  /** When the membership was added; `null` for a mapped member. */
  addedAt: string | null
  /** Listed on the team's public page. Always `false` for a mapped member. */
  showPublicly: boolean
  /** Who last set `showPublicly` (the member, or staff), and when; `null` while nobody has. */
  showPubliclySetBy: TeamVisibilitySetter | null
  showPubliclySetAt: string | null
}

/** Who set a member's public visibility. `self`: the member themselves. */
export type TeamVisibilitySetter = {
  userId: number
  name: string | null
  self: boolean
}

/** My team roles (`GET /api/teams/me`): the grant plus the team's name. */
export type MyTeamDto = TeamRoleGrant & {
  name: Translated
  /** The team is on the public pages (public, with a slug). */
  public: boolean
  slug: string | null
  /** The path of the public section the team's kind is listed in. */
  section: string
  /** For an explicit membership: whether the caller is listed on the public page. `null` for a mapped role. */
  showPublicly: boolean | null
  /** The role's label on the team kind's ladder; the role key when the ladder does not have it. */
  roleLabel: Translated
}

/** A role mapping rule (`/api/admin/teams/mappings`). */
export type TeamRoleMappingDto = TeamOwner & {
  id: string
  /** `null`: every team of the owner. */
  teamId: string | null
  match: TeamRoleMatch
  teamRole: string
  priority: number
  createdAt: string
  updatedAt: string
}

/** A ladder as the API answers it (`/api/admin/teams/ladders/:kind`). */
export type TeamLadderDto = TeamLadder & {
  kind: string
  leadFrom: string | null
  /** `stored`: a row of `team_role_ladders`. `default`: the module option, not stored yet. */
  source: 'stored' | 'default'
}

/** One owner of the owner picker (`GET /api/admin/teams/owners`). */
export type TeamsOwnerOptionDto = {
  id: string
  label: Translated
}

/**
 * `GET /api/admin/teams/owners?type=&q=` (or `&id=` for one owner's label): the owners found, and whether any module
 * can search owners of `type` (`false`: the picker falls back to typing the id).
 */
export type TeamsOwnerOptionsDto = {
  items: TeamsOwnerOptionDto[]
  searchable: boolean
}

/** A user found by the staff lookup (`GET /api/admin/teams/users?q=`). `email` only with `teams:pii`. */
export type TeamUserLookupDto = {
  id: number
  name: string | null
  avatar: string | null
  email?: string | null
}

/** The `teams` claim of an id_token / userinfo with the `teams:read` scope: one entry per grant. */
export type TeamsClaimEntry = {
  id: string
  ownerType: OwnerType
  ownerId: string | null
  kind: string
  role: string
  source: 'explicit' | 'mapped'
}

/** A mapped grant while resolving: `priority` of the rule that produced it (default 0) decides between rules. */
export type TeamsMappedGrant = TeamRoleGrant & { priority?: number }

/** A team as the resolver sees it. */
export type TeamsResolverTeam = TeamOwner & { id: string, kind: string }

/** Context of `teams:member:added` and `teams:member:removed`. */
export type TeamMemberContext = {
  event: H3Event
  team: AdminTeamDto
  member: TeamMemberDto
}

/** Context of `teams:member:role-changed`. */
export type TeamMemberRoleChangedContext = TeamMemberContext & {
  from: string
  to: string
}

/**
 * Context of `teams:roles:resolve`. Listeners push mapped grants into `grants` (give them the `priority` of the rule
 * they stand for; explicit memberships always win). `owner` is `null` when every owner is resolved at once (the
 * team grant kind, the claim). `event` is `undefined` outside a request (the OAuth claim). When mapped members are
 * listed (`teamMembers(..., { mapped: true })`), listeners are called once per candidate with `teams` holding that one
 * team, its `owner`, and only the rules teams cannot answer in bulk itself (not `role` rules, nor `plan` rules when
 * `@frigear-nu/subscriptions` is installed): a listener should not query per call there.
 */
export type TeamsRolesResolveContext = {
  event: H3Event | undefined
  user: { id: string | number }
  owner: TeamOwner | null
  /** The user's global roles (closed over `inherit`). */
  globalRoles: string[]
  /** The mapping rules in play, every kind of `match`: listeners pick the ones they answer (teams answers `plan`). */
  rules: TeamRoleMappingDto[]
  /** The teams those rules can apply to. */
  teams: TeamsResolverTeam[]
  /** Kind to ordered role keys, lowest first. */
  ladders: Record<string, string[]>
  grants: TeamsMappedGrant[]
}

/**
 * Context of `teams:members:candidates`: listeners add the ids of users who may hold a mapped role on `team`, so
 * `GET /api/teams/:id/members?include=mapped` can list them. Teams adds the users with an assigned role in
 * `@frigear-nu/authorization` and the subscribers of mapped plans itself. Each candidate is checked with the resolver.
 */
export type TeamsMembersCandidatesContext = {
  event: H3Event
  team: TeamsResolverTeam
  rules: TeamRoleMappingDto[]
  userIds: Set<number>
}

/**
 * Context of `teams:public:members`: the members listed on one public team page (`kind: 'team'`) or project page
 * (`kind: 'project'`), once per response with the whole batch. `users[i]` is the user behind `members[i]`, as
 * `loadUserRefs` already loaded it (every users column the app maps through `users:dto` with `kind: 'ref'`). Change the
 * members in place (set `avatar` to `null` to hide a photo); never query here. The page is sorted afterwards.
 */
export type TeamsPublicMembersContext = {
  event: H3Event
} & (
  | { kind: 'team', members: PublicTeamMemberDto[], users: UserRef[] }
  | { kind: 'project', members: PublicProjectMemberDto[], users: UserRef[] }
)

/** A project member's role: a project lead, or a member. */
export type ProjectMemberRole = 'lead' | 'member'

/** A project as staff see it (`/api/admin/projects`). */
export type ProjectDto = TeamOwner & {
  id: string
  name: Translated
  description: Translated | null
  /** The project page's body: Markdown with MDC components, per language; `null` without one. */
  content: Translated | null
  /** The URL name of the public page; `null` without one. */
  slug: string | null
  /** Listed on the public pages (when it has a slug). */
  public: boolean
  /** The URL of the uploaded image (`/api/projects/images/<id>/<file>`), or `null`. */
  image: string | null
  contactEmail: string | null
  /** A form id or slug of `@frigear-nu/forms`, or `null`. */
  formRef: string | null
  startsAt: string | null
  endsAt: string | null
  sort: number
}

/** An image uploaded into a project's page body (`POST /api/admin/projects/:id/content-images`). */
export type ProjectContentImageDto = {
  /** The stored file name (`content-<random>.<ext>`). */
  file: string
  /** The public URL the page shows it from (`GET /api/projects/images/:projectId/:file`). */
  url: string
}

/** The staff view of a project: the owner's label, the counts and the audit dates. */
export type AdminProjectDto = ProjectDto & {
  /** The owner's label from `teams:owner:resolve`, `null` for the platform or an owner nobody answers for. */
  ownerLabel: Translated | null
  /** Leads and members of the project itself. */
  memberCount: number
  /** Teams working on the project. */
  teamCount: number
  createdAt: string
  updatedAt: string
}

/** A lead or member of a project (`/api/admin/projects/:id/members`). */
export type ProjectMemberDto = {
  /** `prm_...`. */
  id: string
  projectId: string
  userId: number
  name: string | null
  avatar: string | null
  /** Only with `teams:pii`; otherwise left out. */
  email?: string | null
  role: ProjectMemberRole
  addedAt: string
  /** Listed on the project's public page. */
  showPublicly: boolean
  /** Who last set `showPublicly` (the member, or staff), and when; `null` while nobody has. */
  showPubliclySetBy: TeamVisibilitySetter | null
  showPubliclySetAt: string | null
}

/** The project of a link, as staff see it. */
export type ProjectRefDto = {
  id: string
  name: Translated
  slug: string | null
  public: boolean
  startsAt: string | null
  endsAt: string | null
}

/** The team of a link, as staff see it. */
export type ProjectTeamRefDto = {
  id: string
  name: Translated
  kind: string
  slug: string | null
  public: boolean
  /** The public section path of the team's kind. */
  section: string
}

/** A team working on a project (`/api/admin/projects/:id/teams`, `/api/admin/teams/:id/projects`). */
export type ProjectTeamDto = {
  /** `ptm_...`. */
  id: string
  projectId: string
  teamId: string
  /** What the team does on the project. */
  note: Translated | null
  sort: number
  project: ProjectRefDto
  team: ProjectTeamRefDto
  createdAt: string
  updatedAt: string
}

/** A project on the public list (`GET /api/projects/public`): an allowlist, no ids, no owner. */
export type PublicProjectSummaryDto = {
  slug: string
  name: Translated
  description: Translated | null
  image: string | null
  startsAt: string | null
  endsAt: string | null
}

/** A lead or member shown on a public project page: only those who turned `showPublicly` on. */
export type PublicProjectMemberDto = {
  name: string | null
  avatar: string | null
  role: ProjectMemberRole
}

/** A public team working on a public project. */
export type PublicProjectTeamDto = {
  slug: string
  /** The section path of the team: build its link from it. */
  section: string
  kindLabel: Translated
  name: Translated
  image: string | null
  /** What the team does on the project. */
  note: Translated | null
}

/** One public project (`GET /api/projects/public/:slug`). */
export type PublicProjectDto = PublicProjectSummaryDto & {
  /** The page body: Markdown with MDC components, per language; `null` without one. `description` stays the summary. */
  content: Translated | null
  contactEmail: string | null
  /** Only when `@frigear-nu/forms` is installed and the linked form is published. */
  form: PublicTeamFormDto | null
  /** Leads first, then members, then by name. */
  members: PublicProjectMemberDto[]
  /** The public teams working on it. Teams that are not public are never listed. */
  teams: PublicProjectTeamDto[]
}
