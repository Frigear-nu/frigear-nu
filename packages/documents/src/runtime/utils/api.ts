// Typed path builders of the documents HTTP API. App code, tests and docs use these instead of string literals, so a
// changed URL is changed in one place. Every id is URL-encoded.

const enc = encodeURIComponent

/** Routes for whoever may see documents, under `/api/documents`. */
const BASE = '/api/documents'
/** Staff routes, under `/api/admin/documents`. */
const ADMIN_BASE = '/api/admin/documents'

export const documentsApi = {
  /** `GET` a folder (`?parent=<id>`, none for the top level), the way down to it and what the caller may see in it. */
  browse: BASE,
  /** `GET` a file the caller may see, as an attachment. Hidden and missing files are both 404. */
  download: (id: string) => `${BASE}/${enc(id)}/download`,
  admin: {
    /** `GET` every folder and file with its grants (`documents:manage`). */
    list: ADMIN_BASE,
    /** `POST` `{ title, description?, icon?, parentId?, sortOrder?, grants? }`: a new folder. */
    folders: `${ADMIN_BASE}/folders`,
    /** `POST` multipart: a `file` part and a `meta` part holding the JSON of the fields of a folder. */
    files: `${ADMIN_BASE}/files`,
    /** `PATCH` any of `{ title, description, icon, parentId, sortOrder, grants }` / `DELETE` (a folder with everything in it). */
    document: (id: string) => `${ADMIN_BASE}/${enc(id)}`,
    /** `PUT` multipart (a `file` part): replaces the stored file of a file document. */
    file: (id: string) => `${ADMIN_BASE}/${enc(id)}/file`,
  },
} as const
