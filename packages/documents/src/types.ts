import type { Grant } from '@frigear-nu/auth/grants'

/** One text for every language, or a locale -> text map (`{ da: '...', en: '...' }`). */
export type Translated = string | Record<string, string>

/** A folder holds other documents; a file is one stored upload. */
export type DocumentKind = 'folder' | 'file'

export interface ModuleOptions {
  settings?: {
    pages?: {
      /**
       * Where signed-in people browse the documents they may see. `true` (the default) is `<hub>/documents` in the
       * signed-in hub of `@frigear-nu/dashboard` (`/dashboard/documents`), a string is a path of its own, `false` turns
       * the page off. Without the hub and without a path there is no page.
       */
      browse?: boolean | string
      /** The staff page. `true` (the default, with `@frigear-nu/admin`) is `/admin/documents`; `false` turns it off. */
      admin?: boolean | string
    }
    /**
     * The largest upload in bytes, 25 MB by default. Uploads are read into memory, so keep it well below what the
     * runtime allows for a request (100 MB on Cloudflare Workers).
     */
    maxFileBytes?: number
  }
}

export interface PublicModuleOptions {
  pages: {
    browse?: string
    admin?: string
  }
  maxFileBytes: number
}

/** A folder or a file, as the people who may see it get it. Never the stored blob path or the grant list. */
export interface DocumentDto {
  id: string
  parentId: string | null
  kind: DocumentKind
  title: Translated
  description: Translated | null
  icon: string | null
  sortOrder: number
  /** The name the file downloads as; `null` for a folder. */
  filename: string | null
  contentType: string | null
  /** In bytes; `null` for a folder. */
  size: number | null
  createdAt: string
  updatedAt: string
}

/** `GET /api/documents?parent=`: a folder (or the top level), the way down to it, and what the caller may see in it. */
export interface DocumentsBrowseDto {
  /** The opened folder, `null` for the top level. */
  folder: DocumentDto | null
  /** The folders from the top level down to the opened one, the opened one last. Empty at the top level. */
  breadcrumb: DocumentDto[]
  /** The folders and files in it the caller may see: folders first, then by `sortOrder` and title. */
  items: DocumentDto[]
}

/** A document as staff get it: with its own grant list and what it amounts to. */
export interface AdminDocumentDto extends DocumentDto {
  /** Its own list, or `null` when it is the same as its folder's. */
  grants: Grant[] | null
  /** The list that applies: its own, or the nearest folder's above it (`[]` when none is set: managers only). */
  effectiveGrants: Grant[]
  /** Whether anonymous visitors may download it: it and every folder above it admit `public`. */
  public: boolean
  /** The id of the user who uploaded or created it, as text. */
  createdBy: string | null
}
