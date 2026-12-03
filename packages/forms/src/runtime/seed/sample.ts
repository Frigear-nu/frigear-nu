import type { FormAccess, FormDefinition, FormMode, Translated } from '../../types'
import { parseFormDefinition } from '../utils'

export interface SampleFormOptions {
  /** Turns `{ da, en }` into the app's text (pass `ctx.t`). Default: the English text. */
  t?: (text: { da: string, en: string }) => Translated
  /** `stepped` (default) spreads the fields over three steps, `single` puts them on one page. */
  mode?: FormMode
  /** Who may submit. Default `{ availability: 'web', auth: 'none' }`; crew forms use `auth: 'user'`. */
  access?: Partial<FormAccess>
}

/**
 * A neutral sign-up form for seeds that need a form and the app gives none: contact details, a choice with a
 * follow-up question (`showIf`), a date, a number and a consent box. No organisation, venue or place is named.
 * Parsed with `parseFormDefinition`, so it is a valid definition (storage `db`).
 */
export function sampleFormDefinition(options: SampleFormOptions = {}): FormDefinition {
  const t = options.t ?? (text => text.en)
  const contact = [
    { key: 'name', type: 'text', label: t({ da: 'Navn', en: 'Name' }), required: true, validation: { minLength: 2, maxLength: 120 } },
    { key: 'email', type: 'email', label: t({ da: 'E-mail', en: 'Email' }), required: true },
    { key: 'phone', type: 'tel', label: t({ da: 'Telefon', en: 'Phone' }) },
    { key: 'birthDate', type: 'date', label: t({ da: 'Fødselsdato', en: 'Date of birth' }) },
  ]
  const preferences = [
    {
      key: 'experience',
      type: 'radio',
      label: t({ da: 'Har du hjulpet til før?', en: 'Have you helped out before?' }),
      required: true,
      options: [
        { value: 'first', label: t({ da: 'Første gang', en: 'First time' }) },
        { value: 'some', label: t({ da: 'Et par gange', en: 'A few times' }) },
        { value: 'many', label: t({ da: 'Mange gange', en: 'Many times' }) },
      ],
    },
    {
      key: 'previousRoles',
      type: 'textarea',
      label: t({ da: 'Hvad lavede du?', en: 'What did you do?' }),
      showIf: { field: 'experience', op: 'neq', value: 'first' },
      validation: { maxLength: 500 },
    },
    {
      key: 'shirtSize',
      type: 'select',
      label: t({ da: 'T-shirt-størrelse', en: 'T-shirt size' }),
      options: ['S', 'M', 'L', 'XL'].map(size => ({ value: size.toLowerCase(), label: size })),
    },
    { key: 'hoursPerWeek', type: 'number', label: t({ da: 'Timer om ugen', en: 'Hours per week' }), validation: { min: 1, max: 40 } },
  ]
  const consent = [
    { key: 'notes', type: 'textarea', label: t({ da: 'Andet vi bør vide?', en: 'Anything else we should know?' }), validation: { maxLength: 500 } },
    { key: 'consent', type: 'checkbox', label: t({ da: 'Jeg accepterer vilkårene', en: 'I accept the terms' }), required: true },
  ]

  const mode = options.mode ?? 'stepped'
  return parseFormDefinition({
    mode,
    storage: 'db',
    access: { availability: 'web', auth: 'none', ...options.access },
    steps: mode === 'single'
      ? [{ id: 'main', fields: [...contact, ...preferences, ...consent] }]
      : [
          { id: 'contact', title: t({ da: 'Kontakt', en: 'Contact' }), fields: contact },
          { id: 'preferences', title: t({ da: 'Ønsker', en: 'Preferences' }), fields: preferences },
          { id: 'confirm', title: t({ da: 'Bekræft', en: 'Confirm' }), fields: consent },
        ],
  })
}
