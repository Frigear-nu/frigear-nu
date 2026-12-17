import { describe, expect, it } from 'vitest'
import {
  changeMode, collapseTranslated, emailFieldKeys, patchEmailDelivery, routableFields, setEmailRecipients, setRoute, setRouteField, setStorage, setDrafts, storageWarnings, createField, pruneReferences, createStep, insertField, insertStep, dropIndex, expandTranslated, duplicateField, formDefinitionSchema, resolveAccess, setAccess, moveField, moveStep, removeField, removeStep, renameFieldKey, uniqueFieldKey, writeTranslated, lookupFillFields, setLookup,
} from '../../src/runtime/utils'
import { describeIssuePath, duplicateRepeatField } from '../../src/runtime/utils/builder'
import type { FormDefinition } from '../../src/types'

const base = (): FormDefinition => ({
  mode: 'stepped',
  storage: 'db',
  steps: [
    { id: 'a', fields: [{ key: 'one', type: 'text' }, { key: 'two', type: 'text' }, { key: 'three', type: 'text' }] },
    { id: 'b', fields: [{ key: 'four', type: 'text', showIf: { field: 'one', op: 'truthy' } }] },
  ],
})
const keys = (definition: FormDefinition) => definition.steps.map(step => step.fields.map(field => field.key))

describe('captcha field in the builder', () => {
  it('is created with the turnstile provider, no label and not as a condition source', () => {
    const field = createField(base(), 'captcha')
    expect(field).toEqual({ key: 'captcha', type: 'captcha', captcha: { provider: 'turnstile' } })
  })

  it('pruneReferences drops conditions pointing at a captcha field', () => {
    const definition: FormDefinition = { mode: 'single', storage: 'db', steps: [{ id: 'a', fields: [
      { key: 'human', type: 'captcha' },
      { key: 'x', type: 'text', showIf: { field: 'human', op: 'notEmpty' } },
    ] }] }
    expect(pruneReferences(definition).steps[0]!.fields[1]!.showIf).toBeUndefined()
  })
})

describe('moveField', () => {
  it('reorders inside a step, honouring the drop slot adjustment', () => {
    const from = { step: 0, index: 0 }
    // Dropping "one" in the gap before "three" (slot 2) lands it after "two".
    const moved = moveField(base(), from, { step: 0, index: dropIndex(from, { step: 0, index: 2 }) })
    expect(keys(moved)[0]).toEqual(['two', 'one', 'three'])
  })

  it('moves upwards without adjustment', () => {
    const from = { step: 0, index: 2 }
    expect(keys(moveField(base(), from, { step: 0, index: dropIndex(from, { step: 0, index: 0 }) }))[0]).toEqual(['three', 'one', 'two'])
  })

  it('moves across steps and does not mutate the input', () => {
    const definition = base()
    const moved = moveField(definition, { step: 0, index: 1 }, { step: 1, index: 0 })
    expect(keys(moved)).toEqual([['one', 'three'], ['two', 'four']])
    expect(keys(definition)).toEqual([['one', 'two', 'three'], ['four']])
  })

  it('ignores an invalid source or target', () => {
    const definition = base()
    expect(moveField(definition, { step: 5, index: 0 }, { step: 0, index: 0 })).toBe(definition)
    expect(moveField(definition, { step: 0, index: 0 }, { step: 9, index: 0 })).toBe(definition)
  })
})

describe('steps', () => {
  it('moves steps', () => {
    expect(moveStep(base(), 0, 1).steps.map(step => step.id)).toEqual(['b', 'a'])
  })

  it('removes a step, optionally keeping its fields, and prunes conditions that lost their field', () => {
    const kept = removeStep(base(), 0, { keepFields: true })
    expect(kept.steps).toHaveLength(1)
    const dropped = removeStep(base(), 0)
    expect(dropped.steps[0]!.fields[0]!.showIf).toBeUndefined()
    expect(removeStep(removeStep(base(), 0), 0).steps).toHaveLength(1)
  })

  it('merges into one step when switching to single', () => {
    const single = changeMode(base(), 'single')
    expect(single.steps).toHaveLength(1)
    expect(keys(single)[0]).toEqual(['one', 'two', 'three', 'four'])
    expect(formDefinitionSchema.safeParse(single).success).toBe(true)
  })
})

