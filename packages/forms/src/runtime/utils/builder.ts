import type { CompanyLookupCountry, FieldLookup, FieldType, FormAccess, FormDefinition, FormDelivery, FormStorage, FormField, FormStep, RepeatField } from '../../types'

/** Where a field sits in a definition. */
export type FieldPosition = { step: number, index: number }

/** Field types in the order the builder palette lists them. */
export const fieldTypes: FieldType[] = ['text', 'textarea', 'email', 'tel', 'number', 'date', 'select', 'radio', 'checkbox', 'repeat', 'file', 'markdown', 'captcha']

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max))

/** Moves an item inside an array (returns a new array). `to` is the index in the resulting array. */
export function arrayMove<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items]
  if (from < 0 || from >= next.length) return next
  const [item] = next.splice(from, 1)
  next.splice(clamp(to, next.length), 0, item!)
  return next
}

/**
 * Moves a field to another position, possibly into another step. `to.index` is the index in the
 * target step *after* the field was taken out of its old place, which is what a drop indicator
 * "between two rows" naturally yields once adjusted by `dropIndex`.
 */
export function moveField(definition: FormDefinition, from: FieldPosition, to: FieldPosition): FormDefinition {
  const source = definition.steps[from.step]?.fields[from.index]
  if (!source || !definition.steps[to.step]) return definition

  const steps = definition.steps.map(step => ({ ...step, fields: [...step.fields] }))
  steps[from.step]!.fields.splice(from.index, 1)
  steps[to.step]!.fields.splice(clamp(to.index, steps[to.step]!.fields.length), 0, source)
  return { ...definition, steps }
}

/**
 * The insertion index to hand to `moveField` for a drop "before the row at `slot`" (a gap number
 * counted in the target step *before* removal): dragging downwards inside the same step shifts
 * everything above the slot up by one.
 */
export function dropIndex(from: FieldPosition | undefined, to: FieldPosition): number {
  return from && from.step === to.step && from.index < to.index ? to.index - 1 : to.index
}

export function moveStep(definition: FormDefinition, from: number, to: number): FormDefinition {
  return { ...definition, steps: arrayMove(definition.steps, from, to) }
}

export function insertField(definition: FormDefinition, at: FieldPosition, field: FormField): FormDefinition {
  if (!definition.steps[at.step]) return definition
  const steps = definition.steps.map(step => ({ ...step, fields: [...step.fields] }))
  steps[at.step]!.fields.splice(clamp(at.index, steps[at.step]!.fields.length), 0, field)
  return { ...definition, steps }
}

export function removeField(definition: FormDefinition, at: FieldPosition): FormDefinition {
  if (!definition.steps[at.step]?.fields[at.index]) return definition
  const steps = definition.steps.map(step => ({ ...step, fields: [...step.fields] }))
  steps[at.step]!.fields.splice(at.index, 1)
  return pruneReferences({ ...definition, steps })
}

export function updateField(definition: FormDefinition, at: FieldPosition, patch: Partial<FormField>): FormDefinition {
  if (!definition.steps[at.step]?.fields[at.index]) return definition
  const steps = definition.steps.map((step, stepIndex) => stepIndex === at.step
    ? { ...step, fields: step.fields.map((field, index) => index === at.index ? { ...field, ...patch } : field) }
    : step)
  return { ...definition, steps }
}

export function updateStep(definition: FormDefinition, index: number, patch: Partial<FormStep>): FormDefinition {
  if (!definition.steps[index]) return definition
  return { ...definition, steps: definition.steps.map((step, i) => i === index ? { ...step, ...patch } : step) }
}

/** Every field key of the definition (markdown blocks included). */
export function allFieldKeys(definition: FormDefinition): Set<string> {
  return new Set(definition.steps.flatMap(step => step.fields.map(field => field.key)))
}

/** Fields a company lookup on the field `key` may fill: the other top-level `text` and `textarea` fields of the form. */
export function lookupFillFields(definition: FormDefinition, key: string): FormField[] {
  return definition.steps.flatMap(step => step.fields.filter(field => field.key !== key && (field.type === 'text' || field.type === 'textarea')))
}

/**
 * The next `lookup` of a field: `country: null` turns it off, a country turns it on (keeping the fills), and `fill`
 * sets or clears (`undefined`) one fill target. Empty fills are dropped.
 */
export function setLookup(
  current: FieldLookup | undefined,
  patch: { country: CompanyLookupCountry | null } | { fill: keyof NonNullable<FieldLookup['fill']>, key: string | undefined },
): FieldLookup | undefined {
  if ('country' in patch) return patch.country ? { ...current, type: 'company', country: patch.country } : undefined
  if (!current) return undefined
  const fill = Object.fromEntries(Object.entries({ ...current.fill, [patch.fill]: patch.key }).filter(([, key]) => key))
  const { fill: _old, ...rest } = current
  return Object.keys(fill).length ? { ...rest, fill } : rest
}

