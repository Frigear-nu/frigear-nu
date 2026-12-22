import { emptyRepeatRow, repeatLimits } from '../../utils/repeat'
import { mapFileAnswer } from '../../utils/file-answers'
import type { FormAccessInfoDto, FormDefinition, FormField, PublicFormDto, SubmitResponse } from '../../../types'
import { formsApi, resolveVisibility, translate } from '../../utils'
import { $fetch, computed, toValue, useCachedFetch, useCopyToClipboard, useFetch, useLocaleLink, useModuleT, useNuxtApp, useRequestURL, useRuntimeConfig } from '#imports'
import type { MaybeRefOrGetter } from '#imports'

/** Locale for translated form content: `@nuxtjs/i18n`'s when installed, otherwise `en`. */
export function useFormsLocale() {
  const nuxtApp = useNuxtApp() as { $i18n?: { locale?: { value?: string } } }
  return computed(() => nuxtApp.$i18n?.locale?.value ?? 'en')
}

/** Locales content can be translated into: `@nuxtjs/i18n`'s configured locales when installed, otherwise just `en`. */
export function useFormsLocales() {
  const nuxtApp = useNuxtApp() as { $i18n?: { locales?: { value?: (string | { code: string })[] } } }
  return computed(() => {
    const codes = (nuxtApp.$i18n?.locales?.value ?? []).map(locale => typeof locale === 'string' ? locale : locale.code)
    return codes.length ? codes : ['en']
  })
}

/** Header carrying the shared password of a password-protected form. */
export const FORM_PASSWORD_HEADER = 'x-form-password'

/** Loads a published form definition by slug; `password` unlocks a password-protected form. */
export function useForm(slug: MaybeRefOrGetter<string>, password?: MaybeRefOrGetter<string | undefined>) {
  return useFetch<PublicFormDto>(() => formsApi.form(toValue(slug)), {
    key: `forms:${toValue(slug)}${toValue(password) ? ':pw' : ''}`,
    headers: computed(() => toValue(password) ? { [FORM_PASSWORD_HEADER]: toValue(password)! } : undefined),
  })
}

/**
 * Loads what the public page needs to choose between the form, a password/sign-in gate and "not found". Awaiting it
 * does not wait in the mobile app (`useCachedFetch`'s `instant`): show a skeleton while `loading`.
 */
export function useFormAccess(slug: MaybeRefOrGetter<string>) {
  return useCachedFetch<FormAccessInfoDto>(() => formsApi.access(toValue(slug)), { key: `forms:access:${toValue(slug)}`, ttl: 0, persist: false })
}

/** Initial answers: empty arrays for files, `false` for checkboxes, everything else unset. */
export function emptyAnswers(definition: Pick<FormDefinition, 'steps'>): Record<string, unknown> {
  const state: Record<string, unknown> = {}
  for (const step of definition.steps) {
    for (const field of step.fields) {
      if (field.type === 'file') state[field.key] = []
      else if (field.type === 'repeat' && field.repeat) {
        const { fields } = field.repeat
        state[field.key] = Array.from({ length: repeatLimits(field).min }, () => emptyRepeatRow(fields))
      }
      else if (field.type === 'checkbox') state[field.key] = false
      else if (field.type !== 'markdown') state[field.key] = undefined // captcha: the token, set by the widget
    }
  }
  return state
}

/** One problem with a submission, as the submit route reports it. */
export type SubmissionIssue = { path: (string | number)[], message: string }

/**
 * The issues of a failed submit: the route answers 400 `validation_failed` with `{ path, message }` issues in
 * `data.issues`, for a malformed body as well as for answers the definition rejects. Empty for any other error.
 */
export function submissionIssues(error: unknown): SubmissionIssue[] {
  const body = (error as { data?: { statusCode?: number, data?: { issues?: unknown } } } | undefined)?.data
  if (body?.statusCode !== undefined && body.statusCode !== 400) return []
  const issues = body?.data?.issues
  return Array.isArray(issues) ? issues.filter((issue): issue is SubmissionIssue => typeof issue?.message === 'string' && Array.isArray(issue?.path)) : []
}

/** Posts the answers: JSON for forms without files, multipart (answers + `file:<key>` parts) otherwise. */
export async function submitAnswers(slug: string, definition: Pick<FormDefinition, 'steps'>, answers: Record<string, unknown>, locale: string, password?: string) {
  const headers = password ? { [FORM_PASSWORD_HEADER]: password } : undefined
  const files: { key: string, file: File }[] = []
  const plain: Record<string, unknown> = {}
  for (const { fields } of resolveVisibility(definition as FormDefinition, answers)) {
    for (const field of fields) {
      plain[field.key] = mapFileAnswer(field, answers[field.key], (key, value) => {
        if (Array.isArray(value) && value.every(item => item instanceof File)) {
          files.push(...value.map(file => ({ key, file })))
          return undefined
        }
        return value
      })
    }
  }

  if (!files.length) {
    return $fetch<SubmitResponse>(formsApi.submit(slug), { method: 'POST', body: { answers: plain, locale }, headers })
  }
  const body = new FormData()
  body.append('answers', JSON.stringify(plain))
  body.append('locale', locale)
  for (const { key, file } of files) body.append(`file:${key}`, file, file.name)
  return $fetch<SubmitResponse>(formsApi.submit(slug), { method: 'POST', body, headers })
}

const DEFAULT_PATHS = {
  form: '/forms/:slug',
  admin: '/admin/forms',
  adminForm: '/admin/forms/:id',
  adminSubmissions: '/admin/forms/:id/submissions',
  adminSubmission: '/admin/forms/:id/submissions/:submissionId',
} as const

type FormsPageName = keyof typeof DEFAULT_PATHS

/** The (configurable) page path, params filled in, without a locale prefix. */
function formsPath(name: FormsPageName, params: Record<string, string> = {}): string {
  const pages = (useRuntimeConfig().public.forms as { pages?: Partial<Record<FormsPageName, string>> } | undefined)?.pages ?? {}
  return Object.entries(params).reduce((path, [key, value]) => path.replace(`:${key}`, encodeURIComponent(value)), pages[name] ?? DEFAULT_PATHS[name])
}

/** Resolves the (configurable) page paths, filling in params, with the current locale prefix so links keep the language. */
export function useFormsPaths() {
  const { localize } = useLocaleLink()
  return (name: FormsPageName, params: Record<string, string> = {}) => localize(formsPath(name, params))
}

/** Absolute public address of a form and a clipboard copier; `enabled` is false when the form page route is off. */
export function useFormLink() {
  const origin = useRequestURL().origin
  const { copy: copyText } = useCopyToClipboard()
  const t = useModuleT('forms')
  const pages = (useRuntimeConfig().public.forms as { pages?: { form?: string } } | undefined)?.pages
  const enabled = computed(() => !!pages?.form)
  // The shared link has no locale prefix: the visitor's own language applies.
  const url = (slug: string) => `${origin}${formsPath('form', { slug })}`

  const copy = (slug: string) => copyText(url(slug), t('admin.linkCopied', 'Link copied.'))

  return { enabled, url, copy }
}

/** Label of a field in the given locale, falling back to its key. */
export const fieldLabel = (field: FormField, locale: string) => translate(field.label, locale) || field.key
