// Generated answers for seeded submissions. Pure and deterministic: every random choice comes from the caller's
// seeded `rng` (and `faker`, when given), so the same seed gives the same answers.
import type { SeedRandom } from '@frigear-nu/module-kit/seed'
import type { FileDescriptor, FormDefinition, FormField } from '../../types'
import { allPhoneCountries, buildFormSchema, defaultPhoneCountry, evaluateCondition, phoneIssue } from '../utils'
import type { Answers } from '../utils'
import { DEFAULT_MAX_FILE_SIZE, DEFAULT_MAX_FILES } from '../utils/schema'

/** The part of faker the generator uses; `ctx.faker` of a seed fits it (and its `da` / `en` instances are picked by `locale`). */
export interface SeedAnswersFaker {
  person: { fullName: () => string, firstName: () => string, lastName: () => string }
  company: { name: () => string }
  lorem: { words: (count?: number) => string, sentences: (count?: number) => string }
}

export interface SeedAnswersOptions {
  /** The submission's locale: picks the `faker` instance and the language of validation messages. Default `en`. */
  locale?: string
  /** Dates are drawn around this day (pass `ctx.now`). Default 2027-01-01, so a call without it stays deterministic. */
  now?: Date
  /** Pass `ctx.faker` for realistic names and text. Without it, text comes from a small neutral word list. */
  faker?: SeedAnswersFaker
  /** Pass `ctx.phone` for phone answers in the app's undialable range. Ignored for a field it does not fit. */
  phone?: () => string
  /** The domain of generated email answers; must be reserved. Default `example.test`. */
  emailDomain?: string
  /** How likely an optional field is answered, 0 to 1. Default 0.75. Required fields are always answered. */
  fill?: number
  /**
   * Fixed answers by field key (the submitter's own email, a choice a test needs). They replace the generated value
   * and drive `showIf` like any answer. A field without a visible place in the form is dropped by the validation.
   */
  values?: Answers
}

/** The answers did not pass the form's own validation (a `pattern` the generator cannot satisfy, a wrong `values`). */
export class SeedAnswersError extends Error {
  constructor(message: string, readonly issues: string[]) {
    super(message)
    this.name = 'SeedAnswersError'
  }
}

const DEFAULT_NOW = new Date('2027-01-01T00:00:00Z')
const DAY = 86_400_000

/** Neutral filler text: no names, places or organisations. */
const WORDS = [
  'available', 'evenings', 'weekends', 'happy', 'to', 'help', 'with', 'setup', 'and', 'cleanup', 'experience', 'from',
  'earlier', 'events', 'prefer', 'working', 'outdoors', 'in', 'a', 'team', 'friendly', 'reliable', 'quick', 'learner',
  'first', 'time', 'looking', 'forward', 'questions', 'later', 'thanks', 'note', 'flexible', 'schedule', 'any', 'role',
]

const FILE_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'text/plain': 'txt',
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10)

/** `faker` for the locale (`faker.da`), else the instance itself. */
function fakerFor(faker: SeedAnswersFaker | undefined, locale: string): SeedAnswersFaker | undefined {
  // `ctx.faker` carries an instance per locale (`da`, `en`); no index signature, so a seed's faker type fits.
  const local = (faker as unknown as Record<string, unknown> | undefined)?.[locale]
  return local && typeof local === 'object' && 'person' in local ? local as SeedAnswersFaker : faker
}

function words(rng: SeedRandom, faker: SeedAnswersFaker | undefined, count: number): string {
  if (faker) return faker.lorem.words(count)
  return Array.from({ length: count }, () => rng.pick(WORDS)).join(' ')
}

