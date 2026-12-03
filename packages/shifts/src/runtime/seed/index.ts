// `@frigear-nu/shifts/seed`: the settings and pure helpers of the shifts seed (`runtime/server/seed.ts`), for the app's
// seed config. No database, no Nitro, no faker import. The package ships neutral fallbacks only: it never names an
// organisation, a venue or a real place.
import { z } from 'zod'
import type { ShiftAssignmentStatus, ShiftSwapStatus } from '../../types'
import { SWAP_TRANSITIONS } from '../utils/status'

const counts = z.object({ small: z.number().int().min(0), demo: z.number().int().min(0) })
const translated = z.union([z.string().trim().min(1), z.record(z.string(), z.string().trim().min(1))])
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm.')

/** `HH:mm` as minutes after midnight. */
export const seedClockMinutes = (value: string): number => {
  const [hours, minutes] = value.split(':').map(Number)
  return hours! * 60 + minutes!
}

/** A shift slot of a day, in UTC: `{ start: '08:00', end: '14:00' }`. It ends on the day it starts. */
export const shiftSeedSlotSchema = z.object({ start: clock, end: clock })
  .refine(slot => seedClockMinutes(slot.end) > seedClockMinutes(slot.start), 'A slot ends after it starts, on the same day.')

export type ShiftSeedSlot = z.output<typeof shiftSeedSlotSchema>

/** A perk of every seeded operation: `team` (a team key of the teams seed) narrows it to that team. */
export const shiftSeedPerkSchema = z.object({
  name: translated,
  voucherType: z.string().trim().min(1).max(64),
  quantity: z.number().int().min(1).max(1000).default(1),
  team: z.string().min(1).optional(),
})

export type ShiftSeedPerk = z.output<typeof shiftSeedPerkSchema>

/** The slots of a day when the app names none: two long ones (small), three shorter ones (demo). UTC. */
export const SEED_SHIFT_SLOTS: Readonly<Record<'small' | 'demo', readonly ShiftSeedSlot[]>> = {
  small: [{ start: '08:00', end: '14:00' }, { start: '14:00', end: '20:00' }],
  demo: [{ start: '08:00', end: '12:00' }, { start: '12:00', end: '16:00' }, { start: '16:00', end: '20:00' }],
}

/** The perks of every operation when the app names none: a meal and two drinks per attended shift, for every team. */
export const NEUTRAL_SHIFT_PERKS: readonly ShiftSeedPerk[] = [
  { name: { da: 'Måltid', en: 'Meal' }, voucherType: 'meal', quantity: 1 },
  { name: { da: 'Drikkevare', en: 'Drink' }, voucherType: 'drink', quantity: 2 },
]

/** How past assignments end: mostly attended. */
export const SEED_ATTENDANCE_WEIGHTS: Readonly<Record<Exclude<ShiftAssignmentStatus, 'assigned'>, number>> = {
  attended: 80,
  no_show: 12,
  cancelled: 8,
}

/** The settings of the shifts seed: `modules.shifts` in the app's seed config. */
export const shiftsSeedSettings = z.object({
  /** The slots of every shift day, in UTC. Unset: {@link SEED_SHIFT_SLOTS} for the run's size. */
  slots: z.array(shiftSeedSlotSchema).min(1).max(8).optional(),
  /** The schedules' `maxPerShift`: the capacity of a shift that sets none. */
  maxPerShift: counts.default({ small: 2, demo: 4 }),
  /** The share of places filled on a shift (each place is filled with this chance). */
  fillRate: z.number().min(0).max(1).default(0.8),
  /** How past assignments ended. */
  attendance: z.partialRecord(z.enum(['attended', 'no_show', 'cancelled']), z.number().min(0)).default({ ...SEED_ATTENDANCE_WEIGHTS }),
  /** The share of earned perks the vouchers app claimed already. */
  claimedShare: z.number().min(0).max(1).default(0.4),
  /** The perks of every operation. Unset: {@link NEUTRAL_SHIFT_PERKS}; `[]` seeds none. */
  perks: z.array(shiftSeedPerkSchema).optional(),
  /** Swaps on top of one of every swap status the module reaches (in random statuses). */
  swaps: counts.default({ small: 0, demo: 6 }),
  /** Broadcasts per operation (sent to one of its teams). */
  broadcasts: counts.default({ small: 1, demo: 2 }),
})

export type ShiftsSeedSettings = z.output<typeof shiftsSeedSettings>

/**
 * The swap statuses the module reaches from a new swap (`open`), following its own {@link SWAP_TRANSITIONS}. `rejected`
 * is a key of the table but nothing moves a swap there (an approver's rejection reopens it), so it is not among them.
 */
export function seedSwapStatuses(from: ShiftSwapStatus = 'open'): ShiftSwapStatus[] {
  const seen: ShiftSwapStatus[] = [from]
  for (let index = 0; index < seen.length; index++) {
    for (const next of SWAP_TRANSITIONS[seen[index]!]) if (!seen.includes(next)) seen.push(next)
  }
  return seen
}

const DAY = 86_400_000

/**
 * The days shifts of an operation may fall on: from `buildUpDays` before it starts to `teardownDays` after it ends
 * (both from the app's operation item, `modules.operations.items[]`; 0 when unset), with the bounds shifts must stay
 * inside. `endsAt` is the end of the operation (the operations seed's `startsAt + days`, a midnight); without one the
 * operation lasts its first day.
 */
export function seedShiftWindow(operation: { startsAt: Date, endsAt: Date | null }, item: { buildUpDays?: unknown, teardownDays?: unknown } = {}): { from: Date, to: Date } {
  const days = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0
  const endsAt = operation.endsAt ?? new Date(operation.startsAt.getTime() + DAY)
  return {
    from: new Date(operation.startsAt.getTime() - days(item.buildUpDays) * DAY),
    to: new Date(endsAt.getTime() + days(item.teardownDays) * DAY),
  }
}

/** 64 hex characters, the shape of a check-in code (`newCheckInCode`), from the seed's random source. */
export function seedCheckInCode(next: () => number): string {
  let code = ''
  for (let index = 0; index < 64; index++) code += Math.floor(next() * 16).toString(16)
  return code
}