describe('field creation', () => {
  it('generates unique, valid keys', () => {
    const definition = base()
    expect(uniqueFieldKey(definition, 'one')).toBe('one_2')
    expect(uniqueFieldKey(definition, '1 bad key!')).toBe('bad_key')
  })

  it('creates fields that satisfy the schema', () => {
    for (const type of ['text', 'select', 'radio', 'markdown', 'email'] as const) {
      const definition = base()
      definition.steps[0]!.fields.push(createField(definition, type))
      expect(formDefinitionSchema.safeParse(definition).success, type).toBe(true)
    }
  })

  it('duplicates with a fresh key and without the condition', () => {
    const copy = duplicateField(base(), { step: 1, index: 0 })
    expect(keys(copy)[1]).toEqual(['four', 'four_2'])
    expect(copy.steps[1]!.fields[1]!.showIf).toBeUndefined()
  })
})

describe('writeTranslated', () => {
  it('keeps strings plain and other locales intact', () => {
    expect(writeTranslated('Hi', 'en', 'Hello')).toBe('Hello')
    expect(writeTranslated({ en: 'Hi', da: 'Hej' }, 'da', 'Hejsa')).toEqual({ en: 'Hi', da: 'Hejsa' })
    expect(writeTranslated({ en: 'Hi' }, 'en', '')).toBeUndefined()
  })
})

describe('expand/collapse translated', () => {
  it('turns a plain string into a map for the current locale and back', () => {
    expect(expandTranslated('Hello', 'en')).toEqual({ en: 'Hello' })
    expect(expandTranslated('', 'en')).toBeUndefined()
    expect(expandTranslated({ en: 'Hi' }, 'da')).toEqual({ en: 'Hi' })
    expect(collapseTranslated({ en: 'Hi', da: 'Hej' }, 'da')).toBe('Hej')
    expect(collapseTranslated({ da: 'Hej' }, 'en')).toBe('Hej')
    expect(collapseTranslated('Plain', 'da')).toBe('Plain')
  })
})

describe('delivery settings', () => {
  const withEmail = () => setEmailRecipients(base(), [' a@x.test ', 'a@x.test', 'b@x.test', ''])

  it('sets de-duplicated recipients and removes delivery when emptied', () => {
    expect(withEmail().delivery?.email?.to).toEqual(['a@x.test', 'b@x.test'])
    expect(setEmailRecipients(withEmail(), []).delivery).toBeUndefined()
  })

  it('keeps subject and reply-to when recipients change, drops them with the delivery', () => {
    const def = patchEmailDelivery({ ...withEmail(), steps: [{ id: 'a', fields: [{ key: 'mail', type: 'email' }] }] }, { subject: 'Hi', replyToField: 'mail' })
    expect(setEmailRecipients(def, ['c@x.test']).delivery?.email).toEqual({ to: ['c@x.test'], subject: 'Hi', replyToField: 'mail' })
    expect(setEmailRecipients(def, []).delivery).toBeUndefined()
    expect(patchEmailDelivery(def, { subject: undefined }).delivery?.email?.subject).toBeUndefined()
  })

  it('ignores patches without recipients', () => {
    expect(patchEmailDelivery(base(), { subject: 'Hi' })).toEqual(base())
  })

  it('manages routes and validates against the schema', () => {
    const def: FormDefinition = { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [
      { key: 'mail', type: 'email' },
      { key: 'topic', type: 'select', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
    ] }] }
    expect(emailFieldKeys(def)).toEqual(['mail'])
    expect(routableFields(def).map(field => field.key)).toEqual(['topic'])

    let next = setRouteField(setEmailRecipients(def, ['x@x.test']), 'topic')
    next = setRoute(next, 'a', ['a@x.test'])
    next = setRoute(next, 'b', ['b@x.test'])
    expect(next.delivery?.email?.routes).toEqual({ field: 'topic', to: { a: ['a@x.test'], b: ['b@x.test'] } })
    expect(formDefinitionSchema.safeParse(next).success).toBe(true)
    expect(setRoute(next, 'b', []).delivery?.email?.routes?.to).toEqual({ a: ['a@x.test'] })
    expect(setRouteField(next, 'topic').delivery?.email?.routes?.to.a).toEqual(['a@x.test'])
    expect(setRouteField(next, undefined).delivery?.email?.routes).toBeUndefined()
  })
})