/** Brings `value` within the field's `minLength` / `maxLength` (counted on the trimmed text, as the validation does). */
function fitLength(field: FormField, value: string, rng: SeedRandom, faker: SeedAnswersFaker | undefined): string {
  const { minLength, maxLength } = field.validation ?? {}
  let text = value.trim()
  while (minLength !== undefined && text.length < minLength) text = `${text} ${words(rng, faker, 3)}`.trim()
  if (maxLength !== undefined && text.length > maxLength) text = text.slice(0, maxLength).trim()
  return text
}

function textAnswer(field: FormField, rng: SeedRandom, faker: SeedAnswersFaker | undefined): string {
  const key = field.key.toLowerCase()
  if (faker && /first/.test(key) && /name/.test(key)) return faker.person.firstName()
  if (faker && /last|sur/.test(key) && /name/.test(key)) return faker.person.lastName()
  if (faker && /company|organi[sz]ation|employer/.test(key)) return faker.company.name()
  if (faker && /name/.test(key)) return faker.person.fullName()
  return words(rng, faker, rng.int(2, 4))
}

function textareaAnswer(rng: SeedRandom, faker: SeedAnswersFaker | undefined): string {
  if (faker) return faker.lorem.sentences(rng.int(1, 3))
  const sentence = () => {
    const text = words(rng, undefined, rng.int(5, 10))
    return `${text[0]!.toUpperCase()}${text.slice(1)}.`
  }
  return Array.from({ length: rng.int(1, 3) }, sentence).join(' ')
}

function emailAnswer(rng: SeedRandom, domain: string): string {
  return `respondent.${rng.int(1000, 9999)}@${domain}`
}

/** A number that fits the field: `+<dial code>0…` (a leading 0 after the dialing code is not dialable), or `0…`. */
function phoneAnswer(field: FormField, rng: SeedRandom, phone: (() => string) | undefined): string {
  if (phone) {
    const value = phone()
    if (!phoneIssue(field, value)) return value
  }
  const digits = Array.from({ length: 7 }, () => rng.int(0, 9)).join('')
  if (field.phone?.mode !== 'country') return `0${digits}`
  const code = defaultPhoneCountry(field.phone)
  const dial = allPhoneCountries.find(country => country.code === code)!.dial
  return `+${dial}0${digits}`
}

function numberAnswer(field: FormField, rng: SeedRandom): number {
  const { min, max } = field.validation ?? {}
  const low = min !== undefined ? Math.ceil(min) : max !== undefined ? Math.ceil(max) - 10 : 0
  const high = max !== undefined ? Math.floor(max) : low + 10
  // Bounds with no integer between them (min 0.2, max 0.8): the lower bound itself.
  return low <= high ? rng.int(low, high) : (min ?? max!)
}

function dateAnswer(field: FormField, rng: SeedRandom, now: Date): string {
  if (/birth|born|dob|f(?:oe|ø)dsel/i.test(field.key)) {
    const years = rng.int(18, 65)
    const date = new Date(Date.UTC(now.getUTCFullYear() - years, 0, 1) + rng.int(0, 364) * DAY)
    return isoDay(date)
  }
  return isoDay(new Date(now.getTime() + rng.int(-30, 90) * DAY))
}

function fileType(accept: string[] | undefined, rng: SeedRandom): string {
  const types = Object.keys(FILE_TYPES)
  if (!accept?.length) return 'application/pdf'
  const fitting = types.filter(type => accept.some(rule => rule.endsWith('/*') ? type.startsWith(rule.slice(0, -1)) : type === rule))
  if (fitting.length) return rng.pick(fitting)
  // An accepted type the list does not have: use it as is.
  return accept.find(rule => !rule.endsWith('/*')) ?? `${accept[0]!.slice(0, -2)}/octet-stream`
}

/**
 * File descriptors as the submit path stores them (`{ name, size, type }`). Only the descriptor: no blob and no
 * `form_submission_files` row exist for it, so the admin view lists the name without a download.
 */
