import { z } from 'zod'
import { grantListShape } from '@frigear-nu/auth/grants'

// The request bodies of the staff routes. They keep to the shape of a grant list (`grantListShape`): the handlers check
// each grant against its kind with `grantsValidate`, so the schemas stay testable without Nitro.

/** One text for every language, or a locale -> text map. Empty entries are dropped and a map needs at least one text. */
export const documentsTranslated = z.union([
  z.string().trim().min(1).max(500),
  z.record(z.string().min(2).max(10), z.string().max(500))
    .transform(value => Object.fromEntries(Object.entries(value).filter(([, text]) => text.trim())))
    .refine(value => Object.keys(value).length > 0, 'Add a text in at least one language.'),
])

const documentsLongTranslated = z.union([
  z.string().trim().min(1).max(4000),
  z.record(z.string().min(2).max(10), z.string().max(4000))
    .transform(value => Object.fromEntries(Object.entries(value).filter(([, text]) => text.trim()))),
])

const fields = z.object({
  title: documentsTranslated,
  description: documentsLongTranslated.nullish(),
  icon: z.string().trim().min(1).max(100).nullish(),
  /** The folder it goes in; `null` (or left out) is the top level. */
  parentId: z.string().trim().min(1).max(128).nullish(),
  sortOrder: z.number().int().min(0).max(1_000_000).optional(),
  /** Who may see it. `null` is the same as its folder; left out, a new document in a folder inherits, one at the top level is for managers only. */
  grants: grantListShape.nullish(),
})

/** The body of `POST /api/admin/documents/folders`. */
export const documentsFolderInput = fields

/** The `meta` part of `POST /api/admin/documents/files`: the title defaults to the file name. */
export const documentsFileMetaInput = fields.extend({ title: documentsTranslated.optional() })

/** The body of `PATCH /api/admin/documents/:id`: any of the fields. The kind is fixed. */
export const documentsPatchInput = fields.partial()

/** The query of `GET /api/documents`. */
export const documentsBrowseQuery = z.object({
  parent: z.string().trim().min(1).max(128).optional(),
})

export type DocumentsFolderInput = z.infer<typeof documentsFolderInput>
export type DocumentsFileMetaInput = z.infer<typeof documentsFileMetaInput>
export type DocumentsPatchInput = z.infer<typeof documentsPatchInput>
