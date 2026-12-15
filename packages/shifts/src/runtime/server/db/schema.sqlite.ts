import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core'

// Texts that can be shown in several languages are stored as json: either a plain string, or a
// `{ da: '...', en: '...' }` map (see `Translated` in types.ts).
// (declared here, not imported: this file is merged into the generated schema as plain text)
type Translated = string | Record<string, string>
// The guards of a schedule, see `ShiftGuards` in types.ts.
type ShiftGuards = { maxShiftsPerDay?: number | null, minRestHours?: number | null }
// Where a shift takes place, see `ShiftLocation` in types.ts.
type ShiftLocation = { name?: Translated, featureId?: string }
// How people check in on a schedule's shifts, see `ShiftCheckInSettings` in types.ts.
type ShiftCheckInSettings = { modes?: string[], location?: unknown, teams?: Record<string, unknown> }

// Operation, team and user ids carry no foreign key here: those tables belong to other modules. Shifts' own rows refer to
// each other by id and are removed by shifts itself.

/** A schedule of an operation: its shifts, the roles they need, how shifts change hands and the guards. */
export const shiftSchedules = sqliteTable('shift_schedules', {
  /** `shs_` + random id. */
  id: text().primaryKey(),
  operationId: text().notNull(),
  name: text({ mode: 'json' }).$type<Translated>().notNull(),
  /** `draft` (staff only) or `published` (volunteers see their shifts). */
  status: text().notNull().default('draft'),
  /** `all`: volunteers work every shift they hold, nothing they do lowers their count (trades only). `flexible`. */
  coverage: text().notNull().default('flexible'),
  /** How shifts change hands: `trade` (shift for shift), `release` (give away or take over) or `both`. */
  handover: text().notNull().default('both'),
  /** `peer`: a swap completes when the owner accepts an offer. `lead`: a lead of the team or staff approves it too. */
  approval: text().notNull().default('peer'),
  /** Fewer people than this on a shift shows it as short-staffed. */
  minPerShift: integer(),
  /** The capacity of a shift that sets none; `null` is unlimited. */
  maxPerShift: integer(),
  guards: text({ mode: 'json' }).$type<ShiftGuards>(),
  /** How people check in: the modes, the place of `location` mode and per-team overrides (`ShiftCheckInSettings`). `null` is the lead's scanner only. */
  checkIn: text({ mode: 'json' }).$type<ShiftCheckInSettings>(),
  /** Mark assignments still `assigned` without a check-in `autoNoShowMinutes` after the start as `no_show` (the `shifts:close-shifts` task). */
  autoNoShow: integer({ mode: 'boolean' }).notNull().default(false),
  autoNoShowMinutes: integer().notNull().default(30),
  publishedAt: integer({ mode: 'timestamp' }),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  index('shift_schedule_operation_idx').on(t.operationId),
])