function fileAnswer(field: FormField, rng: SeedRandom): FileDescriptor[] {
  const rules = field.validation ?? {}
  const maxFiles = rules.maxFiles ?? (field.multiple ? DEFAULT_MAX_FILES : 1)
  const maxSize = rules.maxSize ?? DEFAULT_MAX_FILE_SIZE
  return Array.from({ length: field.multiple ? rng.int(1, Math.min(2, maxFiles)) : 1 }, (_, index) => {
    const type = fileType(rules.accept, rng)
    const extension = FILE_TYPES[type] ?? 'bin'
    return { name: `${field.key}-${index + 1}.${extension}`, size: Math.min(maxSize, rng.int(1_000, 200_000)), type }
  })
}

/** A generated answer for one input field, or `undefined` to leave it unanswered. */
function generate(field: FormField, rng: SeedRandom, options: Required<Pick<SeedAnswersOptions, 'now' | 'emailDomain'>> & SeedAnswersOptions, faker: SeedAnswersFaker | undefined): unknown {
  switch (field.type) {
    case 'text':
      return fitLength(field, textAnswer(field, rng, faker), rng, faker)
    case 'textarea':
      return fitLength(field, textareaAnswer(rng, faker), rng, faker)
    case 'email':
      return emailAnswer(rng, options.emailDomain)
    case 'tel':
      return phoneAnswer(field, rng, options.phone)
    case 'number':
      return numberAnswer(field, rng)
    case 'date':
      return dateAnswer(field, rng, options.now)
    case 'select':
    case 'radio':
      return rng.pick(field.options ?? []).value
    case 'checkbox':
      return field.required ? true : rng.chance(0.5)
    case 'file':
      return fileAnswer(field, rng)
    default:
      // `markdown` collects nothing; `captcha` tokens are never stored, and the validation skips them.
      return undefined
  }
}

/**
 * Answers for a form, as a submitter could have given them. Walks the steps and fields in order, so `showIf`
 * conditions see the answers given before them, exactly as the renderer does; hidden steps and fields stay
 * unanswered. Required fields are always answered, optional ones with probability `fill`. The result is validated
 * with `buildFormSchema` (captcha skipped) and returned as the validation's output, the same object the submit path
 * stores. Throws a `SeedAnswersError` when it does not validate.
 */
export function generateSeedAnswers(definition: FormDefinition, rng: SeedRandom, options: SeedAnswersOptions = {}): Answers {
  const locale = options.locale ?? 'en'
  const settings = { ...options, now: options.now ?? DEFAULT_NOW, emailDomain: options.emailDomain ?? 'example.test' }
  const fill = options.fill ?? 0.75
  const faker = fakerFor(options.faker, locale)
  const values = options.values ?? {}
  const answers: Answers = {}

  for (const step of definition.steps) {
    if (!evaluateCondition(step.showIf, answers)) continue
    for (const field of step.fields) {
      if (field.type === 'markdown' || field.type === 'captcha') continue
      if (!evaluateCondition(field.showIf, answers)) continue
      if (field.key in values) {
        if (values[field.key] !== undefined) answers[field.key] = values[field.key]
        continue
      }
      if (!field.required && !rng.chance(fill)) continue
      // A regular expression the generator cannot satisfy: optional fields stay empty, required ones need `values`.
      if (field.validation?.pattern) {
        if (!field.required) continue
        throw new SeedAnswersError(`[forms] seed answers: field "${field.key}" has a pattern; pass its answer in \`values\`.`, [field.key])
      }
      const value = generate(field, rng, settings, faker)
      if (value !== undefined) answers[field.key] = value
    }
  }

  const parsed = buildFormSchema(definition, answers, { locale, skipCaptcha: true }).safeParse(answers)
  if (!parsed.success) {
    const issues = parsed.error.issues.map(issue => `${issue.path.map(String).join('.') || '(form)'}: ${issue.message}`)
    throw new SeedAnswersError(`[forms] seed answers do not fit the form: ${issues.join('; ')}`, issues)
  }
  return parsed.data as Answers
}
