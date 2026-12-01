import { z } from 'zod'
import { pageQuery } from '@frigear-nu/module-kit/server'
import { TEAM_KEY_PATTERN, teamLadderIssues } from '../../utils/ladders'
import { PROJECT_CONTENT_IMAGE_FILE_PATTERN, TEAM_IMAGE_FILE_PATTERN, TEAM_SLUG_PATTERN, isReservedTeamSlug } from '../../utils/slug'

// One text for every language, or a locale -> text map. Empty entries are dropped and a map needs at least one text.
export const teamsTranslated = z.union([
  z.string().trim().min(1).max(500),
  z.record(z.string(), z.string().max(500))
    .transform(value => Object.fromEntries(Object.entries(value).filter(([, text]) => text.trim())))
    .refine(value => Object.keys(value).length > 0, 'Add a text in at least one language.'),
])

/** The longest project page body, per language. */
export const TEAMS_CONTENT_MAX_LENGTH = 100_000

// The project page body: Markdown in one text or per language. Empty texts are dropped; nothing left clears it (`null`).
export const teamsContent = z.union([
  z.string().max(TEAMS_CONTENT_MAX_LENGTH),
  z.record(z.string(), z.string().max(TEAMS_CONTENT_MAX_LENGTH)),
]).transform((value) => {
  if (typeof value === 'string') return value.trim() ? value : null
  const filled = Object.fromEntries(Object.entries(value).filter(([, text]) => text.trim()))
  return Object.keys(filled).length ? filled : null
})

/** A role key, a team kind or an owner type: lower case, as stored. */
export const teamsKey = z.string().trim().min(1).max(64).regex(TEAM_KEY_PATTERN, 'Use lower case letters, digits, - and _.')

const ownerFields = {
  ownerType: teamsKey,
  /** `null` (or left out) for the platform; required for any other owner type. */
  ownerId: z.string().trim().min(1).max(128).nullish(),
}

// A strict instant: an ISO datetime with an offset. Offset-free strings would be read in the server's time zone.
const teamsDate = z.iso.datetime({ offset: true }).transform(value => new Date(value))

/** The URL name of a team's public page. `me`, `public` and `images` are static segments of `/api/teams/...`. */
export const teamSlug = z.string().trim().min(1).max(128)
  .regex(TEAM_SLUG_PATTERN, 'Use lowercase letters, numbers and dashes.')
  .refine(slug => !isReservedTeamSlug(slug), 'This URL name is reserved.')

const teamFields = z.object({
  ...ownerFields,
  kind: teamsKey,
  name: teamsTranslated,
  description: teamsTranslated.nullish(),
  parentId: z.string().trim().min(1).max(64).nullish(),
  capacity: z.number().int().min(0).max(100_000).nullish(),
  sort: z.number().int().min(-100_000).max(100_000).optional(),
  slug: teamSlug.nullish(),
  public: z.boolean().optional(),
  contactEmail: z.email().max(320).nullish(),
  // A form id or slug of `@frigear-nu/forms`; only shown on the public page while that form is published.
  formRef: z.string().trim().min(1).max(128).nullish(),
  startsAt: teamsDate.nullish(),
  endsAt: teamsDate.nullish(),
})

const teamEndsAfterStart = (value: { startsAt?: Date | null, endsAt?: Date | null }) =>
  !value.startsAt || !value.endsAt || value.endsAt >= value.startsAt
const endsAfterStartIssue = { message: 'The end cannot be before the start.', path: ['endsAt'] }

/** The body of `POST /api/admin/teams`. The owner and kind are fixed once created. */
export const teamInput = teamFields.refine(teamEndsAfterStart, endsAfterStartIssue)

/** The body of `PATCH /api/admin/teams/:id`: everything but the owner and the kind. */
export const teamPatchSchema = teamFields.omit({ ownerType: true, ownerId: true, kind: true }).partial()
  .refine(teamEndsAfterStart, endsAfterStartIssue)