/** A role a schedule staffs on one team, with the lowest team role that may hold it (`lead` for a lead shift). */
export const shiftRoles = sqliteTable('shift_roles', {
  /** `shr_` + random id. */
  id: text().primaryKey(),
  scheduleId: text().notNull(),
  teamId: text().notNull(),
  /** The lowest role of the team kind's ladder that may hold it; `null` is anybody on the team. */
  teamRole: text(),
  name: text({ mode: 'json' }).$type<Translated>().notNull(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
}, t => [
  index('shift_role_schedule_idx').on(t.scheduleId),
])

/** One shift: a team, a time and how many people it needs. */
export const shifts = sqliteTable('shifts', {
  /** `shf_` + random id. */
  id: text().primaryKey(),
  scheduleId: text().notNull(),
  teamId: text().notNull(),
  /** The role a new assignment holds unless staff pick another; `null` is anybody on the team. */
  shiftRoleId: text(),
  startsAt: integer({ mode: 'timestamp' }).notNull(),
  endsAt: integer({ mode: 'timestamp' }).notNull(),
  location: text({ mode: 'json' }).$type<ShiftLocation>(),
  /** How many people the shift takes; `null` is the schedule's `maxPerShift`. */
  capacity: integer(),
  notes: text({ mode: 'json' }).$type<Translated>(),
  /** When the `shifts:close-shifts` task handled the shift's end (earned perks); `null` until then. */
  closedAt: integer({ mode: 'timestamp' }),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  index('shift_end_closed_idx').on(t.endsAt, t.closedAt),
  index('shift_schedule_start_idx').on(t.scheduleId, t.startsAt),
  index('shift_team_start_idx').on(t.teamId, t.startsAt),
])

/** A person on a shift. One active (not cancelled) assignment per person and shift, enforced in code. */
export const shiftAssignments = sqliteTable('shift_assignments', {
  /** `sha_` + random id. */
  id: text().primaryKey(),
  shiftId: text().notNull(),
  userId: integer().notNull(),
  shiftRoleId: text(),
  /** `assigned`, `attended`, `no_show` or `cancelled`. */
  status: text().notNull().default('assigned'),
  /** The code of the QR pass: 64 hex characters, unguessable. A new one is issued when the assignment changes hands. */
  checkInCode: text().notNull(),
  checkedInAt: integer({ mode: 'timestamp' }),
  checkedInBy: integer(),
  /** How the person checked in: `lead`, `station`, `location` or `daily`; `null` before a check-in. */
  checkInMethod: text(),
  assignedBy: integer(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  uniqueIndex('shift_assignment_code_unique').on(t.checkInCode),
  index('shift_assignment_shift_idx').on(t.shiftId),
  index('shift_assignment_user_idx').on(t.userId),
])

// A swap can change the holder of an existing assignment. Scope its private note to the holder it describes.
export const shiftAssignmentNotes = sqliteTable('shift_assignment_notes', {
  assignmentId: text().notNull().references(() => shiftAssignments.id, { onDelete: 'cascade' }),
  userId: integer().notNull(),
  note: text().notNull(),
}, t => [
  uniqueIndex('shift_assignment_note_holder_unique').on(t.assignmentId, t.userId),
])

/** A swap a person opened on one of their assignments. */
export const shiftSwaps = sqliteTable('shift_swaps', {
  /** `shw_` + random id. */
  id: text().primaryKey(),
  assignmentId: text().notNull(),
  /** The person who opened it: the assignment's holder then. */
  userId: integer().notNull(),
  /** `trade` (shift for shift: every offer gives one back) or `release` (given away, taken over). */
  kind: text().notNull().default('release'),
  /** A trade aimed at one assignment: only its holder may offer, giving that shift. `null` is open to anybody. */
  wantedAssignmentId: text(),
  /** `open`, `offered`, `accepted`, `pending_approval`, `completed`, `rejected` or `cancelled`. */
  status: text().notNull().default('open'),
  openedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  decidedAt: integer({ mode: 'timestamp' }),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  index('shift_swap_assignment_idx').on(t.assignmentId),
  index('shift_swap_status_idx').on(t.status),
])

/** An offer on a swap: one of the offerer's shifts in return (a trade), or none (taking a released shift over). */
export const shiftSwapOffers = sqliteTable('shift_swap_offers', {
  /** `sho_` + random id. */
  id: text().primaryKey(),
  swapId: text().notNull(),
  userId: integer().notNull(),
  /** The offerer's assignment the owner gets in return (a trade); `null` takes a released shift over. */
  offeredAssignmentId: text(),
  /** `offered`, `accepted`, `rejected`, `withdrawn` or `superseded`. */
  status: text().notNull().default('offered'),
  decidedAt: integer({ mode: 'timestamp' }),
  /** The lead or staff user who approved the swap (`approval: 'lead'`). */
  approvedBy: integer(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  index('shift_swap_offer_swap_idx').on(t.swapId),
  index('shift_swap_offer_user_idx').on(t.userId),
])

/** A reminder claimed (and sent) for an assignment at one offset: the unique key keeps it to one per offset. */
export const shiftReminders = sqliteTable('shift_reminders', {
  /** `srm_` + random id. */
  id: text().primaryKey(),
  assignmentId: text().notNull(),
  /** How many minutes before the shift starts this reminder was for. */
  offsetMinutes: integer().notNull(),
  userId: integer().notNull(),
  /** When it was claimed: a row stays when sending failed, so a broken address is not retried every run. */
  sentAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
}, t => [
  uniqueIndex('shift_reminder_unique').on(t.assignmentId, t.offsetMinutes),
])

/** The secret of a person's calendar feed (iCal): only its hash is stored, the URL carrying it is shown once. */
export const shiftFeedTokens = sqliteTable('shift_feed_tokens', {
  /** `sft_` + random id. */
  id: text().primaryKey(),
  userId: integer().notNull(),
  tokenHash: text().notNull(),
  /** The first characters of the token, to recognise it. */
  prefix: text().notNull(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  lastUsedAt: integer({ mode: 'timestamp' }),
  revokedAt: integer({ mode: 'timestamp' }),
}, t => [
  uniqueIndex('shift_feed_token_hash_unique').on(t.tokenHash),
  index('shift_feed_token_user_idx').on(t.userId),
])

/** A message to the people of an operation's teams or one shift, by email and optionally SMS. */
export const shiftBroadcasts = sqliteTable('shift_broadcasts', {
  /** `shb_` + random id. */
  id: text().primaryKey(),
  operationId: text().notNull(),
  teamId: text(),
  shiftId: text(),
  /** The lowest team role that got it (on each team kind's ladder); `null` is every member. */
  teamRole: text(),
  /** `['email']`, `['sms']` or both. */
  channels: text({ mode: 'json' }).$type<string[]>().notNull(),
  subject: text({ mode: 'json' }).$type<Translated>().notNull(),
  message: text({ mode: 'json' }).$type<Translated>().notNull(),
  recipientCount: integer().notNull(),
  sentBy: integer().notNull(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
}, t => [
  index('shift_broadcast_operation_idx').on(t.operationId, t.createdAt),
])

/** A perk of an operation (a meal, two beers): every attended assignment of a team it applies to earns it. */
export const shiftPerks = sqliteTable('shift_perks', {
  /** `spk_` + random id. */
  id: text().primaryKey(),
  operationId: text().notNull(),
  /** The team it is for; `null` is every team of the operation. */
  teamId: text(),
  name: text({ mode: 'json' }).$type<Translated>().notNull(),
  /** Free text the vouchers app spends it as (`beer`, `meal`). Always set by the API; the default only lets the column be added. */
  voucherType: text().notNull().default(''),
  /** How many of it one attended shift earns (at least 1). */
  quantity: integer().notNull().default(1),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  index('shift_perk_operation_idx').on(t.operationId),
])

/**
 * A perk earned on one attended assignment: earned once per perk and assignment (the unique key), at the shift's end or
 * when a lead marks an ended shift attended. The vouchers app claims it; flipping the assignment to `no_show` revokes it
 * while it is unclaimed.
 */
export const shiftEarnedPerks = sqliteTable('shift_earned_perks', {
  /** `spg_` + random id. */
  id: text().primaryKey(),
  perkId: text().notNull(),
  assignmentId: text().notNull(),
  /** The person who attended (the assignment's holder when it was earned). */
  userId: integer().notNull(),
  /** Copied from the perk when earned. */
  voucherType: text().notNull(),
  quantity: integer().notNull(),
  earnedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  claimedAt: integer({ mode: 'timestamp' }),
  /** The client that claimed it (such as `vouchers`). */
  claimClient: text(),
  revokedAt: integer({ mode: 'timestamp' }),
}, t => [
  uniqueIndex('shift_earned_perk_unique').on(t.perkId, t.assignmentId),
  index('shift_earned_perk_user_idx').on(t.userId, t.claimedAt),
  index('shift_earned_perk_assignment_idx').on(t.assignmentId),
])

/** A check-in station of a team on a schedule: a screen showing a rotating QR code volunteers scan. */
export const shiftStations = sqliteTable('shift_stations', {
  /** `sst_` + random id. */
  id: text().primaryKey(),
  scheduleId: text().notNull(),
  teamId: text().notNull(),
  name: text({ mode: 'json' }).$type<Translated>().notNull(),
  /** A feature of the operation's venue layout (an `operations.station`), or `null`. */
  featureId: text(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  index('shift_station_schedule_idx').on(t.scheduleId),
])

/** An exception claimed for the leads' digest: the unique key sends each one once. */
export const shiftDigestItems = sqliteTable('shift_digest_items', {
  /** `sdi_` + random id. */
  id: text().primaryKey(),
  /** `no_show`, `not_checked_in` or `claimed_no_show`. */
  kind: text().notNull(),
  assignmentId: text().notNull(),
  teamId: text().notNull(),
  sentAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
}, t => [
  uniqueIndex('shift_digest_item_unique').on(t.kind, t.assignmentId),
])
