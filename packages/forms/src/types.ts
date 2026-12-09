import type { H3Event } from 'h3'
import type { SQL } from 'drizzle-orm'
import type { AuthPrincipal } from '@frigear-nu/auth/utils'
import type { Schedule as FormSchedule } from '@frigear-nu/module-kit/schedule'

/** A text that is either one string or a map of locale -> string. */
import type { Translated } from '@frigear-nu/ui/translated'

export type { Translated }

export type FormStatus = 'draft' | 'published' | 'archived'

/**
 * `form` is an ordinary form. A `template` is a starting point for new forms: never public (no page, no submit, not
 * offered in pickers), only previewed and duplicated into a form in the admin.
 */
export type FormType = 'form' | 'template'
export type FormMode = 'single' | 'stepped'
export type FormStorage = 'db' | 'none'
export type DeliveryStatus = 'none' | 'pending' | 'delivered' | 'failed'

export type FieldType
  = 'text' | 'email' | 'tel' | 'number' | 'textarea' | 'select' | 'radio' | 'checkbox' | 'date' | 'file' | 'markdown' | 'captcha' | 'repeat'

export type CaptchaProvider = 'turnstile' | 'recaptcha' | 'hcaptcha'

export type ConditionOp = 'eq' | 'neq' | 'in' | 'empty' | 'notEmpty' | 'truthy'

/** Shows a field (or step) only while the condition on another field's answer holds. */
export type Condition = {
  /** Key of the field whose answer is inspected. */
  field: string
  op: ConditionOp
  /** Compared value for `eq`/`neq`; a list of accepted values for `in`. Unused for `empty`, `notEmpty` and `truthy` (an alias of `notEmpty`). */
  value?: unknown
}

export type FieldOption = { value: string, label: Translated }

export type FieldValidation = {
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
  /** Regular expression source the (non-empty) value must match. */
  pattern?: string
  /** Files only. */
  maxFiles?: number
  /** Files only, bytes per file. */
  maxSize?: number
  /** Files only, accepted MIME types or `type/*` wildcards. */
  accept?: string[]
  /** Replaces the default error message of every rule on this field. */
  message?: Translated
}

/** Settings of a `captcha` field. The visitor's response token lives in the form state only and is never stored. */
export type CaptchaConfig = {
  /** Defaults to `turnstile`. */
  provider?: CaptchaProvider
  /** Public site key; overrides `runtimeConfig.public.forms.captcha.<provider>.siteKey` for this field. */
  siteKey?: string
  theme?: 'auto' | 'light' | 'dark'
  size?: 'normal' | 'compact'
}

/** Settings of a `tel` field. The answer is always one string; with a country selector it is `+<dial code><number>`, e.g. `+4512345678`. */
export type PhoneConfig = {
  /** `simple`: one free-form input (default). `country`: a country selector next to the national number, merged into one value. */
  mode?: 'simple' | 'country'
  /** ISO 3166-1 alpha-2 codes the visitor may choose from (`country` mode). Default: all countries. */
  countries?: string[]
  /** Preselected country (`country` mode). Defaults to `DK` when offered, else the first offered country. */
  defaultCountry?: string
}

/** Lookups a field can run. */
export type FieldLookupType = 'company'

/** Countries whose company register a lookup can ask (ISO 3166-1 alpha-2). */
export type CompanyLookupCountry = 'DK' | 'NO'

/**
 * Looks the field's answer up in a country's company register (Denmark: CVR, Norway: Enhetsregisteret) and fills other fields from the result.
 * Needs a driver for the country in the module option `companyLookup.drivers`; without one the field is a plain text
 * field. A lookup never blocks submitting.
 */
export type FieldLookup = {
  type: FieldLookupType
  country: CompanyLookupCountry
  /** Keys of other `text`/`textarea` fields to fill from the company found. Filled only while they are empty. */
  fill?: { name?: string, address?: string, postalCode?: string, city?: string }
}

