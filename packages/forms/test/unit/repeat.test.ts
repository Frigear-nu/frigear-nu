import { describe, expect, it } from 'vitest'
import type { FormDefinition, RepeatConfig } from '../../src/types'
import { createField, createRepeatField, fieldTypes, storageWarnings } from '../../src/runtime/utils/builder'
import { formDefinitionSchema } from '../../src/runtime/utils/definition'
import { applyFormDraft, formDraftAnswers } from '../../src/runtime/utils/draft'
import { buildFormSchema } from '../../src/runtime/utils/schema'
import { previewPayload } from '../../src/runtime/utils/preview'
import { repeatFieldTypes } from '../../src/runtime/utils/repeat'
import { answersToHtml, answersToText, renderAnswers } from '../../src/runtime/utils/template'

const repeat: RepeatConfig = {
  maxRows: 2,
  fields: [
    { key: 'name', type: 'text', required: true, label: { en: 'Name', da: 'Navn' } },
    { key: 'email', type: 'email', draft: false },
  ],
}

function definition(config: RepeatConfig = repeat): FormDefinition {
  return { mode: 'single', storage: 'db', steps: [{ id: 'main', fields: [{ key: 'contacts', type: 'repeat', repeat: config }] }] }
}

describe('repeatable fields', () => {
  it('offers every regular field type with the same defaults as the top-level builder', () => {
    expect(repeatFieldTypes).toEqual(fieldTypes.filter(type => type !== 'captcha' && type !== 'repeat'))
    const form = definition()
    for (const type of repeatFieldTypes) {
      expect(createRepeatField([], type)).toEqual(createField(form, type))
    }
  })

  it('treats Markdown as content and keeps uploaded files out of drafts', () => {
    const form = definition({ fields: [
      { key: 'name', type: 'text' },
      { key: 'instructions', type: 'markdown', content: '**Instructions**' },
      { key: 'attachment', type: 'file', multiple: true },
    ] })
    expect(formDefinitionSchema.parse(form)).toEqual(form)
    const unstored = { ...form, storage: 'none' } as const
    expect(storageWarnings(unstored).files).toBe(true)
    expect(formDefinitionSchema.safeParse(unstored).error?.issues[0]?.path).toEqual(['steps', 0, 'fields', 0, 'repeat', 'fields', 2, 'type'])
    const answers = { contacts: [{ name: 'Ada', instructions: 'injected', attachment: [new File(['test'], 'notes.txt', { type: 'text/plain' })] }] }
    expect(buildFormSchema(form, answers).parse(answers)).toEqual({
      contacts: [{ name: 'Ada', attachment: [{ name: 'notes.txt', size: 4, type: 'text/plain' }] }],
    })
    expect(previewPayload(form, answers)).toMatchObject({
      contacts: [{ name: 'Ada', attachment: [{ name: 'notes.txt', size: 4, type: 'text/plain' }] }],
    })
    expect(formDraftAnswers(form, answers)).toEqual({ contacts: [{ name: 'Ada' }] })
  })

  it('creates a valid group from the builder and rejects invalid definitions', () => {
    const form = definition()
    form.steps[0]!.fields = [createField(form, 'repeat')]
    expect(formDefinitionSchema.safeParse(form).success).toBe(true)
    expect(formDefinitionSchema.safeParse(definition({ ...repeat, minRows: 3 })).success).toBe(false)
    expect(formDefinitionSchema.safeParse(definition({ fields: [repeat.fields[0]!, repeat.fields[0]!] })).success).toBe(false)
    expect(formDefinitionSchema.safeParse(definition({ fields: [{ key: 'choice', type: 'select' }] })).success).toBe(false)
  })

  it('defaults to no rows and applies child and row-count validation to answers', () => {
    const schema = buildFormSchema(definition(), {})
    expect(schema.parse({})).toEqual({ contacts: [] })
    expect(schema.parse({ contacts: [{ name: 'Ada', stray: true }] })).toEqual({ contacts: [{ name: 'Ada' }] })
    expect(schema.safeParse({ contacts: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] }).success).toBe(false)
    const result = schema.safeParse({ contacts: [{ name: 'Ada' }, { email: 'bad email' }] })
    expect(result.error?.issues.map(issue => issue.path)).toEqual([['contacts', 1, 'name'], ['contacts', 1, 'email']])
  })

  it('keeps sensitive fields out of browser drafts and restores empty required rows', () => {
    const form = definition({ ...repeat, minRows: 2 })
    const contacts = [{ name: 'Ada', email: 'private@example.test' }]
    expect(formDraftAnswers(form, { contacts })).toEqual({ contacts: [{ name: 'Ada' }] })
    const state = {}
    expect(applyFormDraft(form, state, { contacts })).toBe(1)
    expect(state).toStrictEqual({ contacts: [{ name: 'Ada', email: undefined }, { name: undefined, email: undefined }] })
  })

  it('uses localized labels and keeps distinct rows in text and HTML emails', () => {
    const answers = renderAnswers(definition(), { contacts: [{ name: '<Ada>' }, { name: 'Grace', email: 'grace@example.test' }] }, 'da')
    expect(answersToText(answers)).toContain('Navn: <Ada>\nemail: -\n\nNavn: Grace\nemail: grace@example.test')
    expect(answersToHtml(answers)).toContain('Navn: &lt;Ada&gt;')
  })
})
