import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core'

// Texts that can be shown in several languages are stored as json: either a plain string, or a
// `{ da: '...', en: '...' }` map (see `Translated` in types.ts).
// (declared here, not imported: this file is merged into the generated schema as plain text)
type Translated = string | Record<string, string>
// One role of a ladder, see `TeamLadderRole` in types.ts.
type TeamLadderRole = { key: string, label: Translated }
// What a mapping rule matches, see `TeamRoleMatch` in types.ts.
type TeamRoleMatch = { role: string, except?: string[] } | { plan: string }

// User ids are plain integers with no foreign key: the users table belongs to another module (as in events and
// authorization). Whoever deletes a user removes their memberships.

export const teams = sqliteTable('teams', {
  /** `tem_` + random id. */
  id: text().primaryKey(),
  /** `operation`, `platform`, ... (`OwnerType` of this module). Never null. */
  ownerType: text().notNull(),
  /** The owner's id as text; `null` for the platform. */
  ownerId: text(),
  /** A team this one belongs under (same owner). No foreign key: deleting a parent clears it in code. */
  parentId: text(),
  /** The team kind, whose ladder holds the members' roles (`default`, or a kind the app defines). */
  kind: text().notNull(),
  name: text({ mode: 'json' }).$type<Translated>().notNull(),
  /** `name` in every language, folded for search (`searchText` of `@frigear-nu/module-kit/server`). */
  searchText: text().notNull().default(''),
  description: text({ mode: 'json' }).$type<Translated>(),
  /** How many people the team needs; informational. */
  capacity: integer(),
  /** Lower first within an owner. */
  sort: integer().notNull().default(0),
  /** The URL name of the public page (`/teams/<slug>`): unique, `null` until staff give one. */
  slug: text(),
  /** Listed on the public pages (with a slug). Off by default. */
  public: integer({ mode: 'boolean' }).notNull().default(false),
  /** The file name of the uploaded image (`teams.imageUpload`), stored in NuxtHub Blob under `teams/<id>/`. */
  image: text(),
  /** Shown on the public page as a "Contact" link. */
  contactEmail: text(),
  /** A form of `@frigear-nu/forms` people apply with: its id (a slug is read too). No foreign key: forms is optional. */
  formRef: text(),
  /** When the team starts and ends; informational, shown on the public page when set. */
  startsAt: integer({ mode: 'timestamp' }),
  endsAt: integer({ mode: 'timestamp' }),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  index('team_owner_idx').on(t.ownerType, t.ownerId),
  uniqueIndex('team_slug_unique').on(t.slug),
])

/** Explicit memberships. Mapped memberships come from `team_role_mappings` at read time and are never stored. */
export const teamMembers = sqliteTable('team_members', {
  /** `tmm_` + random id. */
  id: text().primaryKey(),
  teamId: text().notNull().references(() => teams.id, { onDelete: 'cascade' }),
  userId: integer().notNull(),
  /** A role key of the team kind's ladder. */
  role: text().notNull(),
  /** Owned by consumers such as crew (`applied`, `approved`, ...); teams never interprets it. */
  status: text(),
  /** The user who added the membership, when it was added by someone. */
  addedBy: integer(),
  /** The member is listed on the team's public page. Off until the member (or staff) turns it on. */
  showPublicly: integer({ mode: 'boolean' }).notNull().default(false),
  /** Who last set `showPublicly`: the member themselves, or staff. `null` while nobody has. */
  showPubliclySetBy: integer(),
  showPubliclySetAt: integer({ mode: 'timestamp' }),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  uniqueIndex('team_member_unique').on(t.teamId, t.userId),
  index('team_member_user_idx').on(t.userId),
])