export type FormField = {
  /** Unique across the whole form; the key of the answer. */
  key: string
  type: FieldType
  /** Markdown text for `markdown` fields (they collect no answer). */
  content?: Translated
  label?: Translated
  /** Shown under the label (next to the box for checkboxes). Inline Markdown: `**bold**`, `_italic_`, `[links](https://…)`. */
  description?: Translated
  /** Longer guidance behind an info icon next to the label. Inline Markdown, like `description`. */
  help?: Translated
  placeholder?: Translated
  /** `text` fields: an Iconify icon name, e.g. `i-lucide-link`. */
  icon?: string
  /** `text` fields: text the visitor can explicitly insert into an empty input. */
  suggestedValue?: string
  required?: boolean
  options?: FieldOption[]
  /** `file` fields only: allow more than one file. */
  multiple?: boolean
  /** Browser `autocomplete` token, e.g. `email`. Defaults by type: `email` for email, `tel` for phone (`tel-national` next to a country selector). */
  autocomplete?: string
  validation?: FieldValidation
  /** `tel` fields only. */
  phone?: PhoneConfig
  /** `captcha` fields only. */
  captcha?: CaptchaConfig
  /** `false` keeps the answer out of saved progress (`submit.drafts`), e.g. for bank details. On by default. */
  draft?: boolean
  /** `text` fields only: a company register lookup on this field. */
  lookup?: FieldLookup
  /** `repeat` fields only: answers are arrays of objects keyed by the child fields. */
  repeat?: RepeatConfig
  showIf?: Condition
}

export type RepeatField = Omit<FormField, 'type' | 'captcha' | 'lookup' | 'repeat' | 'showIf'> & {
  type: Exclude<FieldType, 'captcha' | 'repeat'>
}

export type RepeatConfig = {
  /** Child keys are unique within the group. */
  fields: RepeatField[]
  /** Defaults to zero, or one when the group is required. */
  minRows?: number
  /** Defaults to 50. */
  maxRows?: number
  addLabel?: Translated
}

export type FormStep = {
  /** Unique across the form. */
  id: string
  title?: Translated
  description?: Translated
  showIf?: Condition
  fields: FormField[]
}

export type FormDelivery = {
  email?: {
    /** Recipient addresses; used when no `routes` entry matches. */
    to: string[]
    /** May use `{{variables}}` (see the forms docs). */
    subject?: Translated
    /**
     * Custom plain-text body with `{{variables}}` (`{{answers}}`, `{{answer.<key>}}`, `{{form.name}}`, ...).
     * Without it the email lists the answers.
     */
    body?: Translated
    /** Sends to different recipients depending on the answer of one field (e.g. a subject select). */
    routes?: { field: string, to: Record<string, string[]> }
    /** Key of an email field whose answer becomes the `Reply-To` of the delivered email. */
    replyToField?: string
  }
}

export type FormSubmitSettings = {
  label?: Translated
  successMessage?: Translated
  /** Same-origin path to go to after a successful submit. */
  redirect?: string
  /** Offers "send another" after submit; these field keys stay filled in. */
  allowResubmit?: { keep: string[] }
  /**
   * Keeps unsent answers in the visitor's browser (localStorage), so a reload or a closed tab does not lose them.
   * Files and captcha answers are never kept. On unless set to `false`.
   */
  drafts?: boolean
}

/** `web`: public page and API. `api`: API only, the public page does not exist. */
export type FormAvailability = 'web' | 'api'
/** How a submitter proves access: nothing, a signed-in user, a bearer token or a shared password. */
export type FormAuthMode = 'none' | 'user' | 'token' | 'password'

export type { Schedule as FormSchedule, ScheduleMoment as FormScheduleMoment } from '@frigear-nu/module-kit/schedule'

/** Who may read and submit the form, and when. Secrets (tokens, password hash) are never part of the definition. */
export type FormAccess = {
  availability: FormAvailability
  auth: FormAuthMode
  /** Defaults to `{ type: 'always' }`. */
  schedule?: FormSchedule
}

export type FormDefinition = {
  mode: FormMode
  /** `none` never stores answers (or files): they are only emitted through `forms:submitted` and emailed. */
  storage: FormStorage
  steps: FormStep[]
  submit?: FormSubmitSettings
  delivery?: FormDelivery
  /** Defaults to `{ availability: 'web', auth: 'none' }` (open to everyone, as forms always were). */
  access?: FormAccess
}