describe('storage settings', () => {
  it('switches storage and warns about files and lost answers', () => {
    const files: FormDefinition = { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [{ key: 'f', type: 'file' }] }] }
    expect(storageWarnings(files)).toEqual({ files: false, lost: false })
    const none = setStorage(files, 'none')
    expect(storageWarnings(none)).toEqual({ files: true, lost: true })
    expect(storageWarnings(setEmailRecipients(none, ['a@x.test']))).toEqual({ files: true, lost: false })
    expect(setStorage(files, 'db')).toBe(files)
  })

  it('turns saved progress off and back on, leaving the default out', () => {
    const form: FormDefinition = { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [] }], submit: { label: 'Send' } }
    const off = setDrafts(form, false)
    expect(off.submit).toEqual({ label: 'Send', drafts: false })
    expect(formDefinitionSchema.safeParse(off).success).toBe(true)
    expect(setDrafts(off, true).submit).toEqual({ label: 'Send' })
    expect(setDrafts(setDrafts({ ...form, submit: undefined }, false), true).submit).toBeUndefined()
  })
})

describe('insertField / insertStep', () => {
  it('inserts a field at the exact index, top, middle and bottom', () => {
    const d = base()
    const f = (key: string) => ({ key, type: 'text' as const })
    expect(keys(insertField(d, { step: 0, index: 0 }, f('x')))[0]).toEqual(['x', 'one', 'two', 'three'])
    expect(keys(insertField(d, { step: 0, index: 2 }, f('x')))[0]).toEqual(['one', 'two', 'x', 'three'])
    expect(keys(insertField(d, { step: 1, index: 99 }, f('x')))[1]).toEqual(['four', 'x'])
    expect(insertField(d, { step: 5, index: 0 }, f('x'))).toBe(d)
  })

  it('inserts a step before an index without touching the others', () => {
    const d = base()
    const next = insertStep(d, 1, createStep(d))
    expect(next.steps.map(s => s.id)).toEqual(['a', 'step_3', 'b'].map((id, i) => i === 1 ? next.steps[1]!.id : id))
    expect(next.steps[1]!.fields).toEqual([])
    expect(insertStep(d, 99, createStep(d)).steps).toHaveLength(3)
  })
})

describe('form access', () => {
  it('defaults to open web access and keeps older definitions valid', () => {
    expect(resolveAccess(base())).toEqual({ availability: 'web', auth: 'none' })
    expect(formDefinitionSchema.parse(base()).access).toBeUndefined()
    expect(formDefinitionSchema.parse({ ...base(), access: { auth: 'password' } }).access).toEqual({ availability: 'web', auth: 'password' })
  })

  it('setAccess forces API only for token auth and rejects other token combinations', () => {
    expect(setAccess(base(), { auth: 'token' }).access).toEqual({ availability: 'api', auth: 'token' })
    expect(setAccess(base(), { auth: 'user' }).access).toEqual({ availability: 'web', auth: 'user' })
    const bad = formDefinitionSchema.safeParse({ ...base(), access: { availability: 'web', auth: 'token' } })
    expect(bad.success).toBe(false)
    expect(formDefinitionSchema.safeParse({ ...base(), access: { availability: 'api', auth: 'token' } }).success).toBe(true)
    expect(formDefinitionSchema.safeParse({ ...base(), access: { availability: 'api', auth: 'nope' } }).success).toBe(false)
  })
})

describe('renaming and deleting fields keeps references valid', () => {
  const routed = (): FormDefinition => ({
    mode: 'single',
    storage: 'db',
    delivery: { email: { to: ['a@example.com'], replyToField: 'mail', routes: { field: 'select', to: { x: ['b@example.com'] } } } },
    submit: { allowResubmit: { keep: ['select'] } },
    steps: [{
      id: 'main',
      fields: [
        { key: 'select', type: 'select', options: [{ value: 'x', label: 'X' }] },
        { key: 'mail', type: 'email' },
        { key: 'other', type: 'text', showIf: { field: 'select', op: 'eq', value: 'x' } },
      ],
    }],
  }) as FormDefinition

  it('rewrites routes, reply-to, resubmit and showIf when a key is renamed', () => {
    const renamed = renameFieldKey(renameFieldKey(routed(), { step: 0, index: 0 }, 'department'), { step: 0, index: 1 }, 'email')
    expect(renamed.steps[0]!.fields.map(f => f.key)).toEqual(['department', 'email', 'other'])
    expect(renamed.delivery?.email?.routes?.field).toBe('department')
    expect(renamed.delivery?.email?.replyToField).toBe('email')
    expect(renamed.submit?.allowResubmit?.keep).toEqual(['department'])
    expect(renamed.steps[0]!.fields[2]!.showIf?.field).toBe('department')
    expect(formDefinitionSchema.safeParse(renamed).success).toBe(true)
  })

  it('drops routes, reply-to, resubmit and showIf that pointed at a deleted field', () => {
    const removed = removeField(removeField(routed(), { step: 0, index: 1 }), { step: 0, index: 0 })
    expect(removed.delivery?.email?.routes).toBeUndefined()
    expect(removed.delivery?.email?.replyToField).toBeUndefined()
    expect(removed.submit?.allowResubmit?.keep).toEqual([])
    expect(removed.steps[0]!.fields[0]!.showIf).toBeUndefined()
    expect(formDefinitionSchema.safeParse(removed).success).toBe(true)
  })
})

