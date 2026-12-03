// `@frigear-nu/forms/seed`: helpers for seeds that write forms and submissions (crew's application form, say). The
// same helpers reach other seeds' plans as `ctx.services.forms`. Pure: no database, no Nitro, no faker import.
import type { SeedRandom } from '@frigear-nu/module-kit/seed'
import type { FormDefinition } from '../../types'
import { parseFormDefinition } from '../utils'
import type { Answers } from '../utils'
import { generateSeedAnswers } from './answers'
import type { SeedAnswersOptions } from './answers'
import { sampleFormDefinition } from './sample'
import type { SampleFormOptions } from './sample'
import { seedFormRow, seedSubmissionRow } from './rows'
import type { SeedFormInput, SeedSubmissionInput } from './rows'

export { generateSeedAnswers, SeedAnswersError } from './answers'
export type { SeedAnswersFaker, SeedAnswersOptions } from './answers'
export { sampleFormDefinition } from './sample'
export type { SampleFormOptions } from './sample'
export { SEED_FORM_SLUG_PREFIX, seedFormRow, seedFormsCleanup, seedSubmissionRow } from './rows'
export type { SeedFormInput, SeedSubmissionInput } from './rows'

/** What the forms seed provides to other seeds as `ctx.services.forms`. */
export interface FormsSeedServices {
  /**
   * Answers for `definition` that pass its validation: visible fields only (`showIf`), a value per field type.
   * Pass `{ locale, now: ctx.now, faker: ctx.faker, phone: ctx.phone }` (`phone` only when the app configures
   * phones). Throws when the answers do not validate.
   */
  answers: (definition: FormDefinition, rng: SeedRandom, options?: SeedAnswersOptions) => Answers
  /** `parseFormDefinition`: checks an app's definition (and fills defaults) the way saving a form does. */
  parse: (input: unknown) => FormDefinition
  /** A neutral sample form, for when the app gives none. */
  sampleForm: (options?: SampleFormOptions) => FormDefinition
  /** The values of a `forms` row. */
  form: (input: SeedFormInput) => ReturnType<typeof seedFormRow>
  /** The values of a `form_submissions` row, stored the way a delivered submission is. */
  submission: (input: SeedSubmissionInput) => ReturnType<typeof seedSubmissionRow>
}

/** The `services` of the forms seed. */
export function formsSeedServices(): FormsSeedServices {
  return {
    answers: generateSeedAnswers,
    parse: parseFormDefinition,
    sampleForm: sampleFormDefinition,
    form: seedFormRow,
    submission: seedSubmissionRow,
  }
}

declare module '@frigear-nu/module-kit/seed' {
  interface SeedServices {
    forms: FormsSeedServices
  }
}