export type ModuleOptions = {
  settings?: {
    // Expose this module's MCP tools, resources and prompts on the MCP endpoint. Defaults to `false`.
    mcp?: boolean
    pages?: {
      /** Public form page; must contain a `:slug` param. `true` = `/forms/:slug`. */
      form?: string | boolean
      /** Admin list of forms. `true` = `/admin/forms`. */
      admin?: string | boolean
      /** Admin form editor; must contain an `:id` param. `true` = `/admin/forms/:id`. */
      adminForm?: string | boolean
      /** Admin submissions of one form; must contain an `:id` param. `true` = `/admin/forms/:id/submissions`. */
      adminSubmissions?: string | boolean
      /** One submission; must contain `:id` and `:submissionId`. `true` = `/admin/forms/:id/submissions/:submissionId`. */
      adminSubmission?: string | boolean
    }
    /** Submissions allowed per client and form within `rateLimitWindowSeconds`. Defaults to `10`. `0` disables. */
    rateLimit?: number
    /** Defaults to `600`. */
    rateLimitWindowSeconds?: number
  }
  /**
   * Opt-in seeding. Nothing is ever inserted unless `enabled` is `true`; then only slugs that
   * do not exist yet are inserted (existing forms are never overwritten).
   */
  seed?: {
    enabled?: boolean
    forms?: SeedForm[]
  }
  /**
   * Forms managed in nuxt.config. Each gets a database row (so submissions, tokens and secrets work as usual) that is
   * brought in line with this list before forms are first looked up: slug, name, type, status (default `published`,
   * `draft` for a template) and definition come from here and cannot be changed or archived in the admin
   * (`409 managed_by_config`). Staff duplicate one to get an editable copy. A form taken out of the list stays as an
   * ordinary, editable form.
   */
  managed?: SeedForm[]
  /**
   * Keys for `captcha` fields. Site keys are public, secret keys stay on the server. Both can be set per
   * provider here or through `NUXT_PUBLIC_FORMS_CAPTCHA_<PROVIDER>_SITE_KEY` / `NUXT_FORMS_CAPTCHA_<PROVIDER>_SECRET_KEY`.
   */
  captcha?: Partial<Record<CaptchaProvider, { siteKey?: string, secretKey?: string }>> & {
    /** Provider of a captcha field that does not name one. Defaults to `turnstile`; env `NUXT_PUBLIC_FORMS_CAPTCHA_DEFAULT_PROVIDER`. */
    defaultProvider?: CaptchaProvider
  }
  /**
   * Key that encrypts per-form secrets in the database (env `NUXT_FORMS_ENCRYPTION_KEY`). Falls back to the
   * deprecated `NUXT_ENCRYPTION_KEY` and `NUXT_SESSION_PASSWORD` (kept so existing data stays readable), then to a key
   * derived from `NUXT_APP_SECRET`. Changing the key in use makes stored secrets unreadable.
   */
  encryptionKey?: string
  /**
   * Company register lookups for fields with `lookup: { type: 'company' }`, per country. Off by default; a country
   * without a driver has no lookups.
   */
  companyLookup?: {
    drivers?: CompanyLookupDrivers
    /** Lookups allowed per client within `settings.rateLimitWindowSeconds`. Defaults to `30`. `0` disables. */
    rateLimit?: number
  }
}

/**
 * The driver of each country: a built-in name, `custom`, or a path (from the app's root) to your own driver module,
 * whose default export is a `CompanyLookupDriver` (`defineCompanyLookupDriver`). `custom` has no driver: only the
 * `forms:company:lookup` hook answers. `false` or no entry: no lookups for the country.
 * - Denmark: `apicvr` is the free apicvr.dk API (no key).
 * - Norway: `brreg` is the free API of Brønnøysundregistrene's Enhetsregisteret (no key).
 */
export type CompanyLookupDrivers = {
  DK?: 'apicvr' | CompanyLookupDriverOption
  NO?: 'brreg' | CompanyLookupDriverOption
}

/** `custom`, `false`, or a path to a driver module. */
type CompanyLookupDriverOption = 'custom' | false | (string & {})

/**
 * A company register for one country. Answers are cached for 24 hours (empty answers are not), and a thrown error
 * becomes a `502 company_register_unavailable`, so a driver only maps the register's answer.
 */
export type CompanyLookupDriver = {
  /** The company with this number, normalized and checked by `isValidCompanyNumber`; `null` when there is none. */
  lookup: (number: string) => Promise<Company | null | undefined>
  /** Companies matching the start of a name, at most ten; `[]` when there are none or the register cannot search. */
  search: (name: string) => Promise<Company[]>
}

export type SeedForm = {
  slug: string
  name: string
  /** `form` (default) or `template`. */
  type?: FormType
  status?: FormStatus
  definition: FormDefinition
}