describe('repeatable group helpers', () => {
  const group = (): FormDefinition => ({
    mode: 'single',
    storage: 'db',
    steps: [{ id: 'main', fields: [
      { key: 'intro', type: 'text' },
      { key: 'team', type: 'repeat', label: 'Team', repeat: { fields: [{ key: 'name', type: 'text' }, { key: 'email', type: 'email' }] } },
    ] }],
  })

  it('duplicates a group field right below it with a key unused in the group', () => {
    const fields = group().steps[0]!.fields[1]!.repeat!.fields
    const once = duplicateRepeatField(fields, 0)
    expect(once.map(field => field.key)).toEqual(['name', 'name_2', 'email'])
    expect(duplicateRepeatField(once, 0).map(field => field.key)).toEqual(['name', 'name_3', 'name_2', 'email'])
    expect(duplicateRepeatField(fields, 5)).toEqual(fields)
  })

  it('resolves issue paths to the step, field and group field they name', () => {
    const form = group()
    const team = form.steps[0]!.fields[1]
    expect(describeIssuePath(form, [])).toEqual({ rest: [] })
    expect(describeIssuePath(form, ['delivery', 'email'])).toEqual({ rest: ['delivery', 'email'] })
    expect(describeIssuePath(form, ['steps', 0, 'title'])).toEqual({ step: 0, rest: ['title'] })
    expect(describeIssuePath(form, ['steps', 0, 'fields', 1, 'repeat', 'fields'])).toEqual({ step: 0, at: { step: 0, index: 1 }, field: team, rest: ['repeat', 'fields'] })
    expect(describeIssuePath(form, ['steps', 0, 'fields', 1, 'repeat', 'fields', 1, 'key'])).toEqual({
      step: 0, at: { step: 0, index: 1 }, field: team, child: team!.repeat!.fields[1], rest: ['key'],
    })
    expect(describeIssuePath(form, ['steps', 0, 'fields', 9, 'key'])).toEqual({ step: 0, rest: ['fields', 9, 'key'] })
    expect(describeIssuePath(form, ['steps', 3, 'id'])).toEqual({ rest: ['steps', 3, 'id'] })
  })
})

describe('company lookup', () => {
  it('offers the other top-level text and textarea fields as fill targets', () => {
    const form: FormDefinition = {
      mode: 'stepped',
      storage: 'db',
      steps: [
        { id: 'a', fields: [{ key: 'cvr', type: 'text' }, { key: 'name', type: 'text' }, { key: 'mail', type: 'email' }] },
        { id: 'b', fields: [{ key: 'notes', type: 'textarea' }, { key: 'group', type: 'repeat', repeat: { fields: [{ key: 'inner', type: 'text' }] } }] },
      ],
    }
    expect(lookupFillFields(form, 'cvr').map(field => field.key)).toEqual(['name', 'notes'])
  })

  it('turns a lookup on and off and keeps the fills when the country changes', () => {
    const on = setLookup(undefined, { country: 'DK' })
    expect(on).toEqual({ type: 'company', country: 'DK' })
    const filled = setLookup(on, { fill: 'name', key: 'company' })
    expect(setLookup(filled, { country: 'NO' })).toEqual({ type: 'company', country: 'NO', fill: { name: 'company' } })
    expect(setLookup(filled, { country: null })).toBeUndefined()
  })

  it('drops cleared fills and an empty fill object', () => {
    const lookup = { type: 'company' as const, country: 'DK' as const, fill: { name: 'company', city: 'city' } }
    expect(setLookup(lookup, { fill: 'city', key: undefined })).toEqual({ type: 'company', country: 'DK', fill: { name: 'company' } })
    expect(setLookup({ ...lookup, fill: { name: 'company' } }, { fill: 'name', key: undefined })).toEqual({ type: 'company', country: 'DK' })
    expect(setLookup(undefined, { fill: 'name', key: 'company' })).toBeUndefined()
  })
})
