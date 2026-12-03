import { describe, expect, it } from 'vitest'
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core'
import { schema } from '@nuxthub/db'
import { createSeedRandom, defineSeed, markedCondition } from '@frigear-nu/module-kit/seed'
import type { SeedDefinition } from '@frigear-nu/module-kit/seed'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import formsSeed from '../../src/runtime/server/seed'
import {
  SeedAnswersError,
  generateSeedAnswers,
  sampleFormDefinition,
  seedFormRow,
  seedFormsCleanup,
  seedSubmissionRow,
} from '../../src/runtime/seed'
import { buildFormSchema, parseFormDefinition, resolveVisibility } from '../../src/runtime/utils'
import type { FormDefinition } from '../../src/types'

const rng = (key: string | number) => createSeedRandom(`forms-test:${key}`)
const now = new Date('2027-03-01T00:00:00Z')

/** Every field type, all required (captcha and markdown included), with rules the generator has to respect. */
const everyType = parseFormDefinition({
  mode: 'single',
  storage: 'db',
  steps: [{
    id: 'main',
    fields: [
      { key: 'intro', type: 'markdown', content: 'Read this first.' },
      { key: 'fullName', type: 'text', required: true, validation: { minLength: 30, maxLength: 40 } },
      { key: 'email', type: 'email', required: true },
      { key: 'phone', type: 'tel', required: true },
      { key: 'mobile', type: 'tel', required: true, phone: { mode: 'country', countries: ['NO', 'SE'] } },
      { key: 'age', type: 'number', required: true, validation: { min: 18, max: 21 } },
      { key: 'about', type: 'textarea', required: true, validation: { maxLength: 25 } },
      { key: 'size', type: 'select', required: true, options: [{ value: 's', label: 'S' }, { value: 'm', label: 'M' }] },
      { key: 'shift', type: 'radio', required: true, options: [{ value: 'day', label: 'Day' }, { value: 'night', label: 'Night' }] },
      { key: 'terms', type: 'checkbox', required: true },
      { key: 'birthDate', type: 'date', required: true },
      { key: 'start', type: 'date', required: true },
      { key: 'photo', type: 'file', required: true, validation: { accept: ['image/*'], maxSize: 5_000 } },
      { key: 'papers', type: 'file', required: true, multiple: true, validation: { maxFiles: 2, accept: ['application/pdf'] } },
      { key: 'robot', type: 'captcha' },
    ],
  }],
})

/** Every condition operator, on fields and on a step. */
const conditional = parseFormDefinition({
  mode: 'stepped',
  storage: 'db',
  steps: [
    {
      id: 'one',
      fields: [
        { key: 'kind', type: 'radio', required: true, options: [{ value: 'person', label: 'Person' }, { value: 'org', label: 'Org' }] },
        { key: 'orgName', type: 'text', required: true, showIf: { field: 'kind', op: 'eq', value: 'org' } },
        { key: 'personNote', type: 'text', required: true, showIf: { field: 'kind', op: 'neq', value: 'org' } },
        { key: 'nickname', type: 'text' },
        { key: 'nicknameWhy', type: 'textarea', required: true, showIf: { field: 'nickname', op: 'notEmpty' } },
        { key: 'noNickname', type: 'checkbox', required: true, showIf: { field: 'nickname', op: 'empty' } },
        { key: 'pet', type: 'select', options: [{ value: 'cat', label: 'Cat' }, { value: 'dog', label: 'Dog' }, { value: 'none', label: 'None' }] },
        { key: 'petName', type: 'text', required: true, showIf: { field: 'pet', op: 'in', value: ['cat', 'dog'] } },
        { key: 'newsletter', type: 'checkbox' },
        { key: 'topics', type: 'text', required: true, showIf: { field: 'newsletter', op: 'truthy' } },
      ],
    },
    {
      id: 'org',
      showIf: { field: 'kind', op: 'eq', value: 'org' },
      fields: [{ key: 'vat', type: 'number', required: true, validation: { min: 1000, max: 9999 } }],
    },
  ],
})

/** The keys visible for these answers, as the renderer and the submit path see them. */
const visibleKeys = (definition: FormDefinition, answers: Record<string, unknown>) =>
  resolveVisibility(definition, answers).flatMap(step => step.fields).map(field => field.key)