export type FormsRuntimeConfig = {
  rateLimit: number
  rateLimitWindowSeconds: number
  seed: { enabled: boolean, forms: SeedForm[] }
  managed: SeedForm[]
  captcha: Record<CaptchaProvider, { secretKey: string }>
  encryptionKey: string
  /** Driver name or path by country; only countries with lookups. */
  companyLookup: { drivers: Partial<Record<CompanyLookupCountry, string>>, rateLimit: number }
}

export type PublicModuleOptions = {
  pages: {
    form?: string
    admin?: string
    adminForm?: string
    adminSubmissions?: string
    adminSubmission?: string
  }
  captcha: Record<CaptchaProvider, { siteKey: string }> & { defaultProvider: CaptchaProvider }
  /** Countries with a company lookup driver; a field's `lookup` runs only for these. */
  companyLookup: { countries: CompanyLookupCountry[] }
}

export type SubmittedFile = {
  fieldKey: string
  filename: string
  contentType: string
  size: number
  /** Blob pathname; `null` when the form does not store (`storage: 'none'` never has files). */
  pathname: string | null
}

/**
 * Context of the `forms:list:filter` hook, called by every staff list of forms (the admin list and the `list-all-forms`
 * MCP tool). Those lists check `forms:manage` without a record, so record policies never run for them: a host that
 * narrows `forms:manage` with a policy pushes the same rule here.
 */
export type FormsListFilterContext = {
  event: H3Event
  /** The caller, as `authorize(event, 'forms:manage')` returned it. */
  principal: AuthPrincipal
  /** Conditions on `schema.forms`, ANDed into the list query. Push to narrow; never remove another listener's. */
  where: SQL[]
}

export type SubmittedContext = {
  event: H3Event
  form: { id: string, slug: string, name: string, version: number, definition: FormDefinition }
  /** Validated answers keyed by field key. File fields hold the file names. */
  answers: Record<string, unknown>
  files: SubmittedFile[]
  locale: string
  userId: number | null
  /** `null` when the form has `storage: 'none'`. */
  submissionId: string | null
  stored: boolean
  /** Set by a handler to report that it delivered the submission (email delivery does). */
  delivered: boolean
}

export type CaptchaVerifyContext = {
  event: H3Event
  provider: CaptchaProvider
  token: string
  ip: string | undefined
  /** The form being submitted, when known. */
  formId?: string
  /**
   * The secret key the siteverify call would use: the form's own encrypted secret, else the environment/config
   * one, else `undefined` (which fails closed). Server-side only, never sent anywhere but the provider.
   */
  secretKey?: string
  secretSource?: SecretSource
  /** Set by a handler to decide the outcome; left `undefined` the provider's siteverify endpoint is asked. */
  valid: boolean | undefined
}

/** A company found in a country's company register. */
export type Company = {
  country: CompanyLookupCountry
  /** The register's number, normalized (Denmark: the 8-digit CVR number; Norway: the 9-digit organisasjonsnummer). */
  number: string
  name: string
  /** Street, house number, floor and door on one line. */
  address: string
  postalCode: string
  city: string
  /** False once the company has ceased, is being dissolved or is bankrupt. */
  active: boolean
}

/** What a lookup asks for: one company by number, or companies whose name starts with `name`. */
export type CompanyQuery
  = | { country: CompanyLookupCountry, number: string, name?: undefined }
    | { country: CompanyLookupCountry, name: string, number?: undefined }

/**
 * Context of the `forms:company:lookup` hook, called before the configured driver. Set `ctx.results` to answer (override);
 * call `ctx.driver()` for the built-in driver's (cached) answer to enrich it. Left `undefined` the driver answers.
 */
export type CompanyLookupContext = {
  event: H3Event
  query: CompanyQuery
  /** The answer of the country's driver (`[]` for `custom`). Cached for 24 hours. */
  driver: () => Promise<Company[]>
  results: Company[] | undefined
}

export type DeliveredContext = {
  submissionId: string | null
  formSlug: string
  status: 'delivered' | 'failed'
  error?: string
}

// --- API DTOs -----------------------------------------------------------------------------------

export type PublicFormDto = {
  id: string
  slug: string
  name: string
  version: number
  /** The definition without `delivery` (recipients are never public). */
  definition: Omit<FormDefinition, 'delivery'>
}

