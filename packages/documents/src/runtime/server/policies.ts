// The record rule of `documents:read` (registered with `addPolicies` in `module.ts`): the grant list that applies to the
// document must admit the user. The caller passes the list that applies (`effectiveDocumentGrants`: the document's own,
// or its nearest folder's when it has none) and walks the folders above it one at a time, so this rule never reads the
// database. A policy only narrows: signed-in users hold `documents:read` implicitly, this decides which documents that
// covers. Anonymous callers only ever read through a `public` grant, which `grantsCanRead` serves without this policy.
export default [
  definePolicy<{ grants: unknown }>('documents:read', ({ event, user, record }) => {
    if (!record) return undefined
    return grantsMatch(event, user, record.grants)
  }),
]
