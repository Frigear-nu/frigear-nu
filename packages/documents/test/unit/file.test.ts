import { describe, expect, it } from 'vitest'
import { documentContentDisposition, documentFileExtension, documentTitleFromFilename, safeDocumentFilename, sniffDocumentType } from '../../src/runtime/utils/file'
import { documentAccessStatus, documentIconOf, formatDocumentSize } from '../../src/runtime/utils/display'

const bytes = (...values: Array<number | string>) => new Uint8Array(values.flatMap(value => typeof value === 'string' ? [...value].map(char => char.charCodeAt(0)) : [value]))

describe('sniffDocumentType', () => {
  it('accepts a file whose bytes match its extension', () => {
    expect(sniffDocumentType('handbook.pdf', bytes('%PDF-1.7\n'))).toBe('application/pdf')
    expect(sniffDocumentType('plan.DOCX', bytes(0x50, 0x4B, 0x03, 0x04, 0, 0))).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    expect(sniffDocumentType('old.xls', bytes(0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1))).toBe('application/vnd.ms-excel')
    expect(sniffDocumentType('map.png', bytes(0x89, 'PNG', 0x0D, 0x0A, 0x1A, 0x0A, 0))).toBe('image/png')
    expect(sniffDocumentType('photo.jpg', bytes(0xFF, 0xD8, 0xFF, 0xE0))).toBe('image/jpeg')
    expect(sniffDocumentType('notes.txt', new TextEncoder().encode('Hej, æøå'))).toBe('text/plain; charset=utf-8')
  })

  it('refuses bytes that do not match the extension', () => {
    expect(sniffDocumentType('fake.pdf', bytes('<html>'))).toBeNull()
    expect(sniffDocumentType('fake.docx', bytes('%PDF-1.7'))).toBeNull()
    expect(sniffDocumentType('binary.txt', bytes('abc', 0, 'def'))).toBeNull()
    expect(sniffDocumentType('latin1.csv', bytes('a;', 0xE6, ';b'))).toBeNull()
  })

  it('refuses extensions it does not know, and empty files', () => {
    expect(sniffDocumentType('page.html', bytes('<html>'))).toBeNull()
    expect(sniffDocumentType('image.svg', bytes('<svg>'))).toBeNull()
    expect(sniffDocumentType('script', bytes('%PDF-'))).toBeNull()
    expect(sniffDocumentType('empty.pdf', bytes())).toBeNull()
  })
})

describe('file names', () => {
  it('keeps the name only, without folders, control characters or quotes', () => {
    expect(safeDocumentFilename('../../etc/passwd')).toBe('passwd')
    expect(safeDocumentFilename('C:\\Users\\me\\Håndbog "2026".pdf')).toBe('Håndbog 2026.pdf')
    expect(safeDocumentFilename('line\nbreak.pdf')).toBe('linebreak.pdf')
    expect(safeDocumentFilename('.hidden')).toBe('hidden')
    expect(safeDocumentFilename('')).toBe('file')
  })

  it('shortens a long name and keeps the extension', () => {
    const name = safeDocumentFilename(`${'a'.repeat(300)}.pdf`)
    expect(name.length).toBeLessThanOrEqual(200)
    expect(name.endsWith('.pdf')).toBe(true)
  })

  it('reads the extension and the title', () => {
    expect(documentFileExtension('a.b.PDF')).toBe('pdf')
    expect(documentFileExtension('README')).toBe('')
    expect(documentTitleFromFilename('Crew handbook.pdf')).toBe('Crew handbook')
  })

  it('sends the name as an attachment with an ASCII fallback', () => {
    expect(documentContentDisposition('Håndbog.pdf')).toBe('attachment; filename="H_ndbog.pdf"; filename*=UTF-8\'\'H%C3%A5ndbog.pdf')
  })
})

describe('display', () => {
  it('picks an icon by kind and type, unless the document has its own', () => {
    expect(documentIconOf({ kind: 'folder' })).toBe('i-lucide-folder')
    expect(documentIconOf({ kind: 'file', contentType: 'application/pdf' })).toBe('i-lucide-file-text')
    expect(documentIconOf({ kind: 'file', contentType: 'image/png' })).toBe('i-lucide-file-image')
    expect(documentIconOf({ kind: 'file', icon: 'i-lucide-star', contentType: 'image/png' })).toBe('i-lucide-star')
  })

  it('formats sizes', () => {
    expect(formatDocumentSize(840)).toBe('840 byte')
    expect(formatDocumentSize(12_400)).toBe('12 kB')
    expect(formatDocumentSize(3_400_000)).toBe('3.4 MB')
    expect(formatDocumentSize(null)).toBe('')
  })

  it('says who can see a document in one word', () => {
    expect(documentAccessStatus({ public: true, grants: null, effectiveGrants: [{}] })).toBe('public')
    expect(documentAccessStatus({ public: false, grants: null, effectiveGrants: [{}] })).toBe('inherit')
    expect(documentAccessStatus({ public: false, grants: null, effectiveGrants: [] })).toBe('managers')
    expect(documentAccessStatus({ public: false, grants: [], effectiveGrants: [] })).toBe('managers')
    expect(documentAccessStatus({ public: false, grants: [{}], effectiveGrants: [{}] })).toBe('restricted')
  })
})
