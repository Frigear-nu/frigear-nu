import { describe, expect, it } from 'vitest'
import { documentsFileMetaInput, documentsFolderInput, documentsPatchInput } from '../../src/runtime/server/utils/documents-schemas'

describe('request schemas', () => {
  it('takes a folder with a translated title and a grant list', () => {
    const parsed = documentsFolderInput.parse({ title: { en: 'Crew', da: 'Crew', de: ' ' }, grants: [{ kind: 'role', role: 'crew' }] })
    expect(parsed.title).toEqual({ en: 'Crew', da: 'Crew' })
    expect(parsed.grants).toEqual([{ kind: 'role', role: 'crew' }])
  })

  it('refuses a folder without a title, and a grant without a kind', () => {
    expect(documentsFolderInput.safeParse({ title: { en: ' ' } }).success).toBe(false)
    expect(documentsFolderInput.safeParse({ title: 'Crew', grants: [{ role: 'crew' }] }).success).toBe(false)
  })

  it('lets an upload leave the title out', () => {
    expect(documentsFileMetaInput.parse({ parentId: 'doc_1' })).toEqual({ parentId: 'doc_1' })
  })

  it('takes `grants: null` (the same as the folder) in a patch', () => {
    expect(documentsPatchInput.parse({ grants: null })).toEqual({ grants: null })
    expect(documentsPatchInput.parse({ parentId: null })).toEqual({ parentId: null })
  })
})