/** The body of `POST /api/admin/teams/:id/members`. */
export const teamMemberInput = z.object({
  userId: z.number().int().positive(),
  role: teamsKey,
  status: z.string().trim().min(1).max(64).nullish(),
})

/** The body of `PATCH /api/admin/teams/:id/members/:userId`: the role, status and public visibility (recorded as set by staff). */
export const teamMemberPatchSchema = teamMemberInput.pick({ role: true, status: true }).extend({ showPublicly: z.boolean() }).partial()

/** The body of `PUT /api/teams/me/:teamId/visibility`: the caller's own visibility on the team's public page. */
export const teamVisibilityInput = z.object({ showPublicly: z.boolean() })

/** The router params of `/api/teams/me/:teamId/...`. */
export const teamMeParams = z.object({ teamId: z.string().trim().min(1).max(64) })

/** A project member's role: `lead` (a project lead) or `member`. */
export const projectMemberRole = z.enum(['lead', 'member'])

const projectFields = z.object({
  ...ownerFields,
  name: teamsTranslated,
  description: teamsTranslated.nullish(),
  content: teamsContent.nullish(),
  sort: z.number().int().min(-100_000).max(100_000).optional(),
  slug: teamSlug.nullish(),
  public: z.boolean().optional(),
  contactEmail: z.email().max(320).nullish(),
  // A form id or slug of `@frigear-nu/forms`; only shown on the public page while that form is published.
  formRef: z.string().trim().min(1).max(128).nullish(),
  startsAt: teamsDate.nullish(),
  endsAt: teamsDate.nullish(),
})

/** The body of `POST /api/admin/projects`. The owner is fixed once created. */
export const projectInput = projectFields.refine(teamEndsAfterStart, endsAfterStartIssue)

/** The body of `PATCH /api/admin/projects/:id`: everything but the owner. */
export const projectPatchSchema = projectFields.omit({ ownerType: true, ownerId: true }).partial()
  .refine(teamEndsAfterStart, endsAfterStartIssue)

/** The status filter of the staff project list, by the dates: not started yet, running (or undated), or over. */
export const PROJECT_STATUSES = ['upcoming', 'active', 'ended'] as const

/** The query of `GET /api/admin/projects`. */
export const projectListQuery = pageQuery({
  sort: ['sort', 'createdAt', 'startsAt'],
  defaultSort: 'sort',
  defaultOrder: 'asc',
  filters: {
    ownerType: teamsKey.optional(),
    ownerId: z.string().trim().min(1).max(128).optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
  },
})

/** The body of `POST /api/admin/projects/:id/members`. */
export const projectMemberInput = z.object({
  userId: z.number().int().positive(),
  role: projectMemberRole,
})

/** The body of `PATCH /api/admin/projects/:id/members/:memberId`: the role and the public visibility (recorded as set by staff). */
export const projectMemberPatchSchema = z.object({ role: projectMemberRole, showPublicly: z.boolean() }).partial()

/** The router params of `/api/admin/projects/:id/members/:memberId`. */
export const projectMemberParams = z.object({
  id: z.string().trim().min(1).max(64),
  memberId: z.string().trim().min(1).max(64),
})

/** The body of `POST /api/admin/projects/:id/teams`: the team that works on the project, and what it does there. */
export const projectTeamInput = z.object({
  teamId: z.string().trim().min(1).max(64),
  note: teamsTranslated.nullish(),
  sort: z.number().int().min(-100_000).max(100_000).optional(),
})

/** The body of `PATCH /api/admin/projects/:id/teams/:linkId`: the note and the order. */
export const projectTeamPatchSchema = projectTeamInput.omit({ teamId: true }).partial()

/** The router params of `/api/admin/projects/:id/teams/:linkId`. */
export const projectTeamParams = z.object({
  id: z.string().trim().min(1).max(64),
  linkId: z.string().trim().min(1).max(64),
})

