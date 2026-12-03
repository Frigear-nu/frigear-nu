// `@frigear-nu/crew/seed`: the settings and pure helpers of the crew seed (`runtime/server/seed.ts`), for the app's seed
// config and for later seeds (shifts) that read the crew. No database, no Nitro, no faker import.
import { z } from 'zod'
import type { CrewStatus } from '../../types'
import { CREW_STATUSES } from '../utils/status'

/** Seeded crew forms have the slug `demo-crew-<operation key>`. */
export const seedCrewFormSlug = (operationKey: string): string => `demo-crew-${operationKey}`

const counts = z.object({ small: z.number().int().min(0), demo: z.number().int().min(0) })

/** How often each crew status is drawn for an application: approved far more often than the rest. */
export const SEED_CREW_STATUS_WEIGHTS: Readonly<Record<CrewStatus, number>> = {
  approved: 60,
  applied: 15,
  waitlisted: 10,
  rejected: 8,
  withdrawn: 7,
}

/** The settings of the crew seed: `modules.crew` in the app's seed config. */
export const crewSeedSettings = z.object({
  /**
   * The application form of every seeded operation, as a forms definition. It is checked the way crew's settings route
   * checks a form: it must ask for a signed-in user (`access.auth: 'user'`) and store its submissions. Unset: the
   * neutral sample form of `@frigear-nu/forms` with `access.auth: 'user'`. Each operation gets its own copy, since an
   * operation recruits with one form of its own.
   */
  form: z.unknown().optional(),
  /** The crew status mix of applications (an ended operation draws no `applied` or `waitlisted`). */
  statuses: z.partialRecord(z.enum(CREW_STATUSES), z.number().min(0)).default({ ...SEED_CREW_STATUS_WEIGHTS }),
  /** The share of waitlisted people waitlisted by staff (`manual`) rather than because the crew was full (`capacity`). */
  manualWaitlistShare: z.number().min(0).max(1).default(0.3),
  /** Invite links per operation that has not ended (an active, a revoked and an expired one, in turn). */
  invites: counts.default({ small: 1, demo: 3 }),
})

export type CrewSeedSettings = z.output<typeof crewSeedSettings>

/** A seeded crew membership, as the crew seed records it for later seeds (`ctx.services.crew.members()`). */
export type SeedCrewMember = {
  /** The `team_members` row id. */
  id: string
  teamId: string
  userId: number
  /** The role the row holds (an approved person's role grants; anybody else holds the ladder's lowest, without a grant). */
  role: string
  crewStatus: CrewStatus
  /** The operation's item key (`modules.operations.items[].key`). */
  operationKey: string
  operationId: string
}

/** A seeded crew form and settings of one operation. */
export type SeedCrewOperation = {
  operationKey: string
  operationId: string
  formId: string
  formSlug: string
  /** Where applications land: the operation's first team; `null` when it has no team. */
  defaultTeamId: string | null
}

/** What the crew seed offers other seeds, as `ctx.services.crew`. */
export interface CrewSeedServices {
  /** The seeded crew memberships, in planning order, optionally of one operation (item key) or status. */
  members: (filter?: { operationKey?: string, status?: CrewStatus }) => SeedCrewMember[]
  /** The form and settings of each seeded operation. */
  operations: () => SeedCrewOperation[]
  /** Used by the crew seed itself to record what it planned. */
  record: (input: { member?: SeedCrewMember, operation?: SeedCrewOperation }) => void
}

declare module '@frigear-nu/module-kit/seed' {
  interface SeedServices {
    crew: CrewSeedServices
  }
}

/** The services of the crew seed. */
export function crewSeedServices(): CrewSeedServices {
  const members: SeedCrewMember[] = []
  const operations: SeedCrewOperation[] = []
  return {
    members: (filter = {}) => members.filter(member =>
      (filter.operationKey === undefined || member.operationKey === filter.operationKey)
      && (filter.status === undefined || member.crewStatus === filter.status)),
    operations: () => [...operations],
    record: (input) => {
      if (input.member) members.push(input.member)
      if (input.operation) operations.push(input.operation)
    },
  }
}

/**
 * The status weights for an operation: an ended operation has decided every application, so it draws no `applied`
 * or `waitlisted` (unless the app weighs nothing else).
 */
export function seedCrewStatusWeights(weights: Partial<Record<CrewStatus, number>>, ended: boolean): Array<[CrewStatus, number]> {
  const all = CREW_STATUSES.map(status => [status, weights[status] ?? 0] as [CrewStatus, number]).filter(([, weight]) => weight > 0)
  if (!all.length) throw new Error('[crew] the seed\'s status weights are all 0: give at least one status a weight.')
  if (!ended) return all
  const decided = all.filter(([status]) => status !== 'applied' && status !== 'waitlisted')
  return decided.length ? decided : all
}

/**
 * Whether a crew row is decided by staff: approved, rejected and withdrawn always are; a waitlisted person only when
 * staff put them there (`manual`). `applied` and a `capacity` waitlist place (the crew was full) are not.
 */
export const isDecidedCrewRow = (status: CrewStatus, waitlistReason: string | null): boolean =>
  status === 'approved' || status === 'rejected' || status === 'withdrawn' || (status === 'waitlisted' && waitlistReason === 'manual')
