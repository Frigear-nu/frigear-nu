import { pgTable, text, integer, jsonb, timestamp, index, foreignKey } from 'drizzle-orm/pg-core'

// Texts that can be shown in several languages are stored as json: either a plain string, or a
// `{ da: '...', en: '...' }` map (see `Translated` in types.ts).
// (declared here, not imported: this file is merged into the generated schema as plain text)
type Translated = string | Record<string, string>
// Who may see a record, see `Grant` of `@frigear-nu/auth`.
type Grant = { kind: string } & Record<string, unknown>

export const documents = pgTable('documents', {
  /** `doc_` + random id. */
  id: text().primaryKey(),
  /** The folder it is in, or `null` at the top level. Deleting a folder deletes everything in it. */
  parentId: text(),
  /** `folder` or `file`. */
  kind: text().notNull(),
  title: jsonb().$type<Translated>().notNull(),
  description: jsonb().$type<Translated>(),
  /** An icon name such as `i-lucide-file-text`. */
  icon: text(),
  sortOrder: integer().notNull().default(0),
  /**
   * Who may see it (`@frigear-nu/auth`): any one grant admits, an empty list admits nobody (managers only). `null` is
   * the same as its folder; at the top level that is the empty list.
   */
  grants: jsonb().$type<Grant[]>(),
  /** Where the file is in NuxtHub Blob (`documents/<id>/...`). Never sent to clients. `null` for a folder. */
  pathname: text(),
  /** The name the file downloads as. */
  filename: text(),
  /** The type read from the file's bytes, never the one the browser claimed. */
  contentType: text(),
  /** In bytes. */
  size: integer(),
  /** The id of the user who created it, as text. */
  createdBy: text(),
  createdAt: timestamp({ withTimezone: true }).notNull().$defaultFn(() => new Date()),
  updatedAt: timestamp({ withTimezone: true }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  index('documents_parent_idx').on(t.parentId),
  foreignKey({ name: 'documents_parent_fk', columns: [t.parentId], foreignColumns: [t.id] }).onDelete('cascade'),
])