/** The router params of `GET /api/projects/images/:projectId/:file`. */
export const projectImageParams = z.object({
  projectId: z.string().regex(/^prj_[0-9a-z]{1,64}$/i),
  file: z.union([z.string().regex(TEAM_IMAGE_FILE_PATTERN), z.string().regex(PROJECT_CONTENT_IMAGE_FILE_PATTERN)]),
})

/** The query of `GET /api/teams/public`: `section` keeps the teams of one public section. */
export const teamPublicListQuery = z.object({ section: z.string().regex(TEAM_SLUG_PATTERN).max(64).optional() })

/** The router params of `GET /api/teams/public/:slug` and `GET /api/projects/public/:slug`: anything else than a slug is a 404, never a 400. */
export const teamPublicParams = z.object({ slug: z.string().regex(TEAM_SLUG_PATTERN).max(128) })

/**
 * What a rule matches: exactly one of `role` (a global role, optionally leaving out the holders of the `except` roles)
 * or `plan` (a subscription plan key). Unknown keys fail.
 */
export const teamRoleMatchSchema = z.union([
  z.strictObject({
    role: z.string().trim().min(1).max(64),
    except: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
  }).refine(match => !match.except?.includes(match.role), { path: ['except'], message: 'A rule cannot leave out its own role.' }),
  z.strictObject({ plan: z.string().trim().min(1).max(128) }),
])

/** The body of `POST /api/admin/teams/mappings`. */
export const teamMappingInput = z.object({
  ...ownerFields,
  teamId: z.string().trim().min(1).max(64).nullish(),
  match: teamRoleMatchSchema,
  teamRole: teamsKey,
  priority: z.number().int().min(-1000).max(1000).optional(),
})

/** The body of `PATCH /api/admin/teams/mappings/:id`: the owner is fixed; the rest may change. */
export const teamMappingPatchSchema = teamMappingInput.pick({ teamId: true, match: true, teamRole: true, priority: true }).partial()

/** The query of `GET /api/admin/teams/mappings`. */
export const teamMappingQuery = z.object({
  ownerType: teamsKey.optional(),
  ownerId: z.string().trim().min(1).max(128).optional(),
  teamId: z.string().trim().min(1).max(64).optional(),
})

/** The body of `PUT /api/admin/teams/ladders/:kind`: every role, lowest first, and the lowest lead role. */
export const teamLadderInput = z.object({
  roles: z.array(z.object({ key: teamsKey, label: teamsTranslated })).min(1).max(30),
  leadFrom: teamsKey.nullish(),
}).superRefine((value, ctx) => {
  for (const message of teamLadderIssues(value)) ctx.addIssue({ code: 'custom', message, path: ['roles'] })
})

/** The router params of the ladder routes. */
export const teamLadderParams = z.object({ kind: teamsKey })

/** The router params of the member routes. */
export const teamMemberParams = z.object({
  id: z.string().trim().min(1),
  userId: z.coerce.number().int().positive(),
})

/** The query of `GET /api/teams/:id/members`. */
export const teamMembersQuery = z.object({ include: z.enum(['mapped']).optional() })

/** The query of the staff user lookup. */
export const teamUserLookupQuery = z.object({ q: z.string().trim().min(1).max(200) })

/** The query of the owner picker (`GET /api/admin/teams/owners`): owners of `type` by name (`q`), or one owner (`id`). */
export const teamOwnerOptionsQuery = z.object({
  type: teamsKey,
  q: z.string().trim().max(200).optional(),
  id: z.string().trim().min(1).max(128).optional(),
})

/** The query of `GET /api/admin/teams`. */
export const teamListQuery = pageQuery({
  sort: ['sort', 'createdAt', 'kind'],
  defaultSort: 'sort',
  defaultOrder: 'asc',
  filters: {
    ownerType: teamsKey.optional(),
    ownerId: z.string().trim().min(1).max(128).optional(),
    kind: teamsKey.optional(),
  },
})