export type FormAccessTokenDto = {
  id: string
  name: string
  /** First characters of the token, to recognise it; the token itself is shown once on creation. */
  prefix: string
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

export type CreatedFormAccessTokenDto = FormAccessTokenDto & { token: string }

export type FormPasswordStatusDto = { set: boolean }

/** Where a captcha secret key comes from: the form's encrypted secret, the environment/config, or nowhere. */
export type SecretSource = 'form' | 'env' | 'unset'

/** Which per-form secrets are set. Names only: values are write-only and never leave the server. */
export type FormSecretsDto = {
  /** Names of the secrets stored for this form. */
  keys: string[]
  /** Per captcha provider, which secret key a submission would use. */
  captcha: Record<CaptchaProvider, { source: SecretSource }>
  /** The stored secrets cannot be decrypted (the encryption key changed); set them again. */
  unreadable: boolean
}

/** What the public page needs to decide between the form, a gate and "not found". Never contains secrets. */
export type FormAccessInfoDto = {
  slug: string
  name: string
  access: FormAccess
  signedIn: boolean
  /** False outside the schedule: the page shows a "closed" notice instead of the form. */
  open: boolean
  /** Next moment the form opens (ISO), when it is closed and will open again. */
  opensAt?: string | null
}

export type FormSummaryDto = {
  id: string
  slug: string
  name: string
  type: FormType
  status: FormStatus
  version: number
  storage: FormStorage
  mode: FormMode
  submissionCount: number
  /** Defined in nuxt.config (`forms.managed`): read-only in the admin, duplicate it to edit. */
  managed: boolean
  updatedAt: string
}

/** A form as `FormSelectField` offers it; a module's own list of forms (its `items`) has this shape. */
export type FormOption = {
  id: string
  slug: string
  name: string
  /** Shown as a badge; missing for a value that could not be looked up. */
  status?: FormStatus | (string & {})
}

export type FormAdminDto = {
  id: string
  slug: string
  name: string
  type: FormType
  status: FormStatus
  version: number
  definition: FormDefinition
  /** Stored submissions; only set when the form is fetched on its own. Can be above 0 even when storage is now `none`. */
  submissionCount?: number
  /** Defined in nuxt.config (`forms.managed`): read-only in the admin, duplicate it to edit. */
  managed: boolean
  createdAt: string
  updatedAt: string
}

export type SubmissionSummaryDto = {
  id: string
  createdAt: string
  locale: string
  userId: number | null
  deliveryStatus: DeliveryStatus
  /** First few answers as `label: value`, for the list view. */
  preview: { label: string, value: string }[]
}

export type SubmissionFileDto = {
  id: string
  fieldKey: string
  filename: string
  contentType: string
  size: number
}

export type SubmissionDto = {
  id: string
  formId: string
  formSlug: string
  formVersion: number
  definition: FormDefinition
  answers: Record<string, unknown>
  files: SubmissionFileDto[]
  locale: string
  userId: number | null
  deliveryStatus: DeliveryStatus
  deliveryError: string | null
  createdAt: string
}

/** The outcome of `POST /api/admin/forms/submissions/:id/redeliver`. */
export type SubmissionDeliveryDto = {
  deliveryStatus: DeliveryStatus
  deliveryError: string | null
}

/** The outcome of `POST /api/admin/forms/import`: slugs that were inserted, and slugs skipped because they exist. */
export type FormImportResultDto = { inserted: string[], skipped: string[] }

/**
 * New submissions for the admin dashboard (`GET /api/admin/forms/summary`), over the forms the caller manages: the last
 * `days` days against the `days` before, the busiest forms, and the submissions whose delivery failed.
 */
export type FormsAdminSummaryDto = {
  days: number
  /** Submissions of the last `days` days. */
  submissions: number
  /** Submissions of the `days` days before that. */
  previous: number
  /** The forms with the most submissions in the last `days` days, at most three, the busiest first. */
  forms: Array<{ id: string, name: string, count: number }>
  /** Submissions whose delivery failed (any age), and the forms they are on. */
  failed: number
  failedForms: Array<{ id: string, count: number }>
}

/** One page of a paginated admin list (`GET /api/admin/forms`, `GET /api/admin/forms/:id/submissions`). */
export type FormsPage<T> = { items: T[], total: number, page: number, pageSize: number }

export type SubmitResponse = { ok: true, id: string | null }

/** Descriptor of a picked/uploaded file, as validated on both client and server. */
export type FileDescriptor = { name: string, size: number, type: string }
