// Typed path builders of the teams HTTP API. App code, tests and docs use these instead of string literals, so a changed
// URL is changed in one place. Every id is URL-encoded.

const enc = encodeURIComponent

/** Self-service routes, under `/api/teams`. */
const BASE = '/api/teams'
/** Staff routes, under `/api/admin/teams`. */
const ADMIN_BASE = '/api/admin/teams'
/** The public project routes, under `/api/projects`. */
const PROJECTS_BASE = '/api/projects'
/** Staff project routes, under `/api/admin/projects`. */
const ADMIN_PROJECTS_BASE = '/api/admin/projects'

export const teamsApi = {
  me: {
    /** `GET` the caller's team roles on every owner, explicit and mapped (`source`). */
    teams: `${BASE}/me`,
    /** `PUT` `{ showPublicly }`: whether the caller is listed on the team's public page (explicit members only). */
    visibility: (teamId: string) => `${BASE}/me/${enc(teamId)}/visibility`,
  },
  /** `GET` the public teams (public, with a slug), anonymously; `?section=` keeps one public section. */
  publicTeams: `${BASE}/public`,
  /** `GET` one public team by slug, with its published form and the members who chose to be listed. */
  publicTeam: (slug: string) => `${BASE}/public/${enc(slug)}`,
  /** `GET` an uploaded team image (public). */
  image: (teamId: string, file: string) => `${BASE}/images/${enc(teamId)}/${enc(file)}`,
  /** `GET` the public projects (public, with a slug), anonymously. */
  publicProjects: `${PROJECTS_BASE}/public`,
  /** `GET` one public project by slug, with its public teams and the leads and members who chose to be listed. */
  publicProject: (slug: string) => `${PROJECTS_BASE}/public/${enc(slug)}`,
  /** `GET` an uploaded project image (public). */
  projectImage: (projectId: string, file: string) => `${PROJECTS_BASE}/images/${enc(projectId)}/${enc(file)}`,
  /** `GET` one team the caller belongs to (or manages). */
  team: (id: string) => `${BASE}/${enc(id)}`,
  /** `GET` a team's members: names, emails only with `teams:pii`; `?include=mapped` adds the mapped members. */
  members: (id: string) => `${BASE}/${enc(id)}/members`,
  admin: {
    /** `GET` (paginated, `?ownerType&ownerId&kind&q`) / `POST` teams. */
    teams: ADMIN_BASE,
    /** `GET` / `PATCH` / `DELETE` one team. */
    team: (id: string) => `${ADMIN_BASE}/${enc(id)}`,
    /** `PUT` (multipart `file`) / `DELETE` the team's image (`teams.imageUpload`). */
    image: (id: string) => `${ADMIN_BASE}/${enc(id)}/image`,
    /** `POST` `{ userId, role, status? }` to add a member. */
    members: (id: string) => `${ADMIN_BASE}/${enc(id)}/members`,
    /** `PATCH` `{ role?, status?, showPublicly? }` / `DELETE` one member, by user id. */
    member: (id: string, userId: number | string) => `${ADMIN_BASE}/${enc(id)}/members/${enc(String(userId))}`,
    /** `GET` the projects a team works on (read-only: the links are managed on the project). */
    teamProjects: (id: string) => `${ADMIN_BASE}/${enc(id)}/projects`,
    /** `GET` (paginated, `?ownerType&ownerId&status&q`) / `POST` projects. */
    projects: ADMIN_PROJECTS_BASE,
    /** `GET` / `PATCH` / `DELETE` one project. */
    project: (id: string) => `${ADMIN_PROJECTS_BASE}/${enc(id)}`,
    /** `PUT` (multipart `file`) / `DELETE` the project's image (`teams.imageUpload`). */
    projectImage: (id: string) => `${ADMIN_PROJECTS_BASE}/${enc(id)}/image`,
    /** `POST` (multipart `file`) an image for the project's page body; answers its public URL (`teams.imageUpload`). */
    projectContentImages: (id: string) => `${ADMIN_PROJECTS_BASE}/${enc(id)}/content-images`,
    /** `GET` the project's leads and members / `POST` `{ userId, role }` to add one. */
    projectMembers: (id: string) => `${ADMIN_PROJECTS_BASE}/${enc(id)}/members`,
    /** `PATCH` `{ role?, showPublicly? }` / `DELETE` one lead or member, by its id (`prm_...`). */
    projectMember: (id: string, memberId: string) => `${ADMIN_PROJECTS_BASE}/${enc(id)}/members/${enc(memberId)}`,
    /** `GET` the teams working on the project / `POST` `{ teamId, note?, sort? }` to link one. */
    projectTeams: (id: string) => `${ADMIN_PROJECTS_BASE}/${enc(id)}/teams`,
    /** `PATCH` `{ note?, sort? }` / `DELETE` one team on the project, by the link's id (`ptm_...`). */
    projectTeam: (id: string, linkId: string) => `${ADMIN_PROJECTS_BASE}/${enc(id)}/teams/${enc(linkId)}`,
    /** `GET` (`?ownerType&ownerId&teamId`) / `POST` role mapping rules. */
    mappings: `${ADMIN_BASE}/mappings`,
    /** `PATCH` / `DELETE` one mapping rule. */
    mapping: (id: string) => `${ADMIN_BASE}/mappings/${enc(id)}`,
    /** `GET` every ladder (stored and default). */
    ladders: `${ADMIN_BASE}/ladders`,
    /** `GET` / `PUT` `{ roles, leadFrom }` the ladder of a team kind. */
    ladder: (kind: string) => `${ADMIN_BASE}/ladders/${enc(kind)}`,
    /** `GET` `?q=` users by name or email, to add as members (emails only with `teams:pii`). */
    users: `${ADMIN_BASE}/users`,
    /** `GET` `?type=&q=` owners of a type by name, or `?type=&id=` one owner's label (the owner picker). */
    owners: `${ADMIN_BASE}/owners`,
  },
} as const