function uniqueName(taken: Set<string>, base: string, separator: string): string {
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}${separator}${n}`)) n++
  return `${base}${separator}${n}`
}

/** A field key that is valid and not used yet, e.g. `text`, `text_2`, `text_3`. */
export function uniqueFieldKey(definition: FormDefinition, base: string): string {
  const clean = base.replace(/\W+/g, '_').replace(/^[^a-z]+/i, '').replace(/_+$/, '') || 'field'
  return uniqueName(allFieldKeys(definition), clean, '_')
}

export function uniqueStepId(definition: FormDefinition, base = 'step'): string {
  return uniqueName(new Set(definition.steps.map(step => step.id)), base, '-')
}

/** A new field of the given type with sensible defaults. */
export function createField(definition: FormDefinition, type: FieldType): FormField {
  return fieldDefaults(uniqueFieldKey(definition, type), type)
}

function fieldDefaults<T extends FieldType>(key: string, type: T): FormField & { type: T } {
  const field: FormField & { type: T } = { key, type }
  if (type === 'markdown') field.content = 'Text'
  else if (type !== 'captcha') field.label = 'Untitled'
  if (type === 'select' || type === 'radio') {
    field.options = [{ value: 'option_1', label: 'Option 1' }, { value: 'option_2', label: 'Option 2' }]
  }
  if (type === 'email') field.autocomplete = 'email'
  if (type === 'tel') field.autocomplete = 'tel'
  if (type === 'captcha') field.captcha = { provider: 'turnstile' }
  if (type === 'repeat') field.repeat = { fields: [createRepeatField([], 'text')] }
  return field
}

export function createRepeatField(fields: readonly RepeatField[], type: RepeatField['type']): RepeatField {
  const key = uniqueName(new Set(fields.map(field => field.key)), type, '_')
  return fieldDefaults(key, type)
}

export function createStep(definition: FormDefinition): FormStep {
  const id = uniqueStepId(definition)
  return { id, title: `Step ${definition.steps.length + 1}`, fields: [] }
}

/** Inserts a step before `index` (the end when out of range). */
export function insertStep(definition: FormDefinition, index: number, step: FormStep): FormDefinition {
  const steps = [...definition.steps]
  steps.splice(clamp(index, steps.length), 0, step)
  return { ...definition, steps }
}

export function duplicateField(definition: FormDefinition, at: FieldPosition): FormDefinition {
  const field = definition.steps[at.step]?.fields[at.index]
  if (!field) return definition
  const copy = structuredClone(field)
  copy.key = uniqueFieldKey(definition, field.key)
  delete copy.showIf
  return insertField(definition, { step: at.step, index: at.index + 1 }, copy)
}

/**
 * Changes the key of a field and rewrites everything that points at the old key (`showIf` of fields and steps,
 * the email route field, the reply-to field and `allowResubmit.keep`), so renaming never leaves a dangling reference.
 */
export function renameFieldKey(definition: FormDefinition, at: FieldPosition, key: string): FormDefinition {
  const current = definition.steps[at.step]?.fields[at.index]
  if (!current || current.key === key) return definition
  const from = current.key
  const retarget = <T extends { showIf?: { field: string } }>(item: T): T =>
    item.showIf?.field === from ? { ...item, showIf: { ...item.showIf, field: key } } : item
  const retargetLookup = (field: FormField): FormField => field.lookup?.fill && Object.values(field.lookup.fill).includes(from)
    ? { ...field, lookup: { ...field.lookup, fill: Object.fromEntries(Object.entries(field.lookup.fill).map(([part, target]) => [part, target === from ? key : target])) } }
    : field

  const steps = definition.steps.map((step, stepIndex) => ({
    ...retarget(step),
    fields: step.fields.map((field, index) => stepIndex === at.step && index === at.index
      ? { ...retargetLookup(retarget(field)), key }
      : retargetLookup(retarget(field))),
  }))
  const next: FormDefinition = { ...definition, steps }

  const email = definition.delivery?.email
  if (email) {
    next.delivery = {
      ...definition.delivery,
      email: {
        ...email,
        ...(email.routes?.field === from ? { routes: { ...email.routes, field: key } } : {}),
        ...(email.replyToField === from ? { replyToField: key } : {}),
      },
    }
  }
  const resubmit = definition.submit?.allowResubmit
  if (resubmit?.keep.includes(from)) {
    next.submit = { ...definition.submit, allowResubmit: { keep: resubmit.keep.map(entry => entry === from ? key : entry) } }
  }
  return next
}

/** Removes `showIf`s, lookup fills, routes, reply-to and `keep` entries that point at a field that no longer exists. */
export function pruneReferences(definition: FormDefinition): FormDefinition {
  const keys = allFieldKeys(definition)
  const seen = new Set<string>()
  const ok = (condition: { field: string } | undefined) => !condition || seen.has(condition.field)

  const steps = definition.steps.map((step) => {
    const stepOk = ok(step.showIf)
    const fields = step.fields.map((field) => {
      const keep = ok(field.showIf)
      if (field.type !== 'markdown' && field.type !== 'captcha') seen.add(field.key)
      const fill = field.lookup?.fill
      const pruned = fill && Object.values(fill).some(target => target && !keys.has(target))
        ? { ...field, lookup: { ...field.lookup!, fill: Object.fromEntries(Object.entries(fill).filter(([, target]) => target && keys.has(target))) } }
        : field
      if (keep) return pruned
      const { showIf: _dropped, ...rest } = pruned
      return rest
    })
    if (stepOk) return { ...step, fields }
    const { showIf: _dropped, ...rest } = step
    return { ...rest, fields }
  })

  const next: FormDefinition = { ...definition, steps }
  const email = definition.delivery?.email
  if (email) {
    const { routes, replyToField, ...rest } = email
    next.delivery = {
      ...definition.delivery,
      email: {
        ...rest,
        ...(routes && seen.has(routes.field) ? { routes } : {}),
        ...(replyToField && keys.has(replyToField) ? { replyToField } : {}),
      },
    }
  }
  const resubmit = definition.submit?.allowResubmit
  if (resubmit) next.submit = { ...definition.submit, allowResubmit: { keep: resubmit.keep.filter(key => keys.has(key)) } }
  return next
}

/** Switching to `single` merges every step into one; switching to `stepped` keeps the steps as they are. */
export function changeMode(definition: FormDefinition, mode: FormDefinition['mode']): FormDefinition {
  if (mode === definition.mode) return definition
  if (mode === 'stepped') return { ...definition, mode }
  const first = definition.steps[0] ?? { id: 'main', fields: [] }
  const { showIf: _dropped, ...rest } = first
  return pruneReferences({ ...definition, mode, steps: [{ ...rest, fields: definition.steps.flatMap(step => step.fields) }] })
}

/** Deletes a step; its fields move to the previous step (or the next one) so no answer field is lost silently. */
export function removeStep(definition: FormDefinition, index: number, { keepFields = false } = {}): FormDefinition {
  if (definition.steps.length <= 1 || !definition.steps[index]) return definition
  const removed = definition.steps[index]!
  const steps = definition.steps.filter((_, i) => i !== index).map(step => ({ ...step, fields: [...step.fields] }))
  if (keepFields) steps[Math.max(0, index - 1)]!.fields.push(...removed.fields)
  return pruneReferences({ ...definition, steps })
}

type EmailDelivery = NonNullable<FormDelivery['email']>

const cleanAddresses = (to: readonly string[]) => [...new Set(to.map(address => address.trim()).filter(Boolean))]

/** Replaces `delivery.email`; `undefined` removes it (and an emptied `delivery`). */
function withEmail(definition: FormDefinition, email: EmailDelivery | undefined): FormDefinition {
  const { delivery: _dropped, ...rest } = definition
  const delivery = { ...definition.delivery }
  if (email) delivery.email = email
  else delete delivery.email
  return Object.keys(delivery).length ? { ...rest, delivery } : rest
}

/** Sets the default recipients. An empty list switches email delivery off and drops its subject, body, reply-to and routes. */
export function setEmailRecipients(definition: FormDefinition, to: readonly string[]): FormDefinition {
  const addresses = cleanAddresses(to)
  if (!addresses.length) return withEmail(definition, undefined)
  return withEmail(definition, { ...definition.delivery?.email, to: addresses })
}

/** Patches subject / reply-to of an existing email delivery (no-op without recipients); `undefined` values are removed. */
export function patchEmailDelivery(definition: FormDefinition, patch: Partial<Pick<EmailDelivery, 'subject' | 'body' | 'replyToField'>>): FormDefinition {
  const email = definition.delivery?.email
  if (!email) return definition
  const merged = { ...email, ...patch }
  const { subject, body, replyToField, ...rest } = merged
  return withEmail(definition, { ...rest, ...(subject ? { subject } : {}), ...(body ? { body } : {}), ...(replyToField ? { replyToField } : {}) })
}

/** Chooses the field whose answer routes the email; `undefined` removes all routes. Switching the field starts with no routes. */
export function setRouteField(definition: FormDefinition, field: string | undefined): FormDefinition {
  const email = definition.delivery?.email
  if (!email) return definition
  const { routes, ...rest } = email
  if (!field) return withEmail(definition, rest)
  return withEmail(definition, { ...rest, routes: routes?.field === field ? routes : { field, to: {} } })
}

/** Sets the recipients for one answer value of the route field; an empty list removes that route. */
export function setRoute(definition: FormDefinition, value: string, to: readonly string[]): FormDefinition {
  const email = definition.delivery?.email
  if (!email?.routes) return definition
  const addresses = cleanAddresses(to)
  const routed = Object.fromEntries(Object.entries(email.routes.to).filter(([key]) => key !== value))
  if (addresses.length) routed[value] = addresses
  return withEmail(definition, { ...email, routes: { field: email.routes.field, to: routed } })
}

export function setStorage(definition: FormDefinition, storage: FormStorage): FormDefinition {
  return definition.storage === storage ? definition : { ...definition, storage }
}

/** Turns saved progress (answers kept in the visitor's browser) on or off. On is the default, so it drops the setting. */
export function setDrafts(definition: FormDefinition, enabled: boolean): FormDefinition {
  const { drafts: _drafts, ...submit } = definition.submit ?? {}
  const next = enabled ? submit : { ...submit, drafts: false }
  return { ...definition, submit: Object.keys(next).length ? next : undefined }
}

/** Sets who may use the form. Token access forces API-only (a token cannot be typed into a page). */
export function setAccess(definition: FormDefinition, patch: Partial<FormAccess>): FormDefinition {
  const next = { availability: 'web', auth: 'none', ...definition.access, ...patch } as FormAccess
  if (next.auth === 'token') next.availability = 'api'
  return { ...definition, access: next }
}

/** Problems of a storage choice: file fields cannot work without storage, and a form that neither stores nor emails loses its answers. */
export function storageWarnings(definition: FormDefinition): { files: boolean, lost: boolean } {
  if (definition.storage !== 'none') return { files: false, lost: false }
  return {
    files: definition.steps.some(step => step.fields.some(field =>
      field.type === 'file' || (field.type === 'repeat' && field.repeat?.fields.some(child => child.type === 'file')))),
    lost: !definition.delivery?.email,
  }
}

/** Email-type fields that can serve as the reply-to address. */
export function emailFieldKeys(definition: FormDefinition): string[] {
  return definition.steps.flatMap(step => step.fields.filter(field => field.type === 'email').map(field => field.key))
}

/** Select / radio fields whose answer can route the email. */
export function routableFields(definition: FormDefinition): FormField[] {
  return definition.steps.flatMap(step => step.fields.filter(field => (field.type === 'select' || field.type === 'radio') && field.options?.length))
}

/** A copy of a repeatable group's field, right below it, with a key not used in the group yet. */
export function duplicateRepeatField(fields: readonly RepeatField[], index: number): RepeatField[] {
  const field = fields[index]
  if (!field) return [...fields]
  const copy = { ...structuredClone(field), key: uniqueName(new Set(fields.map(entry => entry.key)), field.key, '_') }
  return [...fields.slice(0, index + 1), copy, ...fields.slice(index + 1)]
}

/** Where a problem in a definition sits, resolved from a validation issue path. */
export type IssueLocation = {
  /** Zero-based step, when the problem is inside one. */
  step?: number
  /** The field, when the problem is on (or inside) a field. */
  at?: FieldPosition
  field?: FormField
  /** A field of a repeatable group, when the problem is on one. */
  child?: RepeatField
  /** What is left of the path below the field (or step), e.g. `['repeat', 'fields']`. */
  rest: PropertyKey[]
}

/** Resolves a validation issue path (`steps.0.fields.2.repeat.fields.1.key`) to the step, field and group field it names. */
export function describeIssuePath(definition: FormDefinition, path: readonly PropertyKey[]): IssueLocation {
  if (path[0] !== 'steps' || typeof path[1] !== 'number' || !definition.steps[path[1]]) return { rest: [...path] }
  const step = path[1]
  if (path[2] !== 'fields' || typeof path[3] !== 'number') return { step, rest: path.slice(2) }
  const at = { step, index: path[3] }
  const field = definition.steps[step]!.fields[at.index]
  if (!field) return { step, rest: path.slice(2) }
  if (path[4] === 'repeat' && path[5] === 'fields' && typeof path[6] === 'number') {
    const child = field.repeat?.fields[path[6]]
    if (child) return { step, at, field, child, rest: path.slice(7) }
  }
  return { step, at, field, rest: path.slice(4) }
}