/** The role ladder of each team kind, lowest first. Seeded from the module option `ladders`; admins may edit it. */
export const teamRoleLadders = sqliteTable('team_role_ladders', {
  kind: text().primaryKey(),
  roles: text({ mode: 'json' }).$type<TeamLadderRole[]>().notNull(),
  /** The lowest role that leads a team of this kind (`teams:lead`); `null`: nobody leads. */
  leadFrom: text(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
})

/** Role mapping rules: users who meet `match` hold `teamRole` on the owner's teams (or one team), resolved at read time. */
export const teamRoleMappings = sqliteTable('team_role_mappings', {
  /** `trm_` + random id. */
  id: text().primaryKey(),
  ownerType: text().notNull(),
  ownerId: text(),
  /** `null`: every team of the owner. */
  teamId: text().references(() => teams.id, { onDelete: 'cascade' }),
  match: text({ mode: 'json' }).$type<TeamRoleMatch>().notNull(),
  teamRole: text().notNull(),
  /** Between rules that both match a user on one team, the higher priority wins (then the higher role). */
  priority: integer().notNull().default(0),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  index('team_mapping_owner_idx').on(t.ownerType, t.ownerId),
])

/**
 * Projects: something several teams work on (a festival build, a film), led by its project leads. A project is not a
 * team: it has its own small member list (`project_members`) and the teams working on it (`project_teams`); the
 * volunteers belong to those teams.
 */
export const projects = sqliteTable('projects', {
  /** `prj_` + random id. */
  id: text().primaryKey(),
  /** `operation`, `platform`, ... (`OwnerType` of this module), as on teams. Never null. */
  ownerType: text().notNull(),
  /** The owner's id as text; `null` for the platform. */
  ownerId: text(),
  name: text({ mode: 'json' }).$type<Translated>().notNull(),
  /** `name` in every language, folded for search (`searchText` of `@frigear-nu/module-kit/server`). */
  searchText: text().notNull().default(''),
  description: text({ mode: 'json' }).$type<Translated>(),
  /** The project page's body: Markdown with MDC components, per language. Rendered with `<MDC>` by the host. */
  content: text({ mode: 'json' }).$type<Translated>(),
  /** The URL name of the public page (`/projects/<slug>`): unique, `null` until staff give one. */
  slug: text(),
  /** Listed on the public pages (with a slug). Off by default. */
  public: integer({ mode: 'boolean' }).notNull().default(false),
  /** The file name of the uploaded image (`teams.imageUpload`), stored in NuxtHub Blob under `teams/<id>/`. */
  image: text(),
  /** Shown on the public page as a "Contact" link. */
  contactEmail: text(),
  /** A form of `@frigear-nu/forms` people apply with: its id (a slug is read too). No foreign key: forms is optional. */
  formRef: text(),
  /** When the project starts and ends; shown on the pages when set, and the admin list's status filter. */
  startsAt: integer({ mode: 'timestamp' }),
  endsAt: integer({ mode: 'timestamp' }),
  /** Lower first. */
  sort: integer().notNull().default(0),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  index('project_owner_idx').on(t.ownerType, t.ownerId),
  uniqueIndex('project_slug_unique').on(t.slug),
])

/** The project's own people: its leads and members. The volunteers belong to the teams working on it. */
export const projectMembers = sqliteTable('project_members', {
  /** `prm_` + random id. */
  id: text().primaryKey(),
  projectId: text().notNull().references(() => projects.id, { onDelete: 'cascade' }),
  userId: integer().notNull(),
  /** `lead` or `member`. */
  role: text().notNull(),
  /** The user who added the membership, when it was added by someone. */
  addedBy: integer(),
  /** The member is listed on the project's public page. Off until the member (or staff) turns it on. */
  showPublicly: integer({ mode: 'boolean' }).notNull().default(false),
  /** Who last set `showPublicly`: the member themselves, or staff. `null` while nobody has. */
  showPubliclySetBy: integer(),
  showPubliclySetAt: integer({ mode: 'timestamp' }),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  uniqueIndex('project_member_unique').on(t.projectId, t.userId),
  index('project_member_user_idx').on(t.userId),
])

/** The teams working on a project: one row per pair, managed on the project. */
export const projectTeams = sqliteTable('project_teams', {
  /** `ptm_` + random id. */
  id: text().primaryKey(),
  projectId: text().notNull().references(() => projects.id, { onDelete: 'cascade' }),
  teamId: text().notNull().references(() => teams.id, { onDelete: 'cascade' }),
  /** What the team does on the project, shown on both public pages. */
  note: text({ mode: 'json' }).$type<Translated>(),
  /** Lower first on the project. */
  sort: integer().notNull().default(0),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  uniqueIndex('project_team_unique').on(t.projectId, t.teamId),
  index('project_team_team_idx').on(t.teamId),
])
