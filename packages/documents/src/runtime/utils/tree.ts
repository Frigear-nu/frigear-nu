import { hasPublicGrant } from '@frigear-nu/auth/grants'

// Who sees a document: the grant list that applies to it is its own, or (when it has none, `grants: null`) the nearest
// folder's above it, and the empty list at the top level (managers only). A folder gates what is in it: a document is
// visible only when it and every folder above it are. A missing folder or a loop hides the document. Framework free,
// so the server, the admin page and unit tests share it.

/** What the walk needs of a document. */
export type DocumentNode = { id: string, parentId: string | null, grants: unknown }

/** The deepest folder chain walked: deeper than this counts as broken (hidden). */
export const MAX_DOCUMENT_DEPTH = 32

/**
 * A document and the folders above it, the document first and the top-level folder last. `null` when a folder on the
 * way is missing or the chain loops (or is deeper than {@link MAX_DOCUMENT_DEPTH}): such a document is hidden.
 */
export function documentChain<T extends DocumentNode>(node: T, byId: ReadonlyMap<string, T>): T[] | null {
  const chain: T[] = [node]
  const seen = new Set([node.id])
  let parentId = node.parentId
  while (parentId) {
    const parent = byId.get(parentId)
    if (!parent || seen.has(parent.id) || chain.length >= MAX_DOCUMENT_DEPTH) return null
    chain.push(parent)
    seen.add(parent.id)
    parentId = parent.parentId
  }
  return chain
}

/** Whether a document has no list of its own (`null`): it is the same as its folder. */
export const documentInherits = (node: { grants: unknown }): boolean => node.grants === null || node.grants === undefined

/**
 * The grant list that applies to the first document of `chain`: its own, else the nearest folder's above it that has
 * one, else the empty list (nobody but managers).
 */
export function effectiveDocumentGrants(chain: ReadonlyArray<{ grants: unknown }>): unknown {
  for (const node of chain) if (!documentInherits(node)) return node.grants
  return []
}

/** The list that applies to each document of the chain, the document first (`effectiveDocumentGrants` of each tail). */
export function documentChainGrants(chain: ReadonlyArray<{ grants: unknown }>): unknown[] {
  return chain.map((_, index) => effectiveDocumentGrants(chain.slice(index)))
}

/** Whether this reader passes one grant list (`grantsCanRead` of the request on `{ grants }`). */
export type DocumentGrantsReader = (grants: unknown) => Promise<boolean>

/**
 * Whether the reader sees the first document of `chain` (`null`, a broken chain, is hidden): the list that applies to it
 * and to every folder above it must admit the reader. A document inside a folder can narrow the folder, never widen it.
 */
export async function isDocumentChainVisible(chain: ReadonlyArray<{ grants: unknown }> | null, canRead: DocumentGrantsReader): Promise<boolean> {
  if (!chain) return false
  for (const grants of documentChainGrants(chain)) if (!(await canRead(grants))) return false
  return true
}

/** Whether anonymous visitors see the first document of `chain`: every list that applies on the way holds `public`. */
export function isDocumentChainPublic(chain: ReadonlyArray<{ grants: unknown }> | null): boolean {
  if (!chain) return false
  return documentChainGrants(chain).every(grants => hasPublicGrant(grants))
}

/** The ids of a folder and of everything below it, the folder first. A loop is cut. */
export function documentSubtree(nodes: ReadonlyArray<DocumentNode>, rootId: string): string[] {
  const children = new Map<string, string[]>()
  for (const node of nodes) {
    if (!node.parentId) continue
    children.set(node.parentId, [...(children.get(node.parentId) ?? []), node.id])
  }
  const ids: string[] = []
  const seen = new Set<string>()
  const queue = [rootId]
  while (queue.length) {
    const id = queue.shift()!
    if (seen.has(id)) continue
    seen.add(id)
    ids.push(id)
    queue.push(...(children.get(id) ?? []))
  }
  return ids
}

/** Folders first, then by `sortOrder`, then by `label` (the title in the reader's language). */
export function compareDocuments<T extends { kind: string, sortOrder: number }>(label: (node: T) => string) {
  return (a: T, b: T) => (a.kind === b.kind ? 0 : a.kind === 'folder' ? -1 : 1)
    || a.sortOrder - b.sortOrder
    || label(a).localeCompare(label(b))
}
