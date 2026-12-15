import { z } from 'zod'

// Store and compare elapsed minutes; dates may span midnight or a daylight-saving transition.
const minutes = z.number().int().positive().max(2147483647).nullable()
export const shiftLengthRuleSchema = z.object({
  minShiftMinutes: minutes,
  maxShiftMinutes: minutes,
}).refine(value => value.minShiftMinutes === null || value.maxShiftMinutes === null || value.minShiftMinutes <= value.maxShiftMinutes, {
  message: 'Maximum duration must be at least the minimum.', path: ['maxShiftMinutes'],
})
export type ShiftLengthRule = z.infer<typeof shiftLengthRuleSchema>

export function shiftLengthViolation(rule: ShiftLengthRule, startsAt: Date, endsAt: Date) {
  const duration = (endsAt.getTime() - startsAt.getTime()) / 60_000
  if (rule.minShiftMinutes !== null && duration < rule.minShiftMinutes) return { bound: 'minimum', minutes: rule.minShiftMinutes, duration }
  if (rule.maxShiftMinutes !== null && duration > rule.maxShiftMinutes) return { bound: 'maximum', minutes: rule.maxShiftMinutes, duration }
}
