// Uploads are typed by their bytes and their extension together, never by the type the browser claims: a PDF must start
// like a PDF, a Word file must be a ZIP (or an old OLE compound file for `.doc`), a text file must be UTF-8 without NUL
// bytes. Anything else is refused (415). Framework free, so the server and unit tests share it.

/** The default largest upload: 25 MB (`settings.maxFileBytes`). */
export const DOCUMENTS_MAX_FILE_BYTES = 25 * 1024 * 1024

type Family = 'pdf' | 'png' | 'jpeg' | 'webp' | 'gif' | 'zip' | 'ole' | 'text'

/** Every accepted extension: its type and the family its bytes must belong to. */
export const DOCUMENT_FILE_TYPES: Record<string, { contentType: string, family: Family }> = {
  pdf: { contentType: 'application/pdf', family: 'pdf' },
  png: { contentType: 'image/png', family: 'png' },
  jpg: { contentType: 'image/jpeg', family: 'jpeg' },
  jpeg: { contentType: 'image/jpeg', family: 'jpeg' },
  webp: { contentType: 'image/webp', family: 'webp' },
  gif: { contentType: 'image/gif', family: 'gif' },
  docx: { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', family: 'zip' },
  xlsx: { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', family: 'zip' },
  pptx: { contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', family: 'zip' },
  odt: { contentType: 'application/vnd.oasis.opendocument.text', family: 'zip' },
  ods: { contentType: 'application/vnd.oasis.opendocument.spreadsheet', family: 'zip' },
  odp: { contentType: 'application/vnd.oasis.opendocument.presentation', family: 'zip' },
  zip: { contentType: 'application/zip', family: 'zip' },
  doc: { contentType: 'application/msword', family: 'ole' },
  xls: { contentType: 'application/vnd.ms-excel', family: 'ole' },
  ppt: { contentType: 'application/vnd.ms-powerpoint', family: 'ole' },
  txt: { contentType: 'text/plain; charset=utf-8', family: 'text' },
  csv: { contentType: 'text/csv; charset=utf-8', family: 'text' },
  md: { contentType: 'text/markdown; charset=utf-8', family: 'text' },
}

/** The `accept` attribute of the upload field: every accepted extension. */
export const DOCUMENT_ACCEPT = Object.keys(DOCUMENT_FILE_TYPES).map(extension => `.${extension}`).join(',')

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte)

const ascii = (text: string) => [...text].map(char => char.charCodeAt(0))

function isUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return true
  }
  catch {
    return false
  }
}

/** Whether `bytes` belong to `family`. */
function matchesFamily(bytes: Uint8Array, family: Family): boolean {
  switch (family) {
    case 'pdf': return startsWith(bytes, ascii('%PDF-'))
    case 'png': return startsWith(bytes, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    case 'jpeg': return startsWith(bytes, [0xFF, 0xD8, 0xFF])
    case 'webp': return startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)
    case 'gif': return startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))
    // A ZIP local file header; an empty archive starts with the end-of-directory record instead.
    case 'zip': return startsWith(bytes, [0x50, 0x4B, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4B, 0x05, 0x06])
    case 'ole': return startsWith(bytes, [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])
    case 'text': return isUtf8Text(bytes)
  }
}

/** The extension of a file name, lower case, without the dot (`''` without one). */
export const documentFileExtension = (filename: string): string => /\.([a-z0-9]{1,8})$/i.exec(filename)?.[1]?.toLowerCase() ?? ''

/**
 * The type of an upload by its name and bytes: `null` when the extension is not accepted or the bytes do not match it.
 * An empty file is refused too.
 */
export function sniffDocumentType(filename: string, bytes: Uint8Array): string | null {
  if (!bytes.length) return null
  const type = DOCUMENT_FILE_TYPES[documentFileExtension(filename)]
  if (!type || !matchesFamily(bytes, type.family)) return null
  return type.contentType
}

/**
 * A file name that is safe to store and to send back in `content-disposition`: no folders, no control characters, no
 * quotes, at most 200 characters (the extension kept). `file` when nothing is left.
 */
export function safeDocumentFilename(filename: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are what is removed
  const base = (filename.split(/[/\\]/).pop() ?? '').replace(/[\u0000-\u001F\u007F"]/g, '').trim().replace(/^\.+/, '')
  if (!base) return 'file'
  if (base.length <= 200) return base
  const extension = documentFileExtension(base)
  return extension ? `${base.slice(0, 199 - extension.length)}.${extension}` : base.slice(0, 200)
}

/** The title an upload gets when none is given: its file name without the extension. */
export const documentTitleFromFilename = (filename: string): string => filename.replace(/\.[^.]+$/, '').trim() || filename

/** The `content-disposition` of a download: `attachment` with an ASCII fallback and the UTF-8 name (RFC 6266). */
export function documentContentDisposition(filename: string): string {
  // Printable ASCII stays; anything else, and quotes and backslashes, become `_` in the fallback name.
  const fallback = [...filename].map(char => char >= ' ' && char <= '~' && char !== '"' && char !== '\\' ? char : '_').join('')
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}
