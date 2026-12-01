import { describe, expect, it } from 'vitest'
import { hasPublicGrant } from '@frigear-nu/auth/grants'
import {
  compareDocuments,
  documentChain,
  documentChainGrants,
  documentSubtree,
  effectiveDocumentGrants,
  isDocumentChainPublic,
  isDocumentChainVisible,
  MAX_DOCUMENT_DEPTH,
} from '../../src/runtime/utils/tree'
import type { DocumentNode } from '../../src/runtime/utils/tree'

const PUBLIC = [{ kind: 'public' }]
const SIGNED_IN = [{ kind: 'signed-in' }]
const CREW = [{ kind: 'role', role: 'crew' }]

// Stands in for `grantsCanRead` on `{ grants }`: `public` admits anyone, `signed-in` any signed-in reader, `role`
// grants the roles the reader holds. `null` is anonymous.
const reader = (roles: string[] | null) => async (grants: unknown) =>
  hasPublicGrant(grants) || (Array.isArray(grants) && grants.some((grant: { kind: string, role?: string }) =>
    (grant.kind === 'signed-in' && roles !== null) || (grant.kind === 'role' && !!roles?.includes(grant.role ?? ''))))
const anonymous = reader(null)
const member = reader([])
const crew = reader(['crew'])

const node = (id: string, parentId: string | null, grants: unknown): DocumentNode => ({ id, parentId, grants })
const tree = (...nodes: DocumentNode[]) => new Map(nodes.map(entry => [entry.id, entry]))

describe('documentChain', () => {
  it('walks from the document up to the top level', () => {
    const byId = tree(node('a', null, CREW), node('b', 'a', null), node('c', 'b', null))
    expect(documentChain(byId.get('c')!, byId)?.map(entry => entry.id)).toEqual(['c', 'b', 'a'])
    expect(documentChain(byId.get('a')!, byId)?.map(entry => entry.id)).toEqual(['a'])
  })

  it('is broken (null) when a folder on the way is missing', () => {
    const byId = tree(node('b', 'gone', PUBLIC))
    expect(documentChain(byId.get('b')!, byId)).toBeNull()
  })

  it('is broken (null) on a loop', () => {
    const byId = tree(node('a', 'b', PUBLIC), node('b', 'a', PUBLIC))
    expect(documentChain(byId.get('a')!, byId)).toBeNull()
  })

  it('is broken (null) past the deepest chain it walks', () => {
    const nodes = Array.from({ length: MAX_DOCUMENT_DEPTH + 1 }, (_, index) => node(`n${index}`, index ? `n${index - 1}` : null, PUBLIC))
    const byId = tree(...nodes)
    expect(documentChain(nodes.at(-1)!, byId)).toBeNull()
    expect(documentChain(nodes.at(-2)!, byId)).not.toBeNull()
  })
})

describe('effective grants', () => {
  it('is the document\'s own list when it has one', () => {
    expect(effectiveDocumentGrants([{ grants: PUBLIC }, { grants: CREW }])).toBe(PUBLIC)
    expect(effectiveDocumentGrants([{ grants: [] }, { grants: CREW }])).toEqual([])
  })

  it('inherits the nearest folder with a list', () => {
    expect(effectiveDocumentGrants([{ grants: null }, { grants: null }, { grants: CREW }])).toBe(CREW)
    expect(effectiveDocumentGrants([{ grants: null }, { grants: SIGNED_IN }, { grants: CREW }])).toBe(SIGNED_IN)
  })

  it('is the empty list (managers only) when nothing up to the top level has one', () => {
    expect(effectiveDocumentGrants([{ grants: null }])).toEqual([])
    expect(effectiveDocumentGrants([{ grants: undefined }, { grants: null }])).toEqual([])
  })

  it('lists what applies at each level of the chain', () => {
    expect(documentChainGrants([{ grants: null }, { grants: SIGNED_IN }, { grants: null }])).toEqual([SIGNED_IN, SIGNED_IN, []])
  })
})

describe('visibility', () => {
  it('shows an inheriting file to the readers of its folder', async () => {
    const chain = [{ grants: null }, { grants: CREW }]
    expect(await isDocumentChainVisible(chain, crew)).toBe(true)
    expect(await isDocumentChainVisible(chain, member)).toBe(false)
    expect(await isDocumentChainVisible(chain, anonymous)).toBe(false)
  })

  it('lets a file narrow its folder but never widen it', async () => {
    // A public file in a crew folder is still for the crew only: the folder gates what is in it.
    expect(await isDocumentChainVisible([{ grants: PUBLIC }, { grants: CREW }], anonymous)).toBe(false)
    expect(await isDocumentChainVisible([{ grants: PUBLIC }, { grants: CREW }], crew)).toBe(true)
    // A crew file in a signed-in folder hides from other members.
    expect(await isDocumentChainVisible([{ grants: CREW }, { grants: SIGNED_IN }], member)).toBe(false)
    expect(await isDocumentChainVisible([{ grants: CREW }, { grants: SIGNED_IN }], crew)).toBe(true)
  })

  it('hides a document below a hidden folder, however deep', async () => {
    const chain = [{ grants: SIGNED_IN }, { grants: null }, { grants: CREW }, { grants: PUBLIC }]
    expect(await isDocumentChainVisible(chain, member)).toBe(false)
    expect(await isDocumentChainVisible(chain, crew)).toBe(true)
  })

  it('hides a top-level document without a list, and an empty list', async () => {
    expect(await isDocumentChainVisible([{ grants: null }], crew)).toBe(false)
    expect(await isDocumentChainVisible([{ grants: [] }], crew)).toBe(false)
  })

  it('hides a broken chain', async () => {
    expect(await isDocumentChainVisible(null, crew)).toBe(false)
  })

  it('shows public documents to anonymous visitors when the whole way is public', async () => {
    expect(await isDocumentChainVisible([{ grants: null }, { grants: PUBLIC }], anonymous)).toBe(true)
    expect(isDocumentChainPublic([{ grants: null }, { grants: PUBLIC }])).toBe(true)
    expect(isDocumentChainPublic([{ grants: PUBLIC }, { grants: SIGNED_IN }])).toBe(false)
    expect(isDocumentChainPublic([{ grants: null }])).toBe(false)
    expect(isDocumentChainPublic(null)).toBe(false)
  })
})

describe('documentSubtree', () => {
  it('lists a folder and everything below it, the folder first', () => {
    const nodes = [node('a', null, CREW), node('b', 'a', null), node('c', 'b', null), node('d', null, PUBLIC), node('e', 'a', null)]
    expect(documentSubtree(nodes, 'a').sort()).toEqual(['a', 'b', 'c', 'e'])
    expect(documentSubtree(nodes, 'a')[0]).toBe('a')
    expect(documentSubtree(nodes, 'd')).toEqual(['d'])
  })

  it('cuts a loop', () => {
    expect(documentSubtree([node('a', 'b', null), node('b', 'a', null)], 'a').sort()).toEqual(['a', 'b'])
  })
})

describe('compareDocuments', () => {
  it('puts folders first, then orders by sortOrder and title', () => {
    const items = [
      { kind: 'file', sortOrder: 0, title: 'B' },
      { kind: 'folder', sortOrder: 5, title: 'Z' },
      { kind: 'file', sortOrder: 0, title: 'A' },
      { kind: 'folder', sortOrder: 1, title: 'Y' },
      { kind: 'file', sortOrder: -1, title: 'C' },
    ]
    expect(items.sort(compareDocuments(item => item.title)).map(item => item.title)).toEqual(['Y', 'Z', 'C', 'A', 'B'])
  })
})