describe('forms seed answers', () => {
  it('answers every field type with a value its validation accepts', () => {
    for (let seed = 0; seed < 20; seed++) {
      const answers = generateSeedAnswers(everyType, rng(seed), { now })
      expect(buildFormSchema(everyType, answers, { skipCaptcha: true }).safeParse(answers).success).toBe(true)

      expect(Object.keys(answers).sort()).toEqual(
        ['about', 'age', 'birthDate', 'email', 'fullName', 'mobile', 'papers', 'phone', 'photo', 'shift', 'size', 'start', 'terms'],
      )
      expect((answers.fullName as string).length).toBeGreaterThanOrEqual(30)
      expect((answers.fullName as string).length).toBeLessThanOrEqual(40)
      expect((answers.about as string).length).toBeLessThanOrEqual(25)
      expect(answers.email).toMatch(/@example\.test$/)
      expect(answers.phone).toMatch(/^0\d{7}$/)
      expect(answers.mobile).toMatch(/^\+(47|46)0\d{7}$/)
      expect(answers.age).toBeGreaterThanOrEqual(18)
      expect(answers.age).toBeLessThanOrEqual(21)
      expect(['s', 'm']).toContain(answers.size)
      expect(['day', 'night']).toContain(answers.shift)
      expect(answers.terms).toBe(true)
      expect(answers.birthDate).toMatch(/^19[6-9]\d-\d\d-\d\d$|^200\d-\d\d-\d\d$/)
      const start = Date.parse(answers.start as string)
      expect(start).toBeGreaterThanOrEqual(now.getTime() - 30 * 86_400_000)
      expect(start).toBeLessThanOrEqual(now.getTime() + 90 * 86_400_000)
      for (const file of answers.photo as Array<{ type: string, size: number, name: string }>) {
        expect(file.type).toMatch(/^image\//)
        expect(file.size).toBeLessThanOrEqual(5_000)
      }
      expect((answers.papers as unknown[]).length).toBeLessThanOrEqual(2)
      expect((answers.papers as Array<{ type: string }>).every(file => file.type === 'application/pdf')).toBe(true)
    }
  })

  it('is deterministic: the same seed gives the same answers, another seed others', () => {
    const a = generateSeedAnswers(conditional, rng('same'), { now })
    const b = generateSeedAnswers(conditional, rng('same'), { now })
    expect(b).toEqual(a)
    const runs = Array.from({ length: 10 }, (_, seed) => JSON.stringify(generateSeedAnswers(conditional, rng(seed), { now })))
    expect(new Set(runs).size).toBeGreaterThan(1)
  })

  it('answers only visible fields and reaches both sides of every condition', () => {
    const seen = new Set<string>()
    for (let seed = 0; seed < 60; seed++) {
      const answers = generateSeedAnswers(conditional, rng(seed), { now })
      const visible = visibleKeys(conditional, answers)
      for (const key of Object.keys(answers)) expect(visible).toContain(key)
      // Required visible fields are always answered.
      for (const key of ['kind', 'orgName', 'personNote', 'nicknameWhy', 'noNickname', 'petName', 'topics', 'vat']) {
        if (visible.includes(key)) expect(answers).toHaveProperty(key)
      }
      Object.keys(answers).forEach(key => seen.add(key))
    }
    // eq / neq, notEmpty / empty, in, truthy and the step condition each showed their field at least once.
    expect([...seen].sort()).toEqual(
      ['kind', 'newsletter', 'nickname', 'nicknameWhy', 'noNickname', 'orgName', 'personNote', 'pet', 'petName', 'topics', 'vat'],
    )
  })

  it('takes fixed answers from `values`, and they drive the conditions', () => {
    const org = generateSeedAnswers(conditional, rng(1), { now, values: { kind: 'org', nickname: undefined, pet: 'none' } })
    expect(org.kind).toBe('org')
    expect(org).toHaveProperty('orgName')
    expect(org).toHaveProperty('vat')
    expect(org).not.toHaveProperty('personNote')
    expect(org).not.toHaveProperty('nickname')
    expect(org.noNickname).toBe(true)
    expect(org).not.toHaveProperty('petName')

    const person = generateSeedAnswers(conditional, rng(1), { now, values: { kind: 'person', newsletter: true } })
    expect(person).not.toHaveProperty('vat')
    expect(person).toHaveProperty('personNote')
    expect(person).toHaveProperty('topics')
  })

  it('leaves optional fields empty with `fill: 0` and answers them all with `fill: 1`', () => {
    const empty = generateSeedAnswers(conditional, rng(3), { now, fill: 0, values: { kind: 'person' } })
    expect(Object.keys(empty).sort()).toEqual(['kind', 'noNickname', 'personNote'])
    const full = generateSeedAnswers(conditional, rng(3), { now, fill: 1, values: { kind: 'person' } })
    expect(full).toHaveProperty('nickname')
    expect(full).toHaveProperty('pet')
    expect(full).toHaveProperty('newsletter')
  })

  it('throws when the answers cannot be valid', () => {
    const patterned = parseFormDefinition({
      mode: 'single',
      storage: 'db',
      steps: [{ id: 'main', fields: [{ key: 'code', type: 'text', required: true, validation: { pattern: '^[A-Z]{3}-\\d{2}$' } }] }],
    })
    expect(() => generateSeedAnswers(patterned, rng(1))).toThrow(SeedAnswersError)
    expect(generateSeedAnswers(patterned, rng(1), { values: { code: 'ABC-12' } })).toEqual({ code: 'ABC-12' })
    expect(() => generateSeedAnswers(patterned, rng(1), { values: { code: 'nope' } })).toThrow(/code: The value has an invalid format/)
    // An optional patterned field is left empty.
    const optional = parseFormDefinition({ ...patterned, steps: [{ id: 'main', fields: [{ key: 'code', type: 'text', validation: { pattern: '^x$' } }] }] })
    expect(generateSeedAnswers(optional, rng(1), { fill: 1 })).toEqual({})
  })

  it('uses faker for the locale and the app phone range when given', async () => {
    const definition = sampleFormDefinition()
    let answers: Record<string, unknown> = {}
    const seed = defineSeed({
      name: 'consumer',
      tables: [],
      plan(ctx) {
        answers = ctx.services.forms.answers(definition, ctx.rng, {
          locale: 'da', now: ctx.now, faker: ctx.faker, phone: ctx.phone, fill: 1, values: { experience: 'some' },
        })
      },
    })
    await planSeed({
      seeds: [formsSeed as SeedDefinition, seed as SeedDefinition],
      config: { locales: ['da', 'en'], phone: { prefix: '+45', undialable: '0' } },
      now: '2027-01-01',
    })
    expect(answers.name).toMatch(/^\S+( \S+)+$/)
    expect(answers.phone).toMatch(/^\+45 0\d( \d\d){3}$/)
    expect(answers).toHaveProperty('previousRoles')
    expect(buildFormSchema(definition, answers).safeParse(answers).success).toBe(true)
  })
})

describe('forms seed sample form', () => {
  it('is a valid, neutral definition in both modes', () => {
    const stepped = sampleFormDefinition()
    expect(stepped.mode).toBe('stepped')
    expect(stepped.steps.map(step => step.id)).toEqual(['contact', 'preferences', 'confirm'])
    expect(stepped.access).toEqual({ availability: 'web', auth: 'none' })
    const single = sampleFormDefinition({ mode: 'single', access: { auth: 'user' } })
    expect(single.steps).toHaveLength(1)
    expect(single.access?.auth).toBe('user')
    expect(single.storage).toBe('db')
  })

  it('translates through `t`', () => {
    const definition = sampleFormDefinition({ t: text => ({ ...text }) })
    expect(definition.steps[0]!.fields[0]!.label).toEqual({ da: 'Navn', en: 'Name' })
  })
})

describe('forms seed definition', () => {
  /** A consumer seed shaped like crew's: one form, a few delivered submissions. */
  const consumer = defineSeed({
    name: 'consumer',
    dependsOn: ['forms'],
    tables: [schema.forms, schema.formSubmissions],
    cleanup: { also: seedFormsCleanup(schema) },
    plan(ctx) {
      const forms = ctx.services.forms
      const definition = forms.parse(forms.sampleForm({ t: ctx.t, access: { auth: 'user' } }))
      const form = ctx.row(schema.forms, forms.form({ id: ctx.id('frm'), slug: 'demo-sign-up', name: 'Sign-up', definition }))
      for (let index = 0; index < ctx.count({ small: 3, demo: 8 }); index++) {
        const locale = ctx.rng.pick(ctx.locales)
        const answers = forms.answers(definition, ctx.rng, { locale, now: ctx.now, faker: ctx.faker })
        ctx.row(schema.formSubmissions, forms.submission({
          id: ctx.id('fsb'),
          form: { id: form.id, slug: form.slug, version: form.version, definition },
          answers,
          userId: ctx.userId(),
          locale,
          createdAt: ctx.at(-index),
        }))
      }
    },
  })
  const seeds = [formsSeed as SeedDefinition, consumer as SeedDefinition]
  const config = { locales: ['da', 'en'] }

  it('writes nothing itself and declares the tables it skips', async () => {
    const plan = await planSeed({ seeds: [formsSeed as SeedDefinition], config, now: '2027-01-01' })
    expect(plan.rows(schema.forms)).toEqual([])
    expect(plan.rows(schema.formSubmissions)).toEqual([])
    expect(formsSeed.skip).toEqual(['form_submission_files', 'form_access_tokens', 'form_access', 'form_secrets'])
  })

  it('gives other seeds rows shaped like a delivered submission, deterministically', async () => {
    const plan = await planSeed({ seeds, config, now: '2027-01-01', size: 'demo' })
    const [form] = plan.rows(schema.forms)
    expect(form).toMatchObject({ slug: 'demo-sign-up', status: 'published', version: 1 })
    expect(form!.id).toMatch(/^frm_seed_/)
    const submissions = plan.rows(schema.formSubmissions)
    expect(submissions).toHaveLength(8)
    for (const row of submissions) {
      expect(row).toMatchObject({ formId: form!.id, formSlug: 'demo-sign-up', formVersion: 1, deliveryStatus: 'delivered', deliveryError: null })
      expect(row.id).toMatch(/^fsb_seed_/)
      expect(row.definitionSnapshot).toEqual(form!.definition)
      expect(['da', 'en']).toContain(row.locale)
      expect(row.userId).toBeGreaterThanOrEqual(900_000_000)
      expect(buildFormSchema(row.definitionSnapshot, row.answers).safeParse(row.answers).success).toBe(true)
    }
    const again = await planSeed({ seeds, config, now: '2027-01-01', size: 'demo' })
    expect(again.hash()).toBe(plan.hash())
  })

  it('refuses a seeded form slug without the demo- prefix', () => {
    expect(() => seedFormRow({ id: 'frm_seed_1', slug: 'sign-up', name: 'Sign-up', definition: sampleFormDefinition() })).toThrow(/demo-/)
  })

  it('builds a submission row with the defaults of the submit path', () => {
    const definition = sampleFormDefinition()
    expect(seedSubmissionRow({ id: 'fsb_seed_1', form: { id: 'frm_seed_1', slug: 'demo-x', definition }, answers: {} })).toEqual({
      id: 'fsb_seed_1',
      formId: 'frm_seed_1',
      formSlug: 'demo-x',
      formVersion: 1,
      definitionSnapshot: definition,
      answers: {},
      userId: null,
      locale: 'en',
      deliveryStatus: 'delivered',
      deliveryError: null,
    })
  })

  it('cleans up app-made rows on seeded forms before the forms', () => {
    const dialect = new SQLiteSyncDialect()
    const matches = seedFormsCleanup(schema)
    expect(matches.map(entry => (entry.table as unknown as Record<symbol, string>)[Symbol.for('drizzle:Name')])).toEqual(
      ['form_submission_files', 'form_submissions', 'form_access_tokens', 'form_access', 'form_secrets'],
    )
    const sql = matches.map(entry => dialect.sqlToQuery(entry.where(entry.table, { marked: markedCondition })).sql)
    expect(sql[0]).toContain('in (select "form_submissions"."id" from "form_submissions" where')
    expect(sql[1]).toContain('not')
    expect(sql.every(query => query.includes(' like '))).toBe(true)
  })
})
